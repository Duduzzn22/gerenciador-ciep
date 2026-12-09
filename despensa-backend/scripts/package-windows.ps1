param([string]$Destino = (Join-Path $PSScriptRoot '..\dist-windows'))
$ErrorActionPreference = 'Stop'
$origem = Join-Path $PSScriptRoot '..\windows'
New-Item -Path $Destino -ItemType Directory -Force | Out-Null
$zip = Join-Path $Destino 'Despensa-Digital-PWA-Windows.zip'
Compress-Archive -LiteralPath @(
  (Join-Path $origem 'Instalar-Despensa.cmd'),
  (Join-Path $origem 'Instalar-Despensa.ps1'),
  (Join-Path $origem 'LEIA-ME.txt')
) -DestinationPath $zip -Force
Get-FileHash -Algorithm SHA256 -LiteralPath $zip
