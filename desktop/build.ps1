param([string]$NodeDir = (Split-Path (Get-Command node.exe -ErrorAction Stop).Source),
      [string]$Output = (Join-Path $PSScriptRoot '..\Money.exe'))
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$project = Split-Path $PSScriptRoot
$archive = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString()+'.zip')
try {
  & "$NodeDir/node.exe" --check "$project/server.js"
  if ($LASTEXITCODE) { throw 'Invalid server.js' }
  $zip = [IO.Compression.ZipFile]::Open($archive,'Create')
  try {
    foreach ($name in 'node.exe','LICENSE','server.js','public/index.html','public/styles.css','public/app.js','indicators.js','public/menu.js','public/money.css','public/desk.html','public/desk.js','public/regime.js','public/compare.html','public/compare.css','public/compare.js','active.js','indices.js','environment.js','collect.js','public/environment.html','public/environment.css','public/board.js') {
      $src = if ($name -in 'node.exe','LICENSE') { $NodeDir } else { $project }
      [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,(Join-Path $src $name),$name)
    }
  } finally { $zip.Dispose() }
  & "$env:windir/Microsoft.NET/Framework64/v4.0.30319/csc.exe" /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll "/out:$Output" "/resource:$archive,payload" "/win32icon:$PSScriptRoot\Money.ico" "$PSScriptRoot\Money.cs"
  if ($LASTEXITCODE) { throw 'Compilation failed' }
} finally { if(Test-Path -LiteralPath $archive){Remove-Item -LiteralPath $archive} }
