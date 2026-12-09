# Assistente por usuario: sem administrador, sem alterar politicas de seguranca.
$ErrorActionPreference = 'Stop'
try {
  $raw = Read-Host 'Cole a URL HTTPS oficial fornecida pela direcao (sem parametros)'
  $uri = $null
  if (-not [Uri]::TryCreate($raw,[UriKind]::Absolute,[ref]$uri) -or
      $uri.Scheme -ne 'https' -or $uri.UserInfo -or $uri.Query -or $uri.Fragment -or
      $raw -match '[\s"<>]' -or $uri.AbsoluteUri -match '[\s"<>]') {
    throw 'URL invalida. Use somente a URL HTTPS oficial sem parametros ou fragmentos.'
  }
  Write-Host "Endereco: $($uri.AbsoluteUri)"
  if ((Read-Host 'Confirma que este e o endereco fornecido pela direcao? (S/N)') -ne 'S') { exit 1 }
  $candidates = @()
  foreach ($base in @(${env:ProgramFiles(x86)},$env:ProgramFiles,$env:LOCALAPPDATA)) {
    if ($base) { $candidates += (Join-Path $base 'Microsoft\Edge\Application\msedge.exe') }
  }
  $edge = $candidates | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
  if (-not $edge) { throw 'Microsoft Edge nao encontrado. Abra o endereco oficial em um navegador compativel.' }
  Start-Process -FilePath $edge -ArgumentList @($uri.AbsoluteUri)
  Write-Host 'No Edge: menu ... > Mais ferramentas > Aplicativos > Instalar este site como aplicativo.'
  Write-Host 'Confirme a instalacao e escolha criar atalho/ fixar na barra de tarefas, se disponivel.'
  Write-Host 'O assistente apenas abriu o site. A instalacao precisa ser confirmada pelo usuario.'
} catch {
  Write-Error $_.Exception.Message
  exit 1
}
