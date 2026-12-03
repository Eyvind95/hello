# Stable local manager. No automatic download, no automatic fallback, no archive writes.
[CmdletBinding()]
param(
 [ValidateSet('Install','Start','Status','Stop','Run','SetVersion','SelfTest')][string]$Action='Status',
 [ValidatePattern('^[0-9]{3}$')][string]$Version='008',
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
$approved=@{'007'='414666739d4ba89a1d4b97857c1fc55050387c56';'008'='af3203031206989600f740cf46b04593915b9128'}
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
function AssertIdle{
 Require (-not (Running)) 'Stable manager is running. Save all chats, then use Stop first.'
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
 Require (-not (Running)) 'Stable manager is already running; stop it before reinstalling.'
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
function Child([string]$exe,[string]$arguments){
 $p=New-Object Diagnostics.ProcessStartInfo
 $p.FileName=$exe;$p.Arguments=$arguments;$p.WorkingDirectory=$base;$p.UseShellExecute=$false;$p.CreateNoWindow=$true
 return [Diagnostics.Process]::Start($p)
}
function EndChild($p){
 if($null -ne $p){try{if(-not $p.HasExited){$p.Kill();$null=$p.WaitForExit(5000)}}finally{$p.Dispose()}}
}
function State([string]$status,[string]$v,[int]$attempt=0,[string]$detail=''){
 WriteJson $statePath ([ordered]@{status=$status;version=$v;attempt=$attempt;workerPid=$PID;at=[DateTime]::UtcNow.ToString('o');detail=$detail})
}
function Run{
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
   $py=$null;$tunnel=$null
   try{
    State 'starting' $c.version $attempt
    $rng=[Security.Cryptography.RandomNumberGenerator]::Create();$keyBytes=New-Object byte[] 32
    try{$rng.GetBytes($keyBytes)}finally{$rng.Dispose()}
    $key=([BitConverter]::ToString($keyBytes)).Replace('-','').ToLowerInvariant()
    $env:GALARCHIVE_HTTP_KEY=$key
    $env:MCP_SERVER_URL='http://127.0.0.1:18767/mcp'
    $env:MCP_EXTRA_HEADERS='X-GalArchive-Local-Key: '+$key
    $env:MCP_DISCOVERY_EXTRA_HEADERS=$env:MCP_EXTRA_HEADERS
    $py=Child $python ('"'+$server+'" --http')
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
      $ready=$true;break
     }catch{Start-Sleep -Milliseconds 500}
    }
    if(Test-Path -LiteralPath $stopPath){break}
    Require $ready 'Selected server failed local discovery.'
    $tunnel=Child $runtime 'run --health.listen-addr 127.0.0.1:18766'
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
   finally{try{EndChild $tunnel}finally{EndChild $py}}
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
 $ports=@(Ports)
 foreach($p in $ports){Write-Host ('Local port '+$p.LocalPort+' PID '+$p.OwningProcess)}
 if(-not (Running) -and $ports.Count){Write-Warning 'Unmanaged listener detected. Actual remote version is not established by this status.'}
 if(-not $ports.Count){Write-Host 'No local listeners.'}
}
try{
 switch($Action){
 'Install'{Install}
 'Start'{$null=ReadConfig;if(Running){Write-Host 'Already running.'}else{AssertIdle;Require (Task) 'Install scheduled task first.';Remove-Item -LiteralPath $stopPath -Force -ErrorAction SilentlyContinue;Start-ScheduledTask -TaskName $taskName -TaskPath '\';Write-Host 'Start requested. Use Status to verify.'}}
 'Status'{ShowStatus}
 'Stop'{if(Running){[IO.File]::WriteAllText($stopPath,'stop');for($i=0;$i -lt 25 -and (Running);$i++){Start-Sleep -Seconds 1};Require (-not (Running)) 'Stop requested but worker is still running. No unrelated process was killed.';ShowStatus}else{Write-Host 'Stable worker is not running. Unmanaged processes were not stopped.'}}
 'Run'{Run}
 'SetVersion'{AssertIdle;$c=ReadConfig -SkipReleaseCheck;$blob=$approved[$Version];if($ApprovedGitBlob){$blob=$ApprovedGitBlob};$server=ResolveRelease $Version $blob;SelfTestRelease $server;$c.version=$Version;$c.gitBlob=$blob;WriteJson $configPath $c;$null=ReadConfig;Write-Host ('Selected '+(ReleaseVersion $Version)+'. No process started.')}
 'SelfTest'{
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
 if($_.Exception -is [System.Management.Automation.RuntimeException] -and $_.Exception.Message -notmatch '[\r\n]' -and $_.Exception.Message.Length -le 300 -and $_.Exception.Message -match '^(?:Local JSON settings|Invalid |Missing |Selected |Manager is not installed|Existing |Archive folder|Select the existing|Tunnel |Synthetic |Save this file|Desktop |Stable |Ports |Other |Install scheduled|Stop requested|Another |No |MCP |Actual |Classification |Local MCP|Atomic |UTF-8 |Legacy |False |Version |Shortcut |JSON parse|Could not)'){
  Write-Host ('Manager stopped: '+$_.Exception.Message) -ForegroundColor Red
 }else{Write-Host 'Manager stopped: unexpected local error. Details withheld to protect private settings.' -ForegroundColor Red}
 exit 1
}
finally{if(-not $NoPause -and $Action -ne 'Run'){Read-Host 'Press Enter to close'|Out-Null}}
