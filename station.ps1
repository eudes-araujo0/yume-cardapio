$ErrorActionPreference = 'Stop'
$appRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$script:cloudMode = -not [string]::IsNullOrWhiteSpace($env:YUME_CLOUD_URL)
if ($script:cloudMode -and $env:YUME_CLOUD_URL -notmatch '^https://') { throw 'A conexão online exige um endereço HTTPS.' }
if (-not $script:cloudMode) { & (Join-Path $appRoot 'start-yume.ps1') -NoBrowser | Out-Null }
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

$statePath = Join-Path $appRoot 'data\app-process.json'
$stationPort = if (Test-Path -LiteralPath $statePath) { try { [int](Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json).port } catch { 4173 } } else { 4173 }
$script:base = if ($script:cloudMode) { $env:YUME_CLOUD_URL.TrimEnd('/') } else { "http://127.0.0.1:$stationPort" }
$script:requestTimeout = if ($script:cloudMode) { 25 } else { 3 }
if (-not $script:cloudMode) {
  try { Invoke-RestMethod -Uri "$script:base/api/bootstrap" -TimeoutSec 2 | Out-Null }
  catch { $script:base = 'http://127.0.0.1:4173' }
}
$script:session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$script:authenticated = $false
$script:printerReady = $false
$script:orders = @()
$script:lastOrders = ''
$font = [System.Drawing.Font]::new('Segoe UI', [single]10)
$form = [System.Windows.Forms.Form]::new()
$form.Text = 'Yume Estação · Pedidos e Impressão'
$form.Size = [System.Drawing.Size]::new(900, 755)
$form.MinimumSize = [System.Drawing.Size]::new(900, 755)
$form.StartPosition = 'CenterScreen'
$form.BackColor = [System.Drawing.Color]::FromArgb(247, 247, 243)
$form.Font = $font

function Label($text, $x, $y, $w, $h = 25) {
  $control = [System.Windows.Forms.Label]::new()
  $control.Text = $text
  $control.Location = [System.Drawing.Point]::new($x, $y)
  $control.Size = [System.Drawing.Size]::new($w, $h)
  $form.Controls.Add($control)
  return $control
}
function Button($text, $x, $y, $w, $h = 34) {
  $control = [System.Windows.Forms.Button]::new()
  $control.Text = $text
  $control.Location = [System.Drawing.Point]::new($x, $y)
  $control.Size = [System.Drawing.Size]::new($w, $h)
  $control.FlatStyle = 'Flat'
  $control.BackColor = [System.Drawing.Color]::FromArgb(40, 65, 47)
  $control.ForeColor = [System.Drawing.Color]::White
  $form.Controls.Add($control)
  return $control
}
function Combo($x, $y, $w) {
  $control = [System.Windows.Forms.ComboBox]::new()
  $control.Location = [System.Drawing.Point]::new($x, $y)
  $control.Size = [System.Drawing.Size]::new($w, 30)
  $control.DropDownStyle = 'DropDownList'
  $form.Controls.Add($control)
  return $control
}

$profilePath = Join-Path $appRoot 'public\assets\logo-perfil.png'
$profile = [System.Windows.Forms.PictureBox]::new()
$profile.Location = [System.Drawing.Point]::new(24, 13)
$profile.Size = [System.Drawing.Size]::new(52, 52)
$profile.SizeMode = 'Zoom'
if (Test-Path -LiteralPath $profilePath) { $profile.Image = [System.Drawing.Image]::FromFile($profilePath) }
$form.Controls.Add($profile)
$title = Label 'YUME  |  ESTAÇÃO WINDOWS' 88 18 480 35
$title.Font = [System.Drawing.Font]::new('Segoe UI', [single]17, [System.Drawing.FontStyle]::Bold)
$intro = Label $(if ($script:cloudMode) { 'Pedidos e impressora sincronizados com o site online.' } else { 'Pedidos, pagamentos e impressora sincronizados com o painel local.' }) 24 55 700
$intro.ForeColor = [System.Drawing.Color]::DimGray
$passwordLabel = Label 'Senha do painel' 24 96 145
$password = [System.Windows.Forms.TextBox]::new()
$password.Location = [System.Drawing.Point]::new(24, 121)
$password.Size = [System.Drawing.Size]::new(180, 30)
$password.UseSystemPasswordChar = $true
$form.Controls.Add($password)
$login = Button 'Entrar' 215 120 100
$openPanel = Button 'Abrir painel' 630 22 112
$openMenu = Button 'Cardápio' 750 22 112

