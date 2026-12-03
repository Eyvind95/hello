# Stable local manager. No automatic download, no automatic fallback, no archive writes.
[CmdletBinding()]
param(
 [ValidateSet('Install','Start','Status','Stop','Run','SetVersion','SelfTest','Recover')][string]$Action='Status',
 [ValidatePattern('^[0-9]{3}$')][string]$Version='009',
 [ValidatePattern('^[0-9a-f]{40}$')][string]$ApprovedGitBlob,
 [switch]$NoPause
)
$ErrorActionPreference='Stop'
$base=$PSScriptRoot
$scriptPath=Join-Path $base 'manage-galarchive.ps1'
$python=Join-Path $base '.venv\Scripts\python.exe'
$runtime=Join-Path $base 'tunnel-client-runtime.exe'
$stateDir=Join-Path $env:LOCALAPPDATA 'GalArchive\StableManager'
$configPath=Join-Path $stateDir 'config.json'
$statePath=Join-Path $stateDir 'state.json'
$stopPath=Join-Path $stateDir 'stop.request'
$taskName='GalArchive Python Stable Manager'
$approved=@{'007'='414666739d4ba89a1d4b97857c1fc55050387c56';'008'='af3203031206989600f740cf46b04593915b9128';'009'='03e821045dc950ea19b47a90a31f0e41d7446211'}
function Require($ok,[string]$message){if(-not $ok){throw $message}}
function GitBlob([string]$path){
 $bytes=[IO.File]::ReadAllBytes($path)
 $header=[Text.Encoding]::ASCII.GetBytes(('blob '+$bytes.Length+[char]0))
 $sha=[Security.Cryptography.SHA1]::Create()
 try{
  $null=$sha.TransformBlock($header,0,$header.Length,$header,0)
  $null=$sha.TransformFinalBlock($bytes,0,$bytes.Length)
  return ([BitConverter]::ToString($sha.Hash)).Replace('-','').ToLowerInvariant()
 }finally{$sha.Dispose()}
}
function ReleaseVersion([string]$v){return ('0.0.'+[int]$v)}
function ResolveRelease([string]$v,[string]$blob){
 Require ($v -match '^[0-9]{3}$' -and $blob -match '^[0-9a-f]{40}$') 'Invalid approved version or Git blob.'
 $file=Join-Path $base ('galarchive_mcp_v'+$v+'.py')
 Require (Test-Path -LiteralPath $file -PathType Leaf) ('Missing selected server: '+$file)
 Require ((GitBlob $file) -eq $blob) 'Selected server differs from approved Git blob. No fallback.'
 return $file
}
function WriteJson([string]$path,$value){
 $temp=$path+'.'+[Guid]::NewGuid().ToString('N')+'.tmp'
 try{
  [IO.File]::WriteAllText($temp,($value|ConvertTo-Json -Depth 8),[Text.UTF8Encoding]::new($false))
  if([IO.File]::Exists($path)){[IO.File]::Replace($temp,$path,[NullString]::Value)}else{[IO.File]::Move($temp,$path)}
 }finally{if(Test-Path -LiteralPath $temp){Remove-Item -LiteralPath $temp -Force}}
}
# Windows PowerShell 5.1 defaults to the ANSI code page for BOM-less files.
# Use strict UTF-8, and never include raw JSON or credentials in parse errors.
function ReadJson([string]$path){
 try{
  $json=[IO.File]::ReadAllText($path,[Text.UTF8Encoding]::new($false,$true))
  return (ConvertFrom-Json -InputObject $json -ErrorAction Stop)
 }catch{throw 'Local JSON settings cannot be decoded or parsed. Original file retained; no contents printed.'}
}
function ReadConfig([switch]$SkipReleaseCheck){
 Require (Test-Path -LiteralPath $configPath -PathType Leaf) 'Manager is not installed. Run -Action Install.'
 $c=ReadJson $configPath
 Require ($c.schema -eq 1 -and $c.version -match '^[0-9]{3}$' -and $c.gitBlob -match '^[0-9a-f]{40}$') 'Invalid manager configuration.'
 Require ($c.root -and (Test-Path -LiteralPath $c.root -PathType Container) -and $c.tunnelId -and $c.secret) 'Missing archive root or tunnel configuration.'
 if(-not $SkipReleaseCheck){$null=ResolveRelease $c.version $c.gitBlob}
 return $c
}
function Ports{
 return @(Get-NetTCPConnection -State Listen -LocalPort 18766,18767 -ErrorAction SilentlyContinue)
}
function Task{
 return Get-ScheduledTask -TaskName $taskName -TaskPath '\' -ErrorAction SilentlyContinue
}
function Running{
 $t=Task
 return ($null -ne $t -and $t.State -eq 'Running')
}
function IsLegacy([string]$s){
 return ($s -match '(?i)(?:^|[\\/"''\s])manage-galarchive-v00[45678]\.ps1(?=["''\s]|$)')
}
function WorkerActive{
 $file=Join-Path $stateDir 'worker.lock'
 if(-not (Test-Path -LiteralPath $file)){return $false}
 try{$probe=[IO.File]::Open($file,'Open','ReadWrite','None');$probe.Dispose();return $false}
 catch [IO.IOException]{return $true}
}
function AssertIdle{
 Require (-not (Running) -and -not (WorkerActive)) 'Stable manager is running. Save all chats, then use Stop first.'
 Require (@(Ports).Count -eq 0) 'Ports 18766/18767 are occupied by an existing service. Stop that service normally; it will not be killed by this manager.'
}
function NewConfig([string]$v,[string]$blob){
 $null=ResolveRelease $v $blob
 $root=$env:GALARCHIVE_ROOT
 if(-not $root -or -not (Test-Path -LiteralPath $root -PathType Container)){$root=Read-Host 'Existing GalArchive archive root (absolute folder path)'}
 Require (Test-Path -LiteralPath $root -PathType Container) 'Archive folder does not exist.'
 $root=(Resolve-Path -LiteralPath $root).Path
 Require ([IO.Path]::IsPathRooted($root) -and $root -ne [IO.Path]::GetPathRoot($root)) 'Select the existing archive folder, not a drive root.'
 $id=$env:CONTROL_PLANE_TUNNEL_ID
 if(-not $id){$id=Read-Host 'Existing tunnel ID'}
 Require (-not [string]::IsNullOrWhiteSpace($id)) 'Tunnel ID required.'
 $secret=$null
 if($env:CONTROL_PLANE_API_KEY){$secret=ConvertTo-SecureString $env:CONTROL_PLANE_API_KEY -AsPlainText -Force}
 else{$secret=Read-Host 'Existing tunnel API key (hidden; remains on this PC)' -AsSecureString}
 Require ($secret.Length -gt 0) 'Tunnel API key required.'
 try{return [pscustomobject]@{schema=1;version=$v;gitBlob=$blob;root=$root;tunnelId=$id;secret=($secret|ConvertFrom-SecureString)}}finally{$secret.Dispose()}
}
function SelfTestRelease([string]$server){
 Require (Test-Path -LiteralPath $python -PathType Leaf) 'Existing Python virtual environment is missing.'
 & $python $server --self-test
 Require ($LASTEXITCODE -eq 0) 'Synthetic server self-test failed.'
}
function Install{
 Require ($PSCommandPath -eq $scriptPath) 'Save this file as manage-galarchive.ps1 in the existing runtime folder.'
 Require (Test-Path -LiteralPath $runtime -PathType Leaf) 'Existing tunnel runtime is missing.'
 $blob=$approved[$Version];if($ApprovedGitBlob){$blob=$ApprovedGitBlob}
 $server=ResolveRelease $Version $blob
 SelfTestRelease $server
 $null=New-Item -ItemType Directory -Path $stateDir -Force
 if(Test-Path -LiteralPath $configPath){$c=ReadConfig;Require ($c.version -eq $Version -and $c.gitBlob -eq $blob) 'Existing selection differs. Use SetVersion after stopping.'}
 else{$c=NewConfig $Version $blob;WriteJson $configPath $c}
 # Only migrate verified direct references to versioned managers. Preserve backups.
 $backup=Join-Path $stateDir ('migration-'+[DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss')+'-'+[Guid]::NewGuid().ToString('N').Substring(0,8))
 $null=New-Item -ItemType Directory -Path $backup
 $legacy=@(Get-ScheduledTask | Where-Object { $_.TaskName -ne $taskName -and @($_.Actions|Where-Object {IsLegacy ($_.Execute+' '+$_.Arguments)}).Count -gt 0 })
 $shell=New-Object -ComObject WScript.Shell
 $desktop=[Environment]::GetFolderPath('Desktop')
 $startup=[Environment]::GetFolderPath('Startup')
 Require ($desktop -and (Test-Path -LiteralPath $desktop -PathType Container)) 'Desktop folder not available.'
 $oldLinks=@(Get-ChildItem -LiteralPath $desktop -Filter 'GalArchive *.lnk' -File -ErrorAction SilentlyContinue)
 $oldStartup=@()
 if($startup -and (Test-Path -LiteralPath $startup)){foreach($l in @(Get-ChildItem -LiteralPath $startup -Filter '*.lnk' -File)){ $sc=$shell.CreateShortcut($l.FullName);if(IsLegacy ($sc.TargetPath+' '+$sc.Arguments)){$oldStartup+= $l}}}
 $i=0
 foreach($t in $legacy){
  $i++
  Export-ScheduledTask -TaskName $t.TaskName -TaskPath $t.TaskPath|Set-Content -LiteralPath (Join-Path $backup ('task-'+$i+'.xml')) -Encoding Unicode
 }
 foreach($l in $oldLinks){Copy-Item -LiteralPath $l.FullName -Destination (Join-Path $backup ('desktop-'+$l.Name))}
 foreach($l in $oldStartup){Copy-Item -LiteralPath $l.FullName -Destination (Join-Path $backup ('startup-'+$l.Name))}
 $runKey='HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
 $oldRun=@()
 if(Test-Path -LiteralPath $runKey){$rk=Get-Item -LiteralPath $runKey;foreach($n in $rk.GetValueNames()){ $val=$rk.GetValue($n);if($val -is [string] -and (IsLegacy $val)){$oldRun+=[pscustomobject]@{name=$n;value=$val}}}}
 if($oldRun.Count){WriteJson (Join-Path $backup 'startup-registry.json') $oldRun}
 $user=[Security.Principal.WindowsIdentity]::GetCurrent().Name
 $exe=Join-Path $PSHOME 'powershell.exe'
 $args='-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "'+$scriptPath+'" -Action Run -NoPause'
 $taskAction=New-ScheduledTaskAction -Execute $exe -Argument $args -WorkingDirectory $base
 $trigger=New-ScheduledTaskTrigger -AtLogOn -User $user
 $principal=New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
 $settings=New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
 # Do not replace a running worker or stop an unmanaged service.
 Require (-not (Running) -and -not (WorkerActive)) 'Stable manager is already running; stop it before reinstalling.'
 $null=Register-ScheduledTask -TaskName $taskName -TaskPath '\' -Action $taskAction -Trigger $trigger -Principal $principal -Settings $settings -Force
 # Disable old autostart, never stop its currently running process.
 foreach($t in $legacy){$null=Disable-ScheduledTask -TaskName $t.TaskName -TaskPath $t.TaskPath;Write-Host ('Disabled old login task: '+$t.TaskName)}
 foreach($l in $oldStartup){Remove-Item -LiteralPath $l.FullName}
 foreach($e in $oldRun){Remove-ItemProperty -LiteralPath $runKey -Name $e.name}
 foreach($a in @('Start','Status','Stop')){
  $l=$shell.CreateShortcut((Join-Path $desktop ('GalArchive '+$a+'.lnk')))
  $l.TargetPath=$exe
  $l.Arguments='-NoProfile -ExecutionPolicy Bypass -File "'+$scriptPath+'" -Action '+$a
  $l.WorkingDirectory=$base
  $l.Description='GalArchive stable local manager; approved version in separate configuration'
  $l.Save()
 }
 $t=Task
 Require ($t -and $t.State -ne 'Disabled' -and $t.Actions[0].Arguments -eq $args) 'Stable task readback failed.'
 foreach($a in @('Start','Status','Stop')){
  $l=$shell.CreateShortcut((Join-Path $desktop ('GalArchive '+$a+'.lnk')))
  Require ($l.Arguments -eq ('-NoProfile -ExecutionPolicy Bypass -File "'+$scriptPath+'" -Action '+$a)) 'Shortcut readback failed.'
 }
 $remaining=@(Get-ScheduledTask|Where-Object {$_.State -ne 'Disabled' -and $_.TaskName -ne $taskName -and ( $_.TaskName -match '(?i)galarchive' -or @($_.Actions|Where-Object {IsLegacy ($_.Execute+' '+$_.Arguments)}).Count -gt 0 )})
 if($remaining.Count){Write-Warning ('Other enabled GalArchive tasks require manual review: '+(($remaining|ForEach-Object {$_.TaskPath+$_.TaskName}) -join ', '))}
 Write-Host ('Installed and read back. Selected '+(ReleaseVersion $c.version)+'. Backups: '+$backup)
 if(@(Ports).Count){Write-Warning 'Existing service is still running, untouched. After saving chats, stop it normally once; then use the new Start shortcut.'}
 else{Write-Host 'Use GalArchive Start to start the selected version.'}
}
function Rpc([string]$method,$params,[string]$key){
 $headers=@{'X-GalArchive-Local-Key'=$key;'Accept'='application/json, text/event-stream';'MCP-Protocol-Version'='2025-06-18'}
 $body=@{jsonrpc='2.0';id=1;method=$method;params=$params}|ConvertTo-Json -Depth 8 -Compress
 $r=Invoke-RestMethod -Uri 'http://127.0.0.1:18767/mcp' -Method Post -Headers $headers -ContentType 'application/json' -Body $body -TimeoutSec 3
 Require ($r.result -and -not $r.error -and -not $r.result.isError) 'Local MCP request failed.'
 return $r.result
}
function LoadJobType{
 if(-not ('GalArchiveProcessJob' -as [type])){
 Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

public sealed class GalArchiveProcessJob : IDisposable {
 [StructLayout(LayoutKind.Sequential)] struct Basic {
  public long PerProcessUserTimeLimit, PerJobUserTimeLimit;
  public uint LimitFlags;
  public UIntPtr MinimumWorkingSetSize, MaximumWorkingSetSize;
  public uint ActiveProcessLimit;
  public UIntPtr Affinity;
  public uint PriorityClass, SchedulingClass;
 }
 [StructLayout(LayoutKind.Sequential)] struct Io {
  public ulong ReadOperationCount, WriteOperationCount, OtherOperationCount, ReadTransferCount, WriteTransferCount, OtherTransferCount;
 }
 [StructLayout(LayoutKind.Sequential)] struct Extended {
  public Basic BasicLimitInformation; public Io IoInfo;
  public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed;
 }
 [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct Startup {
  public uint cb; public string reserved, desktop, title;
  public uint x,y,xSize,ySize,xCountChars,yCountChars,fillAttribute,flags;
  public ushort showWindow,reserved2;
  public IntPtr reservedPointer,stdInput,stdOutput,stdError;
 }
 [StructLayout(LayoutKind.Sequential)] struct ProcessInfo {
  public IntPtr process,thread; public uint processId,threadId;
 }
 [DllImport("kernel32.dll",SetLastError=true,CharSet=CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr attrs,string name);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job,int info,ref Extended limits,uint size);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool TerminateProcess(IntPtr process,uint code);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool CloseHandle(IntPtr handle);
 [DllImport("kernel32.dll",SetLastError=true)] static extern uint ResumeThread(IntPtr thread);
 [DllImport("kernel32.dll",SetLastError=true,CharSet=CharSet.Unicode)] static extern bool CreateProcess(
  string app,StringBuilder cmd,IntPtr processAttrs,IntPtr threadAttrs,bool inherit,uint flags,
  IntPtr environment,string directory,ref Startup startup,out ProcessInfo pi);
 IntPtr job;
 public GalArchiveProcessJob() {
  job=CreateJobObject(IntPtr.Zero,null);
  if(job==IntPtr.Zero)throw new Win32Exception();
  Extended e=new Extended();e.BasicLimitInformation.LimitFlags=0x2000; // KILL_ON_JOB_CLOSE
  if(!SetInformationJobObject(job,9,ref e,(uint)Marshal.SizeOf(typeof(Extended)))) {
   int error=Marshal.GetLastWin32Error();Dispose();throw new Win32Exception(error);
  }
 }
 public Process Start(string exe,string arguments,string directory) {
  if(job==IntPtr.Zero)throw new ObjectDisposedException("GalArchiveProcessJob");
  Startup si=new Startup();si.cb=(uint)Marshal.SizeOf(typeof(Startup));
  ProcessInfo pi;
  // No inherited handles, no breakaway. Assign before running even a single instruction.
  if(!CreateProcess(exe,new StringBuilder("\""+exe+"\" "+arguments),IntPtr.Zero,IntPtr.Zero,false,0x08000004,
      IntPtr.Zero,directory,ref si,out pi))throw new Win32Exception();
  Process p=null;
  try {
   if(!AssignProcessToJobObject(job,pi.process))throw new Win32Exception();
   p=Process.GetProcessById((int)pi.processId);IntPtr held=p.Handle;
   if(ResumeThread(pi.thread)==0xffffffff)throw new Win32Exception();
   return p;
  } catch {
   TerminateProcess(pi.process,1);if(p!=null)p.Dispose();throw;
  } finally { CloseHandle(pi.thread);CloseHandle(pi.process); }
 }
 public void Dispose() { if(job!=IntPtr.Zero){IntPtr h=job;job=IntPtr.Zero;CloseHandle(h);} }
 public static void EndVerified(Process p,long startedUtcTicks) {
  IntPtr h=p.Handle;
  if(p.HasExited||p.StartTime.ToUniversalTime().Ticks!=startedUtcTicks)throw new InvalidOperationException("Process identity changed");
  if(!TerminateProcess(h,1))throw new Win32Exception();
  if(!p.WaitForExit(10000))throw new InvalidOperationException("Process did not exit");
 }
}
'@
 }
}
function EndChild($p){
 if($null -ne $p){try{Require ($p.WaitForExit(10000)) 'Managed child did not exit after job close.'}finally{$p.Dispose()}}
}
function StopManaged{
 if((Running) -or (WorkerActive)){
  [IO.File]::WriteAllText($stopPath,'stop')
  for($i=0;$i -lt 45 -and ((Running) -or (WorkerActive) -or @(Ports).Count);$i++){Start-Sleep -Seconds 1}
 }
 Require (-not (Running) -and -not (WorkerActive)) 'Stop requested but worker is still running. No unrelated process was killed.'
 Require (@(Ports).Count -eq 0) 'Ports remain occupied after Stop. Old unmanaged processes were not killed. Use Status and explicit Recover only after saving all chats.'
 Write-Host 'Stopped and verified: worker inactive and both ports released.'
 ShowStatus
}
function RecoverLegacy{
 AssertRecoveryIdle
 $c=ReadConfig;$server=ResolveRelease $c.version $c.gitBlob
 $ports=@(Ports)
 if(!$ports.Count){Write-Host 'No residual listeners.';return}
 Require ($ports.Count -eq 2 -and @($ports|Where-Object {$_.LocalPort -eq 18767 -and $_.LocalAddress -eq '127.0.0.1'}).Count -eq 1 -and @($ports|Where-Object {$_.LocalPort -eq 18766 -and $_.LocalAddress -eq '127.0.0.1'}).Count -eq 1) 'Unmanaged listener identity is incomplete; nothing stopped.'
 $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
 $verified=@()
 try{
  foreach($port in @($ports|Sort-Object LocalPort)){
   $id=[int]$port.OwningProcess
   $m=Get-CimInstance Win32_Process -Filter "ProcessId=$id"
   Require ($m -and (Invoke-CimMethod -InputObject $m -MethodName GetOwnerSid).Sid -eq $sid) 'Unmanaged listener owner differs; nothing stopped.'
   $proc=[Diagnostics.Process]::GetProcessById($id)
   $null=$proc.Handle
   $verified+= [pscustomobject]@{proc=$proc;started=$proc.StartTime.ToUniversalTime().Ticks;port=$port.LocalPort;creation=$m.CreationDate;command=$m.CommandLine;exe=$m.ExecutablePath}
   Require ([Math]::Abs(($proc.StartTime.ToUniversalTime()-$m.CreationDate.ToUniversalTime()).TotalSeconds) -lt 1) 'Unmanaged listener identity changed; nothing stopped.'
   if($port.LocalPort -eq 18766){
    Require ($m.ExecutablePath -eq $runtime -and $m.CommandLine -match ('^(?:"'+[regex]::Escape($runtime)+'"|'+[regex]::Escape($runtime)+')\s+run\s+--health\.listen-addr\s+127\.0\.0\.1:18766\s*$')) 'Unmanaged tunnel identity not verified; nothing stopped.'
   }else{
    $exePattern=[regex]::Escape($m.ExecutablePath);$venvPattern=[regex]::Escape($python);$serverPattern=[regex]::Escape($server)
    Require ($m.Name -eq 'python.exe' -and $m.ExecutablePath -and $m.CommandLine -match ('^(?:"?(?:'+$exePattern+'|'+$venvPattern+')"?)[ \t]+(?:"'+$serverPattern+'"|'+$serverPattern+')\s+--http\s*$')) 'Unmanaged Python script identity not verified; nothing stopped.'
   }
  }
  Require ($verified[0].proc.Id -ne $verified[1].proc.Id) 'Unmanaged listener identities conflict.'
  Write-Host ('Verified legacy GalArchive pair: selected '+(ReleaseVersion $c.version)+'; PIDs '+($verified.proc.Id -join ', ')+'.')
  Write-Warning 'Recovery forcibly ends these two verified processes. Complete all writes before proceeding.'
  Require ((Read-Host 'Type RECOVER to stop the verified legacy pair') -ceq 'RECOVER') 'Recovery cancelled; nothing stopped.'
  AssertRecoveryIdle
  foreach($v in $verified){
   $now=Get-CimInstance Win32_Process -Filter ('ProcessId='+$v.proc.Id)
   Require ($now -and $now.CreationDate -eq $v.creation -and $now.CommandLine -ceq $v.command -and $now.ExecutablePath -eq $v.exe -and @((Ports)|Where-Object {$_.LocalPort -eq $v.port -and $_.OwningProcess -eq $v.proc.Id}).Count -eq 1) 'Unmanaged listener identity changed; nothing stopped.'
  }
  LoadJobType
  foreach($v in $verified){[GalArchiveProcessJob]::EndVerified($v.proc,$v.started)}
  for($i=0;$i -lt 10 -and @(Ports).Count;$i++){Start-Sleep -Seconds 1}
  Require (@(Ports).Count -eq 0) 'Ports remain occupied after recovery; no other process was killed.'
  Write-Host 'Recovered verified legacy pair; both ports released.'
 }finally{foreach($v in $verified){$v.proc.Dispose()}}
}
function AssertRecoveryIdle{
 Require (-not (Running) -and -not (WorkerActive)) 'Stable manager is running. Save all chats, then use Stop first.'
}
function State([string]$status,[string]$v,[int]$attempt=0,[string]$detail=''){
 WriteJson $statePath ([ordered]@{status=$status;version=$v;attempt=$attempt;workerPid=$PID;at=[DateTime]::UtcNow.ToString('o');detail=$detail})
}
function Run{
 LoadJobType
 $c=ReadConfig;$server=ResolveRelease $c.version $c.gitBlob
 $lock=$null
 try{$lock=[IO.File]::Open((Join-Path $stateDir 'worker.lock'),'OpenOrCreate','ReadWrite','None')}catch{throw 'Another stable worker owns the local lock.'}
 try{
  # A stale stop request from an earlier session does not disable login startup.
  if(Test-Path -LiteralPath $stopPath){if((Get-Item -LiteralPath $stopPath).LastWriteTimeUtc -lt [DateTime]::UtcNow.AddMinutes(-1)){Remove-Item -LiteralPath $stopPath -Force}else{State 'stopped' $c.version;return}}
  if(@(Ports).Count){State 'blocked' $c.version 0 'Existing listener; no process was stopped.';return}
  $secret=ConvertTo-SecureString $c.secret
  $ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
  try{$env:CONTROL_PLANE_API_KEY=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)}finally{[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr);$secret.Dispose()}
  $env:CONTROL_PLANE_TUNNEL_ID=$c.tunnelId;$env:GALARCHIVE_ROOT=$c.root
  Remove-Item Env:MCP_COMMAND -ErrorAction SilentlyContinue
  for($attempt=1;$attempt -le 4;$attempt++){
   if(Test-Path -LiteralPath $stopPath){break}
   if(@(Ports).Count){State 'blocked' $c.version $attempt 'Existing listener; no fallback.';return}
   $py=$null;$tunnel=$null;$job=$null
   try{
    $job=New-Object GalArchiveProcessJob
    State 'starting' $c.version $attempt
    $rng=[Security.Cryptography.RandomNumberGenerator]::Create();$keyBytes=New-Object byte[] 32
    try{$rng.GetBytes($keyBytes)}finally{$rng.Dispose()}
    $key=([BitConverter]::ToString($keyBytes)).Replace('-','').ToLowerInvariant()
    $env:GALARCHIVE_HTTP_KEY=$key
    $env:MCP_SERVER_URL='http://127.0.0.1:18767/mcp'
    $env:MCP_EXTRA_HEADERS='X-GalArchive-Local-Key: '+$key
    $env:MCP_DISCOVERY_EXTRA_HEADERS=$env:MCP_EXTRA_HEADERS
    $py=$job.Start($python,('"'+$server+'" --http'),$base)
    $ready=$false
    for($i=0;$i -lt 20;$i++){
     if($py.HasExited -or (Test-Path -LiteralPath $stopPath)){break}
     try{
      $list=Rpc 'tools/list' @{} $key
      $names=@($list.tools|ForEach-Object {$_.name})
      Require ('append_live_turn' -in $names -and 'archive_status' -in $names) 'MCP discovery incomplete.'
      $result=Rpc 'tools/call' @{name='archive_status';arguments=@{}} $key
      $reported=$result.structuredContent
      if(-not $reported -or -not $reported.version){$reported=($result.content|Where-Object {$_.type -eq 'text'}|Select-Object -First 1).text|ConvertFrom-Json}
      Require ($reported.version -eq (ReleaseVersion $c.version)) 'Actual service version differs from selected version.'
      if([int]$c.version -ge 8){Require ($reported.liveClassification -eq 1 -and ($list.tools|Where-Object name -eq 'append_live_turn').inputSchema.properties.classification) 'Classification schema missing.'}
      if([int]$c.version -ge 9){Require ($reported.liveClassificationSupplement -eq 1 -and 'list_live_classifications' -in $names -and 'save_live_classifications' -in $names) 'Classification supplement tools missing.'}
      $ready=$true;break
     }catch{Start-Sleep -Milliseconds 500}
    }
    if(Test-Path -LiteralPath $stopPath){break}
    Require $ready 'Selected server failed local discovery.'
    $tunnel=$job.Start($runtime,'run --health.listen-addr 127.0.0.1:18766',$base)
    $health=$false
    for($i=0;$i -lt 20;$i++){
     if($tunnel.HasExited -or (Test-Path -LiteralPath $stopPath)){break}
     if(@(Get-NetTCPConnection -LocalPort 18766 -State Listen -ErrorAction SilentlyContinue|Where-Object OwningProcess -eq $tunnel.Id).Count){$health=$true;break}
     Start-Sleep -Milliseconds 500
    }
    if(Test-Path -LiteralPath $stopPath){break}
    Require $health 'Tunnel health listener did not start.'
    State 'running-local-verified' $c.version $attempt 'Actual MCP version and local tunnel listener verified; remote connection not proven.'
    while(-not $py.HasExited -and -not $tunnel.HasExited -and -not (Test-Path -LiteralPath $stopPath)){Start-Sleep -Seconds 1}
   }catch{State 'retrying' $c.version $attempt 'Local startup/child exit failed; details suppressed to protect credentials.'}
   finally{if($job){$job.Dispose()};try{EndChild $tunnel}finally{EndChild $py}}
   for($i=0;$i -lt 10 -and @(Ports).Count;$i++){Start-Sleep -Milliseconds 500}
   Require (@(Ports).Count -eq 0) 'Ports remain occupied after managed job shutdown.'
   if(Test-Path -LiteralPath $stopPath){break}
   if($attempt -lt 4){State 'retrying' $c.version $attempt 'Retrying selected version only.';Start-Sleep -Seconds 5}
  }
  if(Test-Path -LiteralPath $stopPath){State 'stopped' $c.version;Remove-Item -LiteralPath $stopPath -Force}
  else{State 'failed' $c.version 4 'Retry limit reached; no downgrade.'}
 }finally{if($lock){$lock.Dispose()};Remove-Item Env:CONTROL_PLANE_API_KEY,Env:GALARCHIVE_HTTP_KEY,Env:MCP_EXTRA_HEADERS,Env:MCP_DISCOVERY_EXTRA_HEADERS -ErrorAction SilentlyContinue}
}
function ShowStatus{
 $c=ReadConfig
 Write-Host ('Selected version: '+(ReleaseVersion $c.version))
 $t=Task;if($t){Write-Host ('Scheduled task: '+$t.State)}else{Write-Warning 'Stable task missing.'}
 if(Test-Path -LiteralPath $statePath){$s=ReadJson $statePath;Write-Host ('Last worker report: '+$s.status+' | '+(ReleaseVersion $s.version)+' | '+$s.at);Write-Host $s.detail}
 Write-Host ('Worker lock active: '+(WorkerActive))
 $ports=@(Ports)
 foreach($p in $ports){Write-Host ('Local port '+$p.LocalPort+' PID '+$p.OwningProcess)}
 if(-not (Running) -and -not (WorkerActive) -and $ports.Count){Write-Warning 'Unmanaged listener detected. Actual remote version is not established by this status.'}
 if(-not $ports.Count){Write-Host 'No local listeners.'}
}
try{
 switch($Action){
 'Install'{Install}
 'Start'{$null=ReadConfig;if((Running) -or (WorkerActive)){Write-Host 'Already running.'}else{AssertIdle;Require (Task) 'Install scheduled task first.';Remove-Item -LiteralPath $stopPath -Force -ErrorAction SilentlyContinue;Start-ScheduledTask -TaskName $taskName -TaskPath '\';Write-Host 'Start requested. Use Status to verify.'}}
 'Status'{ShowStatus}
 'Stop'{StopManaged}
 'Recover'{RecoverLegacy}
 'Run'{Run}
 'SetVersion'{AssertIdle;$c=ReadConfig -SkipReleaseCheck;$blob=$approved[$Version];if($ApprovedGitBlob){$blob=$ApprovedGitBlob};$server=ResolveRelease $Version $blob;SelfTestRelease $server;$c.version=$Version;$c.gitBlob=$blob;WriteJson $configPath $c;$null=ReadConfig;Write-Host ('Selected '+(ReleaseVersion $Version)+'. No process started.')}
 'SelfTest'{
  LoadJobType
  $testJob=New-Object GalArchiveProcessJob;try{$testChild=$testJob.Start($env:ComSpec,'/d /c ping -n 30 127.0.0.1 >nul',$base);$testJob.Dispose();EndChild $testChild}finally{$testJob.Dispose()}
  Require (IsLegacy 'powershell.exe -File "C:\test\manage-galarchive-v005.ps1" -Action Run') 'Legacy match failed.'
  Require (-not (IsLegacy 'C:\test\manage-galarchive.ps1 -Action Run')) 'Stable match failed.'
  Require (-not (IsLegacy 'C:\test\other-manage-galarchive-v005.ps1')) 'False legacy match.'
  Require ((ReleaseVersion '008') -eq '0.0.8') 'Version formatting failed.'
  $null=ResolveRelease '008' $approved['008']
  $null=ResolveRelease '007' $approved['007']
  $tmp=Join-Path ([IO.Path]::GetTempPath()) ('galarchive-manager-test-'+[Guid]::NewGuid()+'.json')
  try{
   $unicodeRoot='G:\'+[char]0x6211+[char]0x7684+[char]0x96F2+[char]0x7AEF+'\GalArchive-'+[char]0x5171+[char]0x4EAB+[char]0x4E2D+[char]0x8F49+[char]0x7AD9
   WriteJson $tmp @{version='008';root=$unicodeRoot}
   Require ((ReadJson $tmp).root -ceq $unicodeRoot) 'UTF-8 path roundtrip failed.'
   WriteJson $tmp @{version='007';root=$unicodeRoot}
   Require ((ReadJson $tmp).version -eq '007' -and (ReadJson $tmp).root -ceq $unicodeRoot) 'Atomic config test failed.'
   [IO.File]::WriteAllText($tmp,'{"secret":"SYNTHETIC_SECRET", broken',[Text.UTF8Encoding]::new($false))
   $caught=$false
   try{$null=ReadJson $tmp}catch{$caught=$true;Require (-not $_.Exception.Message.Contains('SYNTHETIC_SECRET')) 'JSON parse leaked private content.'}
   Require $caught 'Invalid JSON unexpectedly accepted.'
  }finally{Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue}
  Write-Host 'Stable manager synthetic self-test PASS; no tasks or private archive changed.'
 }
 }
}catch{
 # Only show explicitly authored validation messages; unexpected exception text
 # may include JSON, process arguments or credentials.
 if($_.Exception -is [System.Management.Automation.RuntimeException] -and $_.Exception.Message -notmatch '[\r\n]' -and $_.Exception.Message.Length -le 300 -and $_.Exception.Message -match '^(?:Managed |Unmanaged |Recovery |Recovered |Local JSON settings|Invalid |Missing |Selected |Manager is not installed|Existing |Archive folder|Select the existing|Tunnel |Synthetic |Save this file|Desktop |Stable |Ports |Other |Install scheduled|Stop requested|Another |No |MCP |Actual |Classification |Local MCP|Atomic |UTF-8 |Legacy |False |Version |Shortcut |JSON parse|Could not)'){
  Write-Host ('Manager stopped: '+$_.Exception.Message) -ForegroundColor Red
 }else{Write-Host 'Manager stopped: unexpected local error. Details withheld to protect private settings.' -ForegroundColor Red}
 exit 1
}
finally{if(-not $NoPause -and $Action -ne 'Run'){Read-Host 'Press Enter to close'|Out-Null}}
