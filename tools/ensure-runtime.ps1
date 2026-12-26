param([string]$ArchivePath=$env:R188_ELECTRON_ARCHIVE)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$runtime=Join-Path $root 'runtime'
$target=Join-Path $runtime 'electron.exe'
$archiveTemp=$null;$exeTemp=$null
function Regular($p,$dir){
 $i=Get-Item -LiteralPath $p -Force
 if(($i.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $i.PSIsContainer -ne $dir){throw "Unsafe file/directory: $p"}
 return $i
}
function Sha256File([string]$p){
 $stream=[IO.File]::Open($p,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
 $hasher=[Security.Cryptography.SHA256]::Create()
 try{return [BitConverter]::ToString($hasher.ComputeHash($stream)).Replace('-','').ToLowerInvariant()}finally{$hasher.Dispose();$stream.Dispose()}
}
function DownloadOfficial([string]$url,[string]$path,[long]$expected){
 # Scope TLS compatibility to this bootstrap process, not system settings.
 [Net.ServicePointManager]::SecurityProtocol=[Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
 $req=[Net.HttpWebRequest]::Create($url);$req.Method='GET';$req.Timeout=300000;$req.ReadWriteTimeout=300000;$req.AllowAutoRedirect=$true;$req.MaximumAutomaticRedirections=5;$req.UserAgent='R188-Island-runtime-bootstrap'
 $resp=$req.GetResponse()
 try{
  $uri=$resp.ResponseUri
  if($uri.Scheme -ne 'https' -or (@('github.com','release-assets.githubusercontent.com','objects.githubusercontent.com','github-releases.githubusercontent.com') -notcontains $uri.Host)){throw 'Unexpected official download redirect'}
  if([int]$resp.StatusCode -ne 200 -or ($resp.ContentLength -ge 0 -and $resp.ContentLength -ne $expected)){throw 'Unexpected official ZIP HTTP length/status'}
  $rs=$resp.GetResponseStream()
  try{
   $ws=[IO.File]::Open($path,[IO.FileMode]::Truncate,[IO.FileAccess]::Write,[IO.FileShare]::None)
   try{
    $buf=New-Object 'byte[]' 65536;[long]$total=0
    while(($n=$rs.Read($buf,0,$buf.Length)) -gt 0){$total+=$n;if($total -gt $expected){throw 'Official ZIP exceeds pinned length'};$ws.Write($buf,0,$n)}
    if($total -ne $expected){throw 'Official ZIP incomplete'}
   }finally{$ws.Dispose()}
  }finally{$rs.Dispose()}
 }finally{$resp.Dispose()}
}
function VerifyRow($r){
 $rel=[string]$r.path
 if($rel -notmatch '^runtime/[A-Za-z0-9_.+/-]+$' -or $rel -match '(^|/)\.\.?(/|$)'){throw 'Unsafe runtime path'}
 $p=[IO.Path]::GetFullPath((Join-Path $root $rel))
 if(!$p.StartsWith($runtime+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Unsafe runtime path'}
 $parent=[IO.Path]::GetDirectoryName($p)
 while($parent -ne $root){$null=Regular $parent $true;$parent=[IO.Path]::GetDirectoryName($parent)}
 $f=Regular $p $false
 if($f.Length -ne $r.bytes -or (Sha256File $p) -ne $r.sha256){throw "Runtime mismatch: $rel. Restore repository file."}
}
try {
 $null=Regular $root $true;$null=Regular $runtime $true
 $m=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'runtime-files.json') -Raw -Encoding UTF8|ConvertFrom-Json
 $url='https://github.com/electron/electron/releases/download/v45.8.2/electron-v45.8.2-win32-x64.zip';$zipSha='995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3';$exeSha='6c5e608d5ad6aabc47d95d1ff1769187f511c8d25a3c825ea8c06f47a2063391'
 $zipBytes=158598101
 if($m.schema -ne 'r188-runtime-bootstrap-v1' -or $m.version -ne '45.8.2' -or $m.archiveURL -cne $url -or $m.archiveSHA256 -ne $zipSha -or @($m.files).Count -ne 73){throw 'Unexpected runtime manifest'}
 $seen=@{};foreach($r in $m.files){if($seen.ContainsKey($r.path) -or $r.sha256 -notmatch '^[0-9a-fA-F]{64}$'){throw 'Invalid runtime manifest'};$seen[$r.path]=$r}
 $exe=$seen['runtime/electron.exe']
 if(!$exe -or $exe.bytes -ne 250922496 -or $exe.sha256 -ne $exeSha){throw 'Unexpected executable receipt'}
 foreach($r in $m.files){if($r.path -ne 'runtime/electron.exe'){VerifyRow $r}}
 if(@(Get-ChildItem -LiteralPath $runtime -Force|Where-Object {$_.Name -ieq 'electron.exe'}).Count){VerifyRow $exe;Write-Output 'Electron runtime verified.';exit 0}
 if([string]::IsNullOrWhiteSpace($ArchivePath)){
  $archiveTemp=Join-Path $runtime ('.r188-electron-'+[Guid]::NewGuid().ToString('N')+'.zip')
  $s=[IO.File]::Open($archiveTemp,[IO.FileMode]::CreateNew);$s.Dispose()
  Write-Output 'Downloading official Electron 45.8.2 (first launch only)...'
  DownloadOfficial $url $archiveTemp $zipBytes
  $ArchivePath=$archiveTemp
 }else{$ArchivePath=(Resolve-Path -LiteralPath $ArchivePath).Path}
 $af=Regular $ArchivePath $false
 if($af.Length -ne $zipBytes){throw 'Official ZIP length mismatch'}
 if((Sha256File $ArchivePath) -ne $zipSha){throw 'Official ZIP SHA256 mismatch; executable not installed.'}
 Add-Type -AssemblyName System.IO.Compression
 Add-Type -AssemblyName System.IO.Compression.FileSystem
 $z=[IO.Compression.ZipFile]::OpenRead($ArchivePath)
 try {
  $entries=@($z.Entries|Where-Object {$_.FullName -ceq 'electron.exe'})
  if($entries.Count -ne 1 -or $entries[0].Length -ne $exe.bytes){throw 'Unexpected ZIP entry'}
  $exeTemp=Join-Path $runtime ('.r188-electron-'+[Guid]::NewGuid().ToString('N')+'.tmp')
  $o=[IO.File]::Open($exeTemp,[IO.FileMode]::CreateNew)
  try{$s=$entries[0].Open();try{$s.CopyTo($o)}finally{$s.Dispose()}}finally{$o.Dispose()}
 }finally{$z.Dispose()}
 $f=Regular $exeTemp $false
 if($f.Length -ne $exe.bytes -or (Sha256File $exeTemp) -ne $exeSha){throw 'Extracted executable SHA256 mismatch'}
 $null=Regular $runtime $true
 if(@(Get-ChildItem -LiteralPath $runtime -Force|Where-Object {$_.Name -ieq 'electron.exe'}).Count){throw 'Executable appeared during setup; refusing overwrite'}
 [IO.File]::Move($exeTemp,$target);$exeTemp=$null
 VerifyRow $exe
 Write-Output 'Official Electron 45.8.2 installed and verified.';exit 0
}catch{[Console]::Error.WriteLine(('R188 runtime setup failed: '+$_.Exception.Message));exit 1}
finally{foreach($p in @($archiveTemp,$exeTemp)){if($p -and (Test-Path -LiteralPath $p)){try{$null=Regular $runtime $true;$null=Regular $p $false;if([IO.Path]::GetDirectoryName($p) -eq $runtime -and [IO.Path]::GetFileName($p) -match '^\.r188-electron-[0-9a-f]{32}\.(zip|tmp)$'){Remove-Item -LiteralPath $p -Force}}catch{[Console]::Error.WriteLine('Temporary file retained for safety.')}}}}