Label 'Impressora instalada no Windows' 24 179 310 | Out-Null
$printers = Combo 24 205 365
$findPrinters = Button 'Buscar impressoras' 399 202 145
Label 'Papel' 560 179 120 | Out-Null
$paper = Combo 560 205 100
[void]$paper.Items.Add('80 mm')
[void]$paper.Items.Add('58 mm')
[void]$paper.Items.Add('50 mm')
$paper.SelectedIndex = 0
$connect = Button 'Conectar e salvar' 676 202 186
$status = Label $(if ($script:cloudMode) { 'Conecte ao painel online para consultar pedidos.' } else { 'Servidor local ativo. Entre com a senha para consultar pedidos.' }) 24 255 830 30
$status.ForeColor = [System.Drawing.Color]::FromArgb(58, 100, 68)
$summary = Label 'Aguardando acesso ao painel.' 24 290 830 30
$summary.Font = [System.Drawing.Font]::new('Segoe UI', [single]11, [System.Drawing.FontStyle]::Bold)

Label 'PEDIDOS REGISTRADOS' 24 332 350 | Out-Null
Label 'COMANDA DO PEDIDO SELECIONADO' 365 332 480 | Out-Null
$orderList = [System.Windows.Forms.ListBox]::new()
$orderList.Location = [System.Drawing.Point]::new(24, 360)
$orderList.Size = [System.Drawing.Size]::new(320, 255)
$orderList.IntegralHeight = $false
$form.Controls.Add($orderList)
$receipt = [System.Windows.Forms.TextBox]::new()
$receipt.Location = [System.Drawing.Point]::new(365, 360)
$receipt.Size = [System.Drawing.Size]::new(497, 255)
$receipt.Multiline = $true
$receipt.ReadOnly = $true
$receipt.ScrollBars = 'Vertical'
$receipt.Font = [System.Drawing.Font]::new('Consolas', [single]9)
$form.Controls.Add($receipt)
$orderInfo = Label 'Selecione um pedido para ver pagamento, cozinha e próxima etapa.' 24 626 830 24
$advance = Button 'Avançar etapa do pedido' 24 653 235
$advance.Enabled = $false
Label 'Prévia textual. Veja a versão com logo em Impressão → Ver comanda, no painel.' 280 661 580 22 | Out-Null

function Show-Error($message) { $status.Text = $message; $status.ForeColor = [System.Drawing.Color]::Firebrick }
function Get-Orders {
  if (-not $script:authenticated) { return }
  try {
    $data = Invoke-RestMethod -Uri "$script:base/api/admin/dashboard" -WebSession $script:session -TimeoutSec $script:requestTimeout
    $jobs = @($data.jobs)
    $waiting = @($jobs | Where-Object { $_.status -in @('pending','awaiting_printer') }).Count
    $paymentPending = @($data.orders | Where-Object { $_.payment_status -in @('pending','demo_pending') }).Count
    $summary.Text = "$(@($data.orders).Count) pedidos  ·  $waiting comandas pendentes  ·  $paymentPending pagamentos pendentes"
    $fingerprint = (@($data.orders) | ForEach-Object { "$($_.id):$($_.status):$($_.payment_status):$($_.kitchen.status)" }) -join ','
    if ($fingerprint -ne $script:lastOrders) {
      $selectedId = if ($orderList.SelectedIndex -ge 0) { $script:orders[$orderList.SelectedIndex].id } else { $null }
      $script:orders = @($data.orders)
      $orderList.Items.Clear()
      foreach ($order in $script:orders) { [void]$orderList.Items.Add("$($order.code)  $($order.customer)  |  $($order.status)") }
      $script:lastOrders = $fingerprint
      if ($selectedId) { for ($i=0; $i -lt $script:orders.Count; $i++) { if ($script:orders[$i].id -eq $selectedId) { $orderList.SelectedIndex = $i; break } } }
      elseif ($script:orders.Count) { $orderList.SelectedIndex = 0 }
    }
  } catch { Show-Error "Falha ao consultar pedidos: $($_.Exception.Message)" }
}
function Find-Printers {
  $printers.Items.Clear()
  try {
    foreach ($printer in @(Get-Printer -ErrorAction Stop | Sort-Object Name)) { [void]$printers.Items.Add($printer.Name) }
    if ($printers.Items.Count) { $printers.SelectedIndex = 0; $status.Text = "$($printers.Items.Count) impressora(s) encontrada(s)." }
    else { $status.Text = 'Nenhuma impressora instalada. A fila ficará pendente.' }
  } catch { Show-Error "Não foi possível consultar as impressoras: $($_.Exception.Message)" }
}

