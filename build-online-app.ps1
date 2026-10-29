$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) { throw 'Compilador .NET Framework do Windows não encontrado.' }

$temporaryExe = Join-Path ([IO.Path]::GetTempPath()) ("YumeEstacao-" + [guid]::NewGuid().ToString('N') + '.exe')
$outputZip = Join-Path $root 'public\downloads\Yume-Estacao-Online.zip'
$temporaryZip = "$outputZip.new"
try {
  & $compiler /nologo /target:winexe /reference:System.Windows.Forms.dll /reference:System.Drawing.dll "/win32icon:$(Join-Path $root 'public\favicon.ico')" "/out:$temporaryExe" (Join-Path $root 'YumeEstacaoLauncher.cs')
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $temporaryExe)) { throw 'Não foi possível compilar o aplicativo.' }

  Add-Type -AssemblyName System.IO.Compression
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  if (Test-Path -LiteralPath $temporaryZip) { Remove-Item -LiteralPath $temporaryZip -Force }
  $archive = [IO.Compression.ZipFile]::Open($temporaryZip,[IO.Compression.ZipArchiveMode]::Create)
  try {
    $files = @(
      @{ source = $temporaryExe; name = 'Yume Estacao Online/Yume Estação.exe' },
      @{ source = (Join-Path $root 'station.ps1'); name = 'Yume Estacao Online/station.ps1' },
      @{ source = (Join-Path $root 'print-job.ps1'); name = 'Yume Estacao Online/print-job.ps1' },
      @{ source = (Join-Path $root 'LEIA-ME-ONLINE.txt'); name = 'Yume Estacao Online/LEIA-ME-ONLINE.txt' },
      @{ source = (Join-Path $root 'public\favicon.ico'); name = 'Yume Estacao Online/yume.ico' },
      @{ source = (Join-Path $root 'public\assets\logo-horizontal.png'); name = 'Yume Estacao Online/public/assets/logo-horizontal.png' },
      @{ source = (Join-Path $root 'public\assets\logo-perfil.png'); name = 'Yume Estacao Online/public/assets/logo-perfil.png' }
    )
    foreach ($file in $files) {
      [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$file.source,$file.name,[IO.Compression.CompressionLevel]::Optimal)
    }
  } finally { $archive.Dispose() }
  Move-Item -LiteralPath $temporaryZip -Destination $outputZip -Force
  Write-Output "Pacote atualizado: $outputZip"
} finally {
  if (Test-Path -LiteralPath $temporaryExe) { Remove-Item -LiteralPath $temporaryExe -Force }
  if (Test-Path -LiteralPath $temporaryZip) { Remove-Item -LiteralPath $temporaryZip -Force }
}
