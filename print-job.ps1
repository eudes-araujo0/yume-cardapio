param(
  [Parameter(Mandatory=$true)][string]$Path,
  [Parameter(Mandatory=$true)][string]$PrinterName,
  [ValidateSet(58,80)][int]$WidthMm = 80,
  [switch]$PreviewOnly
)
$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Drawing
$installed = @([System.Drawing.Printing.PrinterSettings]::InstalledPrinters | ForEach-Object { [string]$_ })
if ($PrinterName -notin $installed) {
  [Console]::Error.WriteLine("Impressora nao encontrada: $PrinterName")
  exit 3
}
try {
  $printer = Get-Printer -Name $PrinterName -ErrorAction Stop
  $status = [string]$printer.PrinterStatus
  if ($status -match 'Offline|Error|Stopped|NotAvailable|OutOfPaper|PaperJam|DoorOpen') {
    [Console]::Error.WriteLine("Impressora indisponivel: $PrinterName ($status)")
    exit 3
  }
} catch { }

try {
  $receipt = Get-Content -LiteralPath $Path -Raw -Encoding UTF8 | ConvertFrom-Json
  $lines = @($receipt.lines)
  $document = [System.Drawing.Printing.PrintDocument]::new()
  $document.PrinterSettings.PrinterName = $PrinterName
  if (-not $document.PrinterSettings.IsValid) { throw 'Impressora inválida para o Windows.' }
  $document.PrintController = if ($PreviewOnly) { [System.Drawing.Printing.PreviewPrintController]::new() } else { [System.Drawing.Printing.StandardPrintController]::new() }
  $document.OriginAtMargins = $false
  $document.DefaultPageSettings.Margins = [System.Drawing.Printing.Margins]::new(0,0,0,0)
  $paperWidth = [int][Math]::Round($WidthMm * 100 / 25.4)
  # Drivers de bobina costumam limitar o comprimento de uma página.
  $estimatedHeightMm = [Math]::Min(260, [Math]::Max(65, $lines.Count * 4.6 + 30))
  $paperHeight = [int][Math]::Ceiling($estimatedHeightMm * 100 / 25.4)
  $document.DefaultPageSettings.PaperSize = [System.Drawing.Printing.PaperSize]::new("Yume ${WidthMm}mm", $paperWidth, $paperHeight)

  $monoSize = if ($WidthMm -eq 80) { 8.5 } else { 7.5 }
  $amountSize = if ($WidthMm -eq 80) { 8.0 } else { $monoSize }
  $fonts = @{
    body = [System.Drawing.Font]::new('Consolas', [single]$monoSize)
    rule = [System.Drawing.Font]::new('Consolas', [single]$monoSize)
    detail = [System.Drawing.Font]::new('Consolas', [single]$monoSize)
    note = [System.Drawing.Font]::new('Consolas', [single]$monoSize, [System.Drawing.FontStyle]::Bold)
    item = [System.Drawing.Font]::new('Consolas', [single]$amountSize, [System.Drawing.FontStyle]::Bold)
    paid_item = [System.Drawing.Font]::new('Consolas', [single]$amountSize, [System.Drawing.FontStyle]::Strikeout)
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
  $contentStart = 0
  if ($logo) {
    for ($i = 0; $i -lt $lines.Count; $i++) {
      if ([string]$lines[$i].text -in @('COMANDA DE PRODUÇÃO', 'CONTA DE CONSUMO · NÃO FISCAL')) { $contentStart = $i; break }
    }
  }
  $script:printLines = @($lines | Select-Object -Skip $contentStart)
  $script:nextLine = 0
  $script:pageNumber = 0
  $script:continuationLabel = 'YUME - CONTINUACAO'
  foreach ($line in $script:printLines) {
    if ([string]$line.text -match '^(PEDIDO|MESA)\s') { $script:continuationLabel += " - $($line.text)"; break }
  }
  $document.add_PrintPage({
    param($sender, $e)
    $g = $e.Graphics
    $g.PageUnit = [System.Drawing.GraphicsUnit]::Millimeter
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::SingleBitPerPixelGridFit
    $pageHeightMm = [single]($e.PageBounds.Height * 25.4 / 100)
    $bottom = [single][Math]::Min(252, $pageHeightMm - 8)
    if ($bottom -lt 45) { throw 'A altura configurada para o papel é insuficiente para imprimir a comanda.' }
    $y = [single]2.0
    $printWidth = [single]($WidthMm - 4)
    if ($script:pageNumber -eq 0 -and $logo) {
      $logoHeight = [single]($printWidth * $logo.Height / $logo.Width)
      $g.DrawImage($logo, [single]2, [single]$y, $printWidth, $logoHeight)
      $y += $logoHeight + 2
    } elseif ($script:pageNumber -gt 0) {
      $g.DrawString("$script:continuationLabel - $($script:pageNumber + 1)", $fonts.section, $ink, [System.Drawing.RectangleF]::new([single]2, $y, $printWidth, [single]6))
      $y += 7
    }
    $firstLineOnPage = $script:nextLine
    while ($script:nextLine -lt $script:printLines.Count) {
      $line = $script:printLines[$script:nextLine]
      $style = [string]$line.style
      $font = if ($fonts.ContainsKey($style)) { $fonts[$style] } else { $fonts.body }
      $height = [single]($font.GetHeight($g) + 0.4)
      if ($y + $height + 1 -gt $bottom) { break }
      $area = [System.Drawing.RectangleF]::new([single]2, [single]$y, $printWidth, [single]($height + 1))
      $g.DrawString([string]$line.text, $font, $ink, $area)
      $y += $height
      $script:nextLine++
    }
    if ($script:nextLine -eq $firstLineOnPage) { throw 'Nenhuma linha coube nesta página. Confira o tamanho do papel no driver.' }
    $e.HasMorePages = $script:nextLine -lt $script:printLines.Count
    $script:pageNumber++
  })
  $document.Print()
  if ($script:nextLine -ne $script:printLines.Count) { throw 'A impressão terminou antes do final da comanda.' }
  if ($PreviewOnly) {
    @{ pages = @($document.PrintController.GetPreviewPageInfo()).Count; lines = $script:nextLine } | ConvertTo-Json -Compress
  }
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
} finally {
  if ($document) { $document.Dispose() }
  if ($logo) { $logo.Dispose() }
  if ($fonts) { foreach ($font in $fonts.Values) { $font.Dispose() } }
}