function Process-CloudPrint {
  if (-not $script:cloudMode -or -not $script:authenticated -or -not $script:printerReady) { return }
  if ($printers.SelectedIndex -lt 0) { return }
  $printerName = [string]$printers.SelectedItem
  $width = ($paper.SelectedItem -split ' ')[0]
  $receiptPath = $null
  try {
    $claimPayload = @{ printerName=$printerName; width=$width } | ConvertTo-Json -Compress
    $claim = Invoke-RestMethod -Uri "$script:base/api/admin/prints/claim" -Method Post -Body $claimPayload -ContentType 'application/json' -WebSession $script:session -TimeoutSec $script:requestTimeout
    if (-not $claim.job) { return }
    $receiptPath = Join-Path $env:TEMP "yume-comanda-$($claim.job.id)-$([guid]::NewGuid().ToString('N')).json"
    $claim.receipt | ConvertTo-Json -Depth 20 -Compress | Set-Content -LiteralPath $receiptPath -Encoding UTF8
    $printScript = Join-Path $appRoot 'print-job.ps1'
    $printWidth = if ($claim.job.kind -eq 'teste') { [int]$claim.receipt.width } else { [int]$width }
    $printOutput = & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $printScript -Path $receiptPath -PrinterName $printerName -WidthMm $printWidth 2>&1 | Out-String
    $printCode = $LASTEXITCODE
    $complete = @{ success=($printCode -eq 0); printerUnavailable=($printCode -eq 3); error=([string]$printOutput).Trim() } | ConvertTo-Json -Compress
    Invoke-RestMethod -Uri "$script:base/api/admin/prints/$($claim.job.id)/complete" -Method Post -Body $complete -ContentType 'application/json' -WebSession $script:session -TimeoutSec $script:requestTimeout | Out-Null
    if ($printCode -eq 0) { $status.Text = if ($claim.job.kind -eq 'teste') { "Comanda de teste enviada para $printerName." } else { "Comanda do pedido #$($claim.job.order_id) enviada para $printerName." } }
    elseif ($printCode -eq 3) { $status.Text = 'Impressora indisponível. A comanda continua pendente.' }
    else { Show-Error 'Falha na impressão. Confira a comanda e reenvie pelo painel.' }
    Get-Orders
  } catch { Show-Error "Falha ao sincronizar a fila: $($_.Exception.Message)" }
  finally { if ($receiptPath -and (Test-Path -LiteralPath $receiptPath)) { Remove-Item -LiteralPath $receiptPath -Force } }
}

