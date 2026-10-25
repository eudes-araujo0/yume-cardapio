$ErrorActionPreference = 'Stop'
$appRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$statePath = Join-Path $appRoot 'data\app-process.json'
if (-not (Test-Path -LiteralPath $statePath)) { Write-Host 'Nenhuma instancia iniciada por este aplicativo.'; exit 0 }
$saved = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
$targetProcess = Get-CimInstance Win32_Process -Filter "ProcessId = $($saved.pid)" -ErrorAction SilentlyContinue
$expectedScript = [regex]::Escape((Join-Path $appRoot 'server.js'))
$expectedExecutable = if ($saved.executable) { [string]$saved.executable } else { Join-Path $appRoot 'runtime\node.exe' }
if ($targetProcess -and $targetProcess.CommandLine -match $expectedScript -and $targetProcess.ExecutablePath -eq $expectedExecutable) {
  Stop-Process -Id ([int]$saved.pid) -Force
  Write-Host 'Yume Estacao encerrada.'
} else { Write-Host 'A instancia ja estava encerrada ou pertence a outro programa.' }
Remove-Item -LiteralPath $statePath -Force
