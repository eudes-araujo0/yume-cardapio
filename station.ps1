$ErrorActionPreference = 'Stop'
$appRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$script:cloudMode = -not [string]::IsNullOrWhiteSpace($env:YUME_CLOUD_URL)
if ($script:cloudMode -and $env:YUME_CLOUD_URL -notmatch '^https://') { throw 'A conexão online exige um endereço HTTPS.' }
if (-not $script:cloudMode) { & (Join-Path $appRoot 'start-yume.ps1') -NoBrowser | Out-Null }
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Security
[System.Windows.Forms.Application]::EnableVisualStyles()

$statePath = Join-Path $appRoot 'data\app-process.json'
$stationPort = if (Test-Path -LiteralPath $statePath) { try { [int](Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json).port } catch { 4173 } } else { 4173 }
$script:base = if ($script:cloudMode) { $env:YUME_CLOUD_URL.TrimEnd('/') } else { "http://127.0.0.1:$stationPort" }
$script:requestTimeout = if ($script:cloudMode) { 8 } else { 3 }
if (-not $script:cloudMode) {
  try { Invoke-RestMethod -Uri "$script:base/api/bootstrap" -TimeoutSec 2 | Out-Null }
  catch { $script:base = 'http://127.0.0.1:4173' }
}
$script:session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$script:authenticated = $false
$script:printerReady = $false
$script:autoMinimized = $false
$script:orders = @()
$script:lastOrders = ''
$script:servicePeriod = 'unknown'
$script:serviceOverride = $false
$script:nextServiceCheck = [datetime]::MinValue
$script:nextOpeningAt = [datetime]::MinValue
$settingsRoot = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'YumeEstacao'
if (-not (Test-Path -LiteralPath $settingsRoot)) { New-Item -ItemType Directory -Path $settingsRoot -Force | Out-Null }
$script:credentialPath = Join-Path $settingsRoot 'acesso-protegido.dat'
function Save-ProtectedAccess($secret) {
  $plain = [Text.Encoding]::UTF8.GetBytes($secret)
  try {
    $encrypted = [System.Security.Cryptography.ProtectedData]::Protect($plain, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
    [IO.File]::WriteAllText($script:credentialPath, [Convert]::ToBase64String($encrypted))
  } finally { [Array]::Clear($plain, 0, $plain.Length) }
}
function Read-ProtectedAccess {
  if (-not (Test-Path -LiteralPath $script:credentialPath)) { return $null }
  try {
    $encrypted = [Convert]::FromBase64String([IO.File]::ReadAllText($script:credentialPath))
    $plain = [System.Security.Cryptography.ProtectedData]::Unprotect($encrypted, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
    try { return [Text.Encoding]::UTF8.GetString($plain) }
    finally { [Array]::Clear($plain, 0, $plain.Length) }
  } catch { return $null }
}
$script:storedPassword = Read-ProtectedAccess
$script:nextAutoLogin = [datetime]::MinValue
$script:stationSettingsPath = Join-Path $settingsRoot 'station-settings.json'
$legacySettingsPath = Join-Path $appRoot 'station-settings.json'
if (-not (Test-Path -LiteralPath $script:stationSettingsPath) -and (Test-Path -LiteralPath $legacySettingsPath)) { Copy-Item -LiteralPath $legacySettingsPath -Destination $script:stationSettingsPath }
$script:savedStation = if (Test-Path -LiteralPath $script:stationSettingsPath) { try { Get-Content -LiteralPath $script:stationSettingsPath -Raw | ConvertFrom-Json } catch { $null } } else { $null }
$stationIdPath = Join-Path $settingsRoot 'station-id.txt'
$legacyStationIdPath = Join-Path $appRoot 'station-id.txt'
if (-not (Test-Path -LiteralPath $stationIdPath) -and (Test-Path -LiteralPath $legacyStationIdPath)) { Copy-Item -LiteralPath $legacyStationIdPath -Destination $stationIdPath }
$script:stationId = if (Test-Path -LiteralPath $stationIdPath) { (Get-Content -LiteralPath $stationIdPath -Raw).Trim() } else { [guid]::NewGuid().ToString() }
if ($script:stationId -notmatch '^[a-f0-9-]{32,36}$') { $script:stationId = [guid]::NewGuid().ToString() }
if (-not (Test-Path -LiteralPath $stationIdPath)) { Set-Content -LiteralPath $stationIdPath -Value $script:stationId -Encoding ASCII }
$script:lastPrinterList = ''
$iconPath = Join-Path $appRoot 'yume.ico'
if (-not (Test-Path -LiteralPath $iconPath)) { $iconPath = Join-Path $appRoot 'public\favicon.ico' }
$script:ownsAppIcon = Test-Path -LiteralPath $iconPath
$script:appIcon = if ($script:ownsAppIcon) { [System.Drawing.Icon]::new($iconPath) } else { [System.Drawing.SystemIcons]::Application }
$font = [System.Drawing.Font]::new('Segoe UI', [single]10)
$form = [System.Windows.Forms.Form]::new()
$form.Text = 'Yume Estação · Pedidos e Impressão'
$form.Icon = $script:appIcon
$form.Size = [System.Drawing.Size]::new(900, 790)
$form.MinimumSize = [System.Drawing.Size]::new(900, 790)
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
$rememberAccess = [System.Windows.Forms.CheckBox]::new()
$rememberAccess.Text = 'Conectar automaticamente neste Windows'
$rememberAccess.Location = [System.Drawing.Point]::new(330, 123)
$rememberAccess.Size = [System.Drawing.Size]::new(290, 26)
$rememberAccess.Checked = $true
$form.Controls.Add($rememberAccess)
$openPanel = Button 'Abrir painel' 630 22 112
$openMenu = Button 'Cardápio' 750 22 112

Label 'Impressora instalada no Windows' 24 179 310 | Out-Null
$printers = Combo 24 205 365
$findPrinters = Button 'Buscar impressoras' 399 202 145
Label 'Papel' 560 179 120 | Out-Null
$paper = Combo 560 205 100
[void]$paper.Items.Add('80 mm')
[void]$paper.Items.Add('58 mm')
$paper.SelectedIndex = 0
if ($script:savedStation -and $script:savedStation.width -in @(58,80)) {
  $paper.SelectedItem = "$($script:savedStation.width) mm"
}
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
$orderInfo = Label 'Selecione um pedido para ver pagamento, cozinha e próxima etapa.' 24 619 830 44
$advance = Button 'Avançar etapa do pedido' 24 671 235
$advance.Enabled = $false
$reprint = Button 'Reimprimir pedido' 270 671 170
$reprint.Enabled = $false
$testPrint = Button 'Testar impressão' 451 671 160
Label 'Prévia textual. Veja a versão com logo em Impressão → Ver comanda, no painel.' 24 718 750 22 | Out-Null

function Show-Error($message) { $status.Text = $message; $status.ForeColor = [System.Drawing.Color]::Firebrick }
function Get-Orders {
  if (-not $script:authenticated) { return }
  $script:lastOrdersCheck = [datetime]::UtcNow
  try {
    $data = Invoke-RestMethod -Uri "$script:base/api/admin/dashboard" -WebSession $script:session -TimeoutSec $script:requestTimeout
    $script:servicePeriod = [string]$data.period
    $script:serviceOverride = [string]$data.settings.periodOverride -ne 'auto'
    $script:nextOpeningAt = [datetime]::UtcNow.AddMilliseconds([math]::Max(1000, [double]$data.nextOpeningMs))
    $script:nextServiceCheck = [datetime]::UtcNow.AddMilliseconds([math]::Max(1000, [double]$data.nextTransitionMs))
    $jobs = @($data.jobs)
    $waiting = @($jobs | Where-Object { $_.status -in @('pending','awaiting_printer') }).Count
    $paymentPending = @($data.orders | Where-Object { $_.payment_status -in @('pending','demo_pending') }).Count
    $summary.Text = "$(@($data.orders).Count) pedidos  ·  $waiting comandas pendentes  ·  $paymentPending pagamentos pendentes"
    $fingerprint = (@($data.orders) | ForEach-Object { "$($_.id):$($_.status):$($_.payment_status):$($_.kitchen.status)" }) -join ','
    if ($fingerprint -ne $script:lastOrders) {
      $selectedId = if ($orderList.SelectedIndex -ge 0) { $script:orders[$orderList.SelectedIndex].id } else { $null }
      $script:orders = @($data.orders)
      $orderList.Items.Clear()
      foreach ($order in $script:orders) {
        $stage = switch ($order.status) {
          'awaiting_payment' { 'Aguardando pagamento' }
          'received' { 'Recebido' }
          'preparing' { 'Em preparo' }
          'ready' { 'Pronto para retirada' }
          'on_the_way' { 'Saiu para entrega' }
          'delivered' { if ($order.fulfillment -eq 'pickup') { 'Retirado' } else { 'Entregue' } }
          'cancelled' { 'Cancelado' }
          default { [string]$order.status }
        }
        [void]$orderList.Items.Add("$($order.code)  $($order.customer)  |  $stage")
      }
      $script:lastOrders = $fingerprint
      if ($selectedId) { for ($i=0; $i -lt $script:orders.Count; $i++) { if ($script:orders[$i].id -eq $selectedId) { $orderList.SelectedIndex = $i; break } } }
      elseif ($script:orders.Count) { $orderList.SelectedIndex = 0 }
    }
  } catch { Show-Error "Falha ao consultar pedidos: $($_.Exception.Message)" }
}
function Installed-Printers {
  @( [System.Drawing.Printing.PrinterSettings]::InstalledPrinters | ForEach-Object { [string]$_ } | Sort-Object -Unique )
}

function Find-Printers {
  $printers.Items.Clear()
  try {
    foreach ($printer in @(Installed-Printers)) { [void]$printers.Items.Add($printer) }
    if ($printers.Items.Count) {
      $printers.SelectedIndex = 0
      if ($script:savedStation -and $script:savedStation.printer) {
        for ($i=0; $i -lt $printers.Items.Count; $i++) { if ([string]$printers.Items[$i] -eq [string]$script:savedStation.printer) { $printers.SelectedIndex = $i; break } }
      }
      $status.Text = "$($printers.Items.Count) impressora(s) encontrada(s)."
    }
    else { $status.Text = 'Nenhuma impressora instalada. A fila ficará pendente.' }
  } catch { Show-Error "Não foi possível consultar as impressoras: $($_.Exception.Message)" }
}

function Sync-PrinterAgent {
  if (-not $script:cloudMode -or -not $script:authenticated) { return }
  $script:lastPrinterSync = [datetime]::UtcNow
  try {
    $names = @(Installed-Printers)
    $fingerprint = $names -join '|'
    if ($fingerprint -ne $script:lastPrinterList) {
      $printers.Items.Clear()
      foreach ($name in $names) { [void]$printers.Items.Add($name) }
      $script:lastPrinterList = $fingerprint
    }
    $payload = @{ stationId=$script:stationId; host=$env:COMPUTERNAME; printers=$names } | ConvertTo-Json -Compress
    $selection = Invoke-RestMethod -Uri "$script:base/api/admin/printers/heartbeat" -Method Post -Body $payload -ContentType 'application/json' -WebSession $script:session -TimeoutSec $script:requestTimeout
    $script:printerReady = [bool]$selection.available
    if ($script:printerReady) {
      $printers.SelectedItem = [string]$selection.printerName
      if ($selection.receiptWidth -in @('58','80')) { $paper.SelectedItem = "$($selection.receiptWidth) mm" }
      $status.Text = "Conectada: $($selection.printerName). A fila será impressa automaticamente."
      $status.ForeColor = [System.Drawing.Color]::FromArgb(58, 100, 68)
      $tray.Text = 'Yume Estação - impressora conectada'
      if (-not $script:autoMinimized) { $script:autoMinimized = $true; $form.WindowState = 'Minimized' }
    } elseif ($selection.printerName) {
      $status.Text = "A impressora $($selection.printerName) não está disponível neste Windows. Selecione outra no painel."
      $tray.Text = 'Yume Estação - impressora indisponível'
    } else {
      $status.Text = 'Impressoras enviadas ao painel. Escolha a impressora em Impressão.'
      $tray.Text = 'Yume Estação - selecione a impressora'
    }
  } catch {
    $script:printerReady = $false
    $httpStatus = try { [int]$_.Exception.Response.StatusCode } catch { 0 }
    if ($httpStatus -eq 401) {
      $script:authenticated = $false
      $form.Show()
      $form.WindowState = 'Normal'
      Show-Error 'A sessão expirou. Entre novamente para continuar a impressão.'
    } else { Show-Error "Falha ao sincronizar impressoras: $($_.Exception.Message)" }
    $tray.Text = 'Yume Estação - conexão interrompida'
  }
}

function Process-CloudPrint {
  if (-not $script:cloudMode -or -not $script:authenticated -or -not $script:printerReady) { return }
  if ($printers.SelectedIndex -lt 0) { return }
  $script:lastPrintCheck = [datetime]::UtcNow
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
    $quote = { param($value) "'" + ([string]$value).Replace("'", "''") + "'" }
    $printCommand = '& ' + (& $quote $printScript) + ' -Path ' + (& $quote $receiptPath) + ' -PrinterName ' + (& $quote $printerName) + ' -WidthMm ' + $printWidth
    $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($printCommand))
    $start = [System.Diagnostics.ProcessStartInfo]::new('powershell.exe', "-NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand $encoded")
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.WindowStyle = [System.Diagnostics.ProcessWindowStyle]::Hidden
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    $process = [System.Diagnostics.Process]::Start($start)
    $printOutput = $process.StandardOutput.ReadToEnd() + $process.StandardError.ReadToEnd()
    $process.WaitForExit()
    $printCode = $process.ExitCode
    $process.Dispose()
    $complete = @{ success=($printCode -eq 0); printerUnavailable=($printCode -eq 3); error=([string]$printOutput).Trim() } | ConvertTo-Json -Compress
    Invoke-RestMethod -Uri "$script:base/api/admin/prints/$($claim.job.id)/complete" -Method Post -Body $complete -ContentType 'application/json' -WebSession $script:session -TimeoutSec $script:requestTimeout | Out-Null
    if ($printCode -eq 0) { $status.Text = if ($claim.job.kind -eq 'teste') { "Comanda de teste enviada para $printerName." } else { "Comanda do pedido #$($claim.job.order_id) enviada para $printerName." } }
    elseif ($printCode -eq 3) { $status.Text = 'Impressora indisponível. A comanda continua pendente.' }
    else { Show-Error 'Falha na impressão. Confira a comanda e reenvie pelo painel.' }
    Get-Orders
  } catch { Show-Error "Falha ao sincronizar a fila: $($_.Exception.Message)" }
  finally { if ($receiptPath -and (Test-Path -LiteralPath $receiptPath)) { Remove-Item -LiteralPath $receiptPath -Force } }
}