$openPanel.Add_Click({ Start-Process "$script:base/admin" })
$openMenu.Add_Click({ Start-Process "$script:base/cardapio" })
$findPrinters.Add_Click({ Find-Printers })
$login.Add_Click({
  try {
    if (-not $password.Text) { Show-Error 'Digite a senha do painel.'; return }
    $payload = @{ password = $password.Text } | ConvertTo-Json -Compress
    Invoke-RestMethod -Uri "$script:base/api/admin/login" -Method Post -Body $payload -ContentType 'application/json' -WebSession $script:session -TimeoutSec $script:requestTimeout | Out-Null
    $script:authenticated = $true
    $password.Clear()
    $status.Text = 'Conectado ao painel. Selecione a impressora e salve a configuração.'
    Get-Orders
  } catch { Show-Error 'Senha inválida ou servidor indisponível.' }
})
$connect.Add_Click({
  if (-not $script:authenticated) { Show-Error 'Entre com a senha antes de conectar a impressora.'; return }
  if ($printers.SelectedIndex -lt 0) { Show-Error 'Selecione uma impressora instalada no Windows.'; return }
  try {
    $width = ($paper.SelectedItem -split ' ')[0]
    $payload = @{ printMode='windows'; printerName=[string]$printers.SelectedItem; receiptWidth=$width } | ConvertTo-Json -Compress
    Invoke-RestMethod -Uri "$script:base/api/admin/settings" -Method Put -Body $payload -ContentType 'application/json' -WebSession $script:session -TimeoutSec $script:requestTimeout | Out-Null
    $script:printerReady = $true
    $status.Text = "Impressora $($printers.SelectedItem) conectada · papel $width mm. A fila será processada automaticamente."
    Get-Orders
  } catch { Show-Error "Não foi possível salvar a impressora: $($_.Exception.Message)" }
})
$orderList.Add_SelectedIndexChanged({
  if ($orderList.SelectedIndex -lt 0 -or -not $script:authenticated) { return }
  try {
    $order = $script:orders[$orderList.SelectedIndex]
    $id = $order.id
    $width = ($paper.SelectedItem -split ' ')[0]
    $receipt.Text = (Invoke-WebRequest -Uri "$script:base/api/admin/orders/$id/receipt?width=$width" -WebSession $script:session -TimeoutSec $script:requestTimeout -UseBasicParsing).Content
    $orderInfo.Text = "Pagamento: $($order.payment) · $($order.payment_status)   |   Cozinha: $($order.kitchen.status)"
    $next = switch ($order.status) {
      'received' { 'preparing' }
      'preparing' { 'ready' }
      'ready' { if ($order.fulfillment -eq 'delivery') { 'on_the_way' } else { 'delivered' } }
      'on_the_way' { 'delivered' }
      default { '' }
    }
    $advance.Tag = $next
    $advance.Enabled = [bool]$next
    $advance.Text = switch ($next) {
      'preparing' { 'Iniciar preparo' }
      'ready' { 'Marcar pronto' }
      'on_the_way' { 'Saiu para entrega' }
      'delivered' { 'Marcar entregue' }
      default { 'Pedido finalizado' }
    }
  } catch { $receipt.Text = "Não foi possível carregar a comanda: $($_.Exception.Message)" }
})
$advance.Add_Click({
  if (-not $script:authenticated -or $orderList.SelectedIndex -lt 0 -or -not $advance.Tag) { return }
  try {
    $id = $script:orders[$orderList.SelectedIndex].id
    $payload = @{ status = [string]$advance.Tag } | ConvertTo-Json -Compress
    Invoke-RestMethod -Uri "$script:base/api/admin/orders/$id/status" -Method Patch -Body $payload -ContentType 'application/json' -WebSession $script:session -TimeoutSec $script:requestTimeout | Out-Null
    $status.Text = "Pedido #$id atualizado. O cliente verá a nova etapa automaticamente."
    Get-Orders
  } catch { Show-Error "Não foi possível avançar o pedido: $($_.Exception.Message)" }
})
$timer = [System.Windows.Forms.Timer]::new()
$timer.Interval = 5000
$timer.Add_Tick({ Get-Orders; Process-CloudPrint })
$timer.Start()
Find-Printers
[void]$form.ShowDialog()
$timer.Stop()
if ($profile.Image) { $profile.Image.Dispose() }
$form.Dispose()
