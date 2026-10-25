param(
  [Parameter(Mandatory=$true)][string]$Path,
  [Parameter(Mandatory=$true)][string]$PrinterName,
  [ValidateSet(50,58,80)][int]$WidthMm = 80
)
$ErrorActionPreference = 'Stop'

try {
  $printer = Get-Printer -Name $PrinterName -ErrorAction Stop
  $status = [string]$printer.PrinterStatus
  $device = Get-CimInstance Win32_Printer -ErrorAction SilentlyContinue | Where-Object { $_.Name -eq $PrinterName } | Select-Object -First 1
  if ($status -match 'Offline|Error|Stopped|NotAvailable|OutOfPaper|PaperJam|DoorOpen' -or $device.WorkOffline -or $device.PrinterStatus -eq 7) {
    [Console]::Error.WriteLine("Impressora indisponivel: $PrinterName ($status)")
    exit 3
  }
} catch {
  [Console]::Error.WriteLine("Impressora nao encontrada: $PrinterName")
  exit 3
}

try {
  Add-Type -AssemblyName System.Drawing
  $receipt = Get-Content -LiteralPath $Path -Raw -Encoding UTF8 | ConvertFrom-Json
  $lines = @($receipt.lines)
  $document = [System.Drawing.Printing.PrintDocument]::new()
  $document.PrinterSettings.PrinterName = $PrinterName
  if (-not $document.PrinterSettings.IsValid) { throw 'Impressora inválida para o Windows.' }
  $document.PrintController = [System.Drawing.Printing.StandardPrintController]::new()
  $document.OriginAtMargins = $false
  $document.DefaultPageSettings.Margins = [System.Drawing.Printing.Margins]::new(0,0,0,0)
  $paperWidth = [int][Math]::Round($WidthMm * 100 / 25.4)
  $paperHeight = [int][Math]::Min(32000, [Math]::Max(600, [Math]::Ceiling(($lines.Count * 5.5 + 25) * 100 / 25.4)))
  $document.DefaultPageSettings.PaperSize = [System.Drawing.Printing.PaperSize]::new("Yume ${WidthMm}mm", $paperWidth, $paperHeight)

  $monoSize = if ($WidthMm -eq 80) { 8.5 } elseif ($WidthMm -eq 58) { 7.5 } else { 7.0 }
  $amountSize = if ($WidthMm -eq 80) { 8.0 } else { $monoSize }
  $fonts = @{
    body = [System.Drawing.Font]::new('Consolas', [single]$monoSize)
    rule = [System.Drawing.Font]::new('Consolas', [single]$monoSize)
    detail = [System.Drawing.Font]::new('Consolas', [single]$monoSize)
    note = [System.Drawing.Font]::new('Consolas', [single]$monoSize, [System.Drawing.FontStyle]::Bold)
    item = [System.Drawing.Font]::new('Consolas', [single]$monoSize, [System.Drawing.FontStyle]::Bold)
    tag = [System.Drawing.Font]::new('Consolas', [single]$monoSize, [System.Drawing.FontStyle]::Bold)
    subtitle = [System.Drawing.Font]::new('Consolas', [single]($monoSize - 0.5))
    section = [System.Drawing.Font]::new('Consolas', [single]$monoSize, [System.Drawing.FontStyle]::Bold)
    summary = [System.Drawing.Font]::new('Consolas', [single]$amountSize, [System.Drawing.FontStyle]::Bold)
    brand = [System.Drawing.Font]::new('Segoe UI', [single]17, [System.Drawing.FontStyle]::Bold)
    order = [System.Drawing.Font]::new('Segoe UI', [single]12, [System.Drawing.FontStyle]::Bold)
    total = [System.Drawing.Font]::new('Consolas', [single]$amountSize, [System.Drawing.FontStyle]::Bold)
    footer = [System.Drawing.Font]::new('Consolas', [single]($monoSize - 0.5))
  }
  $ink = [System.Drawing.Brushes]::Black
  $logoPath = Join-Path $PSScriptRoot 'public\assets\logo-horizontal.png'
  $logo = if (Test-Path -LiteralPath $logoPath) { [System.Drawing.Image]::FromFile($logoPath) } else { $null }
  $document.add_PrintPage({
    param($sender, $e)
    $g = $e.Graphics
    $g.PageUnit = [System.Drawing.GraphicsUnit]::Millimeter
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::SingleBitPerPixelGridFit
    $y = 2.0
    $printWidth = [single]($WidthMm - 4)
    if ($logo) {
      $logoHeight = [single]($printWidth * $logo.Height / $logo.Width)
      $g.DrawImage($logo, [single]2, [single]$y, $printWidth, $logoHeight)
      $y += $logoHeight + 2
    }
    $contentStarted = $false
    foreach ($line in $lines) {
      if ($logo -and -not $contentStarted) {
        if ([string]$line.text -ne 'COMANDA DE PRODUÇÃO') { continue }
        $contentStarted = $true
      }
      $style = [string]$line.style
      $font = if ($fonts.ContainsKey($style)) { $fonts[$style] } else { $fonts.body }
      $height = [single]($font.GetHeight($g) + 0.4)
      $area = [System.Drawing.RectangleF]::new([single]2, [single]$y, $printWidth, [single]($height + 1))
      $g.DrawString([string]$line.text, $font, $ink, $area)
      $y += $height
    }
    $e.HasMorePages = $false
  })
  $document.Print()
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
} finally {
  if ($document) { $document.Dispose() }
  if ($logo) { $logo.Dispose() }
  if ($fonts) { foreach ($font in $fonts.Values) { $font.Dispose() } }
}
