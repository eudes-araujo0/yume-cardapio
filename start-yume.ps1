param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$appRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$dataRoot = Join-Path $appRoot 'data'
$statePath = Join-Path $dataRoot 'app-process.json'
New-Item -ItemType Directory -Force -Path $dataRoot | Out-Null

function Test-YumeServer([int]$candidatePort) {
  try {
    $response = Invoke-RestMethod -Uri "http://127.0.0.1:$candidatePort/api/bootstrap" -TimeoutSec 2
    return [bool]($response.settings.breakfastStart -and $response.products)
  } catch { return $false }
}

if (Test-Path -LiteralPath $statePath) {
  try {
    $saved = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
    if (Test-YumeServer ([int]$saved.port)) {
      if (-not $NoBrowser) { Start-Process "http://127.0.0.1:$($saved.port)/admin" }
      Write-Host "Yume Estacao aberta em http://127.0.0.1:$($saved.port)/admin"
      exit 0
    }
  } catch {}
}

if (Test-YumeServer 4173) {
  if (-not $NoBrowser) { Start-Process 'http://127.0.0.1:4173/admin' }
  Write-Host 'Painel Yume ja ativo em http://127.0.0.1:4173/admin'
  exit 0
}

$nodeExe = Join-Path $appRoot 'runtime\node.exe'
if (-not (Test-Path -LiteralPath $nodeExe)) {
  $nodeCommand = Get-Command node -ErrorAction SilentlyContinue
  if (-not $nodeCommand) { throw 'Runtime Node nao encontrado. Extraia o ZIP completo antes de iniciar.' }
  $nodeExe = $nodeCommand.Source
}

$chosenPort = $null
foreach ($candidatePort in 4173..4180) {
  $client = New-Object System.Net.Sockets.TcpClient
  try { $client.Connect('127.0.0.1', $candidatePort) }
  catch { $chosenPort = $candidatePort; break }
  finally { $client.Dispose() }
}
if (-not $chosenPort) { throw 'As portas 4173 a 4180 estao ocupadas.' }

$env:PORT = [string]$chosenPort
$scriptPath = Join-Path $appRoot 'server.js'
$started = Start-Process -FilePath $nodeExe -ArgumentList "`"$scriptPath`"" -WorkingDirectory $appRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $dataRoot 'server.log') -RedirectStandardError (Join-Path $dataRoot 'server-error.log')
@{ pid = $started.Id; port = $chosenPort; executable = $nodeExe } | ConvertTo-Json | Set-Content -LiteralPath $statePath -Encoding UTF8
for ($attempt = 0; $attempt -lt 30; $attempt++) {
  if (Test-YumeServer $chosenPort) {
    if (-not $NoBrowser) { Start-Process "http://127.0.0.1:$chosenPort/admin" }
    Write-Host "Yume Estacao aberta em http://127.0.0.1:$chosenPort/admin"
    exit 0
  }
  Start-Sleep -Milliseconds 300
}
throw 'O servidor nao iniciou. Consulte data\server-error.log.'
