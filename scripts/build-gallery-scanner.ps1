$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
& $compiler /nologo /target:exe /optimize+ "/out:$project\GalleryTagScanner.exe" "$PSScriptRoot\GalleryTagScanner.cs"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
