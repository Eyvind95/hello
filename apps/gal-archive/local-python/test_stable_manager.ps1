# Real Windows task/shortcut operations on disposable CI VM only, fake credentials.
$ErrorActionPreference='Stop'
function Assert($ok,$message){if(-not $ok){throw $message}}
Assert ($env:GITHUB_ACTIONS -eq 'true') 'Run only in disposable CI.'
$base=Join-Path ([IO.Path]::GetTempPath()) ('galarchive-manager-ci-'+[Guid]::NewGuid().ToString('N'))
$desktop=[Environment]::GetFolderPath('Desktop')
$legacy='GalArchive CI legacy V005'
$stable='GalArchive Python Stable Manager'
$local=$env:LOCALAPPDATA
$names=@('GalArchive Start.lnk','GalArchive Status.lnk','GalArchive Stop.lnk')
$ps=Join-Path $PSHOME 'powershell.exe'
try{
 Assert (-not (Get-ScheduledTask -TaskName $stable,$legacy -ErrorAction SilentlyContinue)) 'Unexpected existing tasks.'
 $null=New-Item -ItemType Directory -Path $base
 $null=New-Item -ItemType Directory -Path $desktop -Force
 foreach($n in $names){Assert (-not (Test-Path -LiteralPath (Join-Path $desktop $n))) 'Unexpected existing shortcut.'}
 foreach($n in @('manage-galarchive.ps1','galarchive_mcp_v007.py','galarchive_mcp_v008.py')){Copy-Item -LiteralPath (Join-Path $PSScriptRoot $n) -Destination $base}
 Copy-Item -LiteralPath $env:ComSpec -Destination (Join-Path $base 'tunnel-client-runtime.exe')
 python -m venv (Join-Path $base '.venv')
 Assert ($LASTEXITCODE -eq 0) 'venv failed'
 & (Join-Path $base '.venv\Scripts\python.exe') -m pip install 'mcp==1.30.0'
 Assert ($LASTEXITCODE -eq 0) 'MCP installation failed'
 $env:LOCALAPPDATA=Join-Path $base 'local'
 $env:GALARCHIVE_ROOT=Join-Path $base 'archive'
 $null=New-Item -ItemType Directory -Path $env:GALARCHIVE_ROOT
 $env:CONTROL_PLANE_TUNNEL_ID='fixture-tunnel'
 $env:CONTROL_PLANE_API_KEY='fixture-not-a-real-credential'
 $user=[Security.Principal.WindowsIdentity]::GetCurrent().Name
 $arg='-NoProfile -File "'+(Join-Path $base 'manage-galarchive-v005.ps1')+'" -Action Start'
 $a=New-ScheduledTaskAction -Execute $ps -Argument $arg
 $t=New-ScheduledTaskTrigger -AtLogOn -User $user
 $p=New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
 $null=Register-ScheduledTask -TaskName $legacy -Action $a -Trigger $t -Principal $p
 $shell=New-Object -ComObject WScript.Shell
 foreach($n in $names){$s=$shell.CreateShortcut((Join-Path $desktop $n));$s.TargetPath=$ps;$s.Arguments=$arg;$s.Save()}
 $manager=Join-Path $base 'manage-galarchive.ps1'
 function InvokeManager([string]$action,[string]$version='008',[bool]$success=$true){
  & $ps -NoProfile -ExecutionPolicy Bypass -File $manager -Action $action -Version $version -NoPause
  Assert (($LASTEXITCODE -eq 0) -eq $success) ('Unexpected result for '+$action)
 }
 InvokeManager 'Install'
 Assert ((Get-ScheduledTask -TaskName $legacy).State -eq 'Disabled') 'Legacy task still enabled'
 Assert ((Get-ScheduledTask -TaskName $stable).Actions[0].Arguments -match 'manage-galarchive\.ps1') 'Stable task target incorrect'
 foreach($n in $names){$s=$shell.CreateShortcut((Join-Path $desktop $n));Assert ($s.Arguments -match 'manage-galarchive\.ps1') 'Stable shortcut incorrect'}
 $config=Join-Path $env:LOCALAPPDATA 'GalArchive\StableManager\config.json'
 $c=Get-Content -LiteralPath $config -Raw|ConvertFrom-Json
 Assert ($c.version -eq '008' -and $c.secret -ne $env:CONTROL_PLANE_API_KEY) 'Configuration or encryption incorrect'
 $secret=ConvertTo-SecureString $c.secret
 $ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
 try{Assert ([Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) -eq $env:CONTROL_PLANE_API_KEY) 'DPAPI readback failed'}finally{[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr);$secret.Dispose()}
 $before=$c.secret
 InvokeManager 'SetVersion' '007'
 Assert ((Get-Content -LiteralPath $config -Raw|ConvertFrom-Json).version -eq '007') 'Explicit rollback failed'
 InvokeManager 'SetVersion' '008'
 $c=Get-Content -LiteralPath $config -Raw|ConvertFrom-Json
 Assert ($c.version -eq '008' -and $c.secret -eq $before) 'Version change modified credentials'
 $listener=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,18767)
 try{$listener.Start();InvokeManager 'Start' '008' $false;Assert ($listener.Server.IsBound) 'Unmanaged listener was affected'}finally{$listener.Stop()}
 InvokeManager 'Status'
 InvokeManager 'Stop'
 Assert (@(Get-ChildItem -LiteralPath (Split-Path $config) -Directory -Filter 'migration-*').Count -eq 1) 'Missing migration backups'
 Write-Host 'Actual task registration, shortcut migration, DPAPI, pinned version change, and occupied-port refusal PASS.'
}finally{
 foreach($n in @($stable,$legacy)){Unregister-ScheduledTask -TaskName $n -Confirm:$false -ErrorAction SilentlyContinue}
 foreach($n in $names){Remove-Item -LiteralPath (Join-Path $desktop $n) -Force -ErrorAction SilentlyContinue}
 $env:LOCALAPPDATA=$local
 Remove-Item -LiteralPath $base -Recurse -Force -ErrorAction SilentlyContinue
}