function Connect-Printer {
  if (-not $script:authenticated) { Show-Error 'Entre com a senha antes de conectar a impressora.'; return }
  if ($printers.SelectedIndex -lt 0) { Show-Error 'Selecione uma impressora instalada no Windows.'; return }
  try {
    $width = ($paper.SelectedItem -split ' ')[0]
    $printerName = [string]$printers.SelectedItem
    $payload = @{ printMode='windows'; printerName=$printerName; receiptWidth=$width } | ConvertTo-Json -Compress
    Invoke-RestMethod -Uri "$script:base/api/admin/settings" -Method Put -Body $payload -ContentType 'application/json' -WebSession $script:session -TimeoutSec $script:requestTimeout | Out-Null
    @{ printer=$printerName; width=[int]$width } | ConvertTo-Json -Compress | Set-Content -LiteralPath $script:stationSettingsPath -Encoding UTF8
    $script:savedStation = @{ printer=$printerName; width=[int]$width }
    $script:printerReady = $true
    $status.Text = "Conectada: $printerName · papel $width mm. Comandas novas serão impressas automaticamente."
    Get-Orders
    Process-CloudPrint
  } catch { Show-Error "Não foi possível conectar a impressora: $($_.Exception.Message)" }
}

$openPanel.Add_Click({ Start-Process "$script:base/admin" })
$openMenu.Add_Click({ Start-Process "$script:base/cardapio" })
$findPrinters.Add_Click({ Find-Printers })
function Complete-Login($secret, [bool]$remember) {
  $payload = @{ password = $secret } | ConvertTo-Json -Compress
  Invoke-RestMethod -Uri "$script:base/api/admin/login" -Method Post -Body $payload -ContentType 'application/json' -WebSession $script:session -TimeoutSec $script:requestTimeout | Out-Null
  $script:authenticated = $true
  $saveError = $false
  if ($remember) {
    try { Save-ProtectedAccess $secret; $script:storedPassword = $secret }
    catch { $script:storedPassword = $null; $saveError = $true }
  } else {
    $script:storedPassword = $null
    if (Test-Path -LiteralPath $script:credentialPath) { Remove-Item -LiteralPath $script:credentialPath -Force }
  }
  $password.Clear()
  $status.Text = if ($saveError) { 'Conectado, mas não foi possível proteger o acesso automático neste Windows.' } else { 'Conectado ao painel.' }
  Get-Orders
  if ($script:cloudMode) { Sync-PrinterAgent }
  elseif ($script:savedStation -and [string]$printers.SelectedItem -eq [string]$script:savedStation.printer) { Connect-Printer }
  else { $status.Text = 'Selecione a impressora uma vez. Nas próximas aberturas, a conexão será automática.' }
}
function Try-AutoLogin {
  if ($script:authenticated -or -not $script:storedPassword -or [datetime]::UtcNow -lt $script:nextAutoLogin) { return }
  $script:nextAutoLogin = [datetime]::UtcNow.AddSeconds(30)
  try { Complete-Login $script:storedPassword $true }
  catch {
    $httpStatus = try { [int]$_.Exception.Response.StatusCode } catch { 0 }
    if ($httpStatus -eq 401) {
      $script:storedPassword = $null
      if (Test-Path -LiteralPath $script:credentialPath) { Remove-Item -LiteralPath $script:credentialPath -Force }
      $form.Show(); $form.WindowState = 'Normal'
      Show-Error 'A senha salva mudou. Entre novamente para manter a impressão ativa.'
    } else { Show-Error 'Sem conexão com o site. A estação tentará novamente automaticamente.' }
  }
}
$login.Add_Click({
  if (-not $password.Text) { Show-Error 'Digite a senha do painel.'; return }
  try { Complete-Login $password.Text $rememberAccess.Checked }
  catch { Show-Error 'Senha inválida ou servidor indisponível.' }
})
$connect.Add_Click({ Connect-Printer })
$orderList.Add_SelectedIndexChanged({
  if ($orderList.SelectedIndex -lt 0 -or -not $script:authenticated) { return }
  try {
    $order = $script:orders[$orderList.SelectedIndex]
    $id = $order.id
    $width = ($paper.SelectedItem -split ' ')[0]
    $receipt.Text = (Invoke-WebRequest -Uri "$script:base/api/admin/orders/$id/receipt?width=$width" -WebSession $script:session -TimeoutSec $script:requestTimeout -UseBasicParsing).Content
    $orderInfo.Text = "Pagamento: $($order.payment) · $($order.payment_status)   |   Cozinha: $($order.kitchen.status)"
    if ($order.payment -eq 'Dinheiro na entrega') {
      if ($order.cash_change_for -gt 0) { $orderInfo.Text += "   |   Troco para R$ $([math]::Round($order.cash_change_for / 100,2))" }
      else { $orderInfo.Text += '   |   Sem troco' }
    }
    $next = switch ($order.status) {
      'received' { 'preparing' }
      'preparing' { if ($order.fulfillment -eq 'delivery') { 'on_the_way' } else { 'ready' } }
      'ready' { 'delivered' }
      default { '' }
    }
    $advance.Tag = $next
    $advance.Enabled = [bool]$next
    $advance.Text = switch ($next) {
      'preparing' { 'Iniciar preparo' }
      'ready' { 'Pronto para retirada' }
      'on_the_way' { 'Saiu para entrega' }
      'delivered' { 'Marcar retirado' }
      default { 'Pedido finalizado' }
    }
    $reprint.Enabled = $order.status -ne 'awaiting_payment'
    $script:selectedInfo = $orderInfo.Text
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
$reprint.Add_Click({
  if (-not $script:authenticated -or $orderList.SelectedIndex -lt 0) { return }
  try {
    $id = $script:orders[$orderList.SelectedIndex].id
    Invoke-RestMethod -Uri "$script:base/api/admin/orders/$id/reprint" -Method Post -Body '{}' -ContentType 'application/json' -WebSession $script:session -TimeoutSec $script:requestTimeout | Out-Null
    $status.Text = "Reimpressão do pedido #$id adicionada à fila."
    Process-CloudPrint
    Get-Orders
  } catch { Show-Error "Não foi possível reimprimir: $($_.Exception.Message)" }
})
$testPrint.Add_Click({
  if (-not $script:authenticated) { Show-Error 'Entre com a senha para testar a impressão.'; return }
  try {
    $width = ($paper.SelectedItem -split ' ')[0]
    $sample = Invoke-RestMethod -Uri "$script:base/api/admin/receipt/sample?width=$width" -WebSession $script:session -TimeoutSec $script:requestTimeout
    $payload = @{ width=[string]$width; sampleAt=$sample.sampleAt } | ConvertTo-Json -Compress
    Invoke-RestMethod -Uri "$script:base/api/admin/prints/test" -Method Post -Body $payload -ContentType 'application/json' -WebSession $script:session -TimeoutSec $script:requestTimeout | Out-Null
    $status.Text = 'Comanda de exemplo adicionada à fila de impressão.'
    Process-CloudPrint
    Get-Orders
  } catch { Show-Error "Não foi possível testar a impressão: $($_.Exception.Message)" }
})
$timer = [System.Windows.Forms.Timer]::new()
$timer.Interval = 5000
$script:lastPrinterSync = [datetime]::MinValue
$script:lastOrdersCheck = [datetime]::MinValue
$script:lastPrintCheck = [datetime]::MinValue
$timer.Add_Tick({
  $stamp = [datetime]::UtcNow
  if ($script:servicePeriod -eq 'closed') {
    if ($stamp -lt $script:nextServiceCheck) { return }
    $script:servicePeriod = 'opening'
    Get-Orders
    if ($script:servicePeriod -eq 'closed') { return }
  } elseif ($script:servicePeriod -notin @('unknown','opening') -and -not $script:serviceOverride -and $stamp -ge $script:nextServiceCheck) {
    $script:servicePeriod = 'closed'
    $script:nextServiceCheck = $script:nextOpeningAt
    $tray.Text = 'Yume Estação - fora do expediente'
    return
  }
  Try-AutoLogin
  if ($script:servicePeriod -eq 'closed') { return }
  if (($stamp - $script:lastPrinterSync).TotalSeconds -ge 30) { Sync-PrinterAgent }
  if (($stamp - $script:lastOrdersCheck).TotalSeconds -ge 60) { Get-Orders }
  if (($stamp - $script:lastPrintCheck).TotalSeconds -ge 15) { Process-CloudPrint }
})
$timer.Start()
$countdownTimer = [System.Windows.Forms.Timer]::new()
$countdownTimer.Interval = 1000
$countdownTimer.Add_Tick({
  if ($orderList.SelectedIndex -lt 0 -or -not $script:orders.Count) { return }
  $selected = $script:orders[$orderList.SelectedIndex]
  if ($selected.status -ne 'on_the_way' -or -not $selected.dispatched_at) { return }
  try {
    $deadline = [datetime]::Parse($selected.dispatched_at).ToUniversalTime().AddMinutes(3)
    $remaining = [math]::Max(0,[math]::Ceiling(($deadline-[datetime]::UtcNow).TotalSeconds))
    $clock = '{0:00}:{1:00}' -f [math]::Floor($remaining / 60),($remaining % 60)
    $orderInfo.Text = "$script:selectedInfo`nConclusão automática da entrega em $clock"
  } catch { }
})
$countdownTimer.Start()
Find-Printers
$tray = [System.Windows.Forms.NotifyIcon]::new()
$tray.Icon = $script:appIcon
$tray.Text = 'Yume Estação - aguardando acesso'
$tray.Visible = $true
$trayMenu = [System.Windows.Forms.ContextMenuStrip]::new()
$openTray = $trayMenu.Items.Add('Abrir Yume Estação')
$openTray.Add_Click({ $form.Show(); $form.WindowState = 'Normal'; $form.Activate() })
$exitTray = $trayMenu.Items.Add('Encerrar estação')
$tray.ContextMenuStrip = $trayMenu
$tray.Add_DoubleClick({ $form.Show(); $form.WindowState = 'Normal'; $form.Activate() })
$form.Add_Resize({ if ($form.WindowState -eq 'Minimized') { $form.Hide(); $tray.BalloonTipTitle = 'Yume Estação'; $tray.BalloonTipText = 'A impressão continua ativa na bandeja do Windows.'; $tray.ShowBalloonTip(2500) } })
$script:exitRequested = $false
$exitTray.Add_Click({ $script:exitRequested = $true; $form.Close() })
$form.Add_FormClosing({
  if (-not $script:exitRequested -and $_.CloseReason -ne [System.Windows.Forms.CloseReason]::WindowsShutDown) {
    $_.Cancel = $true
    $form.Hide()
    $tray.BalloonTipTitle = 'Yume Estação continua ativa'
    $tray.BalloonTipText = 'Os pedidos continuam sendo enviados à impressora. Para encerrar, use o ícone perto do relógio.'
    $tray.ShowBalloonTip(4000)
  }
})
$form.Add_Shown({
  if ($env:YUME_AUTOSTART -eq '1' -and $script:storedPassword) { $form.Hide() }
  Try-AutoLogin
})
[System.Windows.Forms.Application]::Run($form)
$timer.Stop()
$countdownTimer.Stop()
$tray.Visible = $false
$tray.Dispose()
if ($profile.Image) { $profile.Image.Dispose() }
$form.Dispose()
if ($script:ownsAppIcon) { $script:appIcon.Dispose() }
exit 10
