import { rasterStrips, receiptCanvas } from './usb-receipt.js';

const el = id => document.getElementById(id);
const savedKey = 'yume-web-station-current';
const state = { cloud: false, connected: false, busy: false, current: null, recovered: false, toastTimer: null, usbDevice: null, usbEndpoint: null, period: 'closed', override: false, shiftTimer: null };

async function api(path, options = {}) {
  const response = await fetch(path, { headers: { 'Content-Type': 'application/json' }, cache: 'no-store', ...options });
  let data;
  try { data = await response.json(); } catch { data = { error: 'Resposta inesperada do servidor.' }; }
  if (!response.ok) throw new Error(data.error || 'Não foi possível comunicar com o painel.');
  return data;
}
function notify(message) {
  const box = el('station-toast'); box.textContent = message; box.classList.add('show');
  clearTimeout(state.toastTimer); state.toastTimer = setTimeout(() => box.classList.remove('show'), 5000);
}
const safeWidth = value => Number(value) === 58 ? 58 : 80;
const method = () => el('station-method').value;
const deviceName = device => [device?.manufacturerName, device?.productName].filter(Boolean).join(' · ') || 'Impressora USB';
function saveCurrent() { if (state.current) sessionStorage.setItem(savedKey, JSON.stringify(state.current)); else sessionStorage.removeItem(savedKey); }
function jobTitle(job, receipt) {
  if (job.kind === 'teste') return 'Comanda de teste';
  if (['conta_mesa', 'reimpressao_conta'].includes(job.kind)) {
    const number = job.table_number || receipt?.lines?.find(line => /^MESA \d+/.test(line.text))?.text.match(/\d+/)?.[0] || '—';
    return `Conta da mesa ${number}`;
  }
  return `Pedido #${String(job.order_id).padStart(4, '0')}${job.kind === 'reimpressao' ? ' · nova via' : ''}`;
}
function renderCurrent() {
  const current = state.current;
  el('station-current').classList.toggle('hidden', !current);
  if (!current) return;
  const automatic = method() === 'usb' && state.connected && !state.recovered;
  el('station-job-title').textContent = jobTitle(current.job, current.receipt);
  el('station-job-hint').textContent = automatic ? 'Enviando automaticamente à impressora USB selecionada.' : 'Confira o papel antes de confirmar ou reenviar esta comanda.';
  el('station-job-state').textContent = automatic ? 'Enviando por USB' : 'Aguardando conferência do papel';
  el('station-manual-actions').classList.toggle('hidden', automatic);
  el('station-print').textContent = method() === 'usb' ? 'Enviar por USB novamente' : 'Abrir impressão novamente';
  const receipt = current.receipt, box = el('station-receipt');
  box.className = `thermal-sheet thermal-${safeWidth(receipt.width)}`; box.replaceChildren();
  const logo = document.createElement('img'); logo.className = 'thermal-logo'; logo.src = '/assets/logo-horizontal.png'; logo.alt = 'Yume'; box.append(logo);
  const start = receipt.lines.findIndex(line => line.text === 'COMANDA DE PRODUÇÃO' || line.text === 'CONTA DE CONSUMO · NÃO FISCAL');
  for (const line of receipt.lines.slice(Math.max(start, 0))) {
    const row = document.createElement('div');
    row.className = `thermal-line ${/^(brand|subtitle|rule|order|tag|section|item|detail|note|summary|total|footer)$/.test(line.style) ? line.style : 'body'}`;
    row.textContent = line.text || '\u00a0'; box.append(row);
  }
}
function renderConnection() {
  const usb = method() === 'usb', elgin = /elgin|i7 plus/i.test(deviceName(state.usbDevice));
  if (elgin) el('station-width').value = '80';
  el('station-usb-setup').classList.toggle('hidden', !usb);
  el('station-dialog-help').classList.toggle('hidden', usb);
  el('station-compatibility').classList.toggle('hidden', !usb);
  el('station-connect').textContent = usb ? 'Ativar impressão automática →' : 'Acompanhar fila com diálogo →';
  el('station-connection').textContent = !state.connected ? '● Desconectada' : usb ? `● USB conectada · ${deviceName(state.usbDevice)}` : '● Conectada · diálogo de impressão';
  el('station-connection').classList.toggle('connected', state.connected);
  el('station-connect').classList.toggle('hidden', state.connected);
  el('station-disconnect').classList.toggle('hidden', !state.connected);
  el('station-method').disabled = state.connected || !!state.current;
  el('station-width').disabled = state.connected || !!state.current || (usb && elgin);
  el('station-select-usb').disabled = state.connected || state.busy;
}
function showApp() { el('station-login').classList.add('hidden'); el('station-app').classList.remove('hidden'); }
function showLogin() { state.connected = false; renderConnection(); el('station-app').classList.add('hidden'); el('station-login').classList.remove('hidden'); }
async function refresh() {
  const data = await api('/api/admin/dashboard'); state.cloud = !!data.cloudMode;
  state.period = data.period;
  state.override = data.settings?.periodOverride !== 'auto';
  clearTimeout(state.shiftTimer);
  const shiftDelay = Number(data.nextTransitionMs);
  if (Number.isFinite(shiftDelay) && shiftDelay > 0) state.shiftTimer = setTimeout(async () => {
    state.shiftTimer = null;
    const wasClosed = state.period === 'closed';
    if (!wasClosed && !state.override) {
      state.period = 'closed';
      el('station-queue-message').textContent = 'Fora do expediente. A estação retoma a verificação da fila na próxima abertura.';
      const untilOpen = Number(data.nextOpeningMs) - shiftDelay;
      if (Number.isFinite(untilOpen) && untilOpen > 0) state.shiftTimer = setTimeout(async () => {
        state.period = 'opening';
        try { await refresh(); if (state.connected && state.period !== 'closed') await claimNext(); } catch { /* O intervalo ativo tenta novamente. */ }
      }, untilOpen);
      return;
    }
    state.period = wasClosed ? 'opening' : 'closed';
    try { await refresh(); if (state.connected && state.period !== 'closed') await claimNext(); }
    catch { if (wasClosed) state.shiftTimer = setTimeout(() => refresh().catch(() => {}), 60000); }
  }, shiftDelay);
  el('station-local-note').classList.toggle('hidden', state.cloud);
  const jobs = data.jobs || [];
  el('station-waiting').textContent = jobs.filter(job => ['pending', 'awaiting_printer'].includes(job.status)).length;
  el('station-errors').textContent = jobs.filter(job => job.status === 'error').length;
  el('station-printed').textContent = jobs.filter(job => job.status === 'printed').length;
  if (state.current) {
    const latest = jobs.find(job => job.id === state.current.job.id);
    if (latest && latest.status !== 'printing') {
      state.current = null; state.recovered = false; saveCurrent(); renderCurrent(); state.connected = false; renderConnection();
      notify('A comanda mudou de estado. Revise a fila antes de continuar.');
    }
  }
  el('station-queue-message').textContent = state.current ? 'Uma comanda aguarda o término da impressão.' : state.period === 'closed' ? 'Fora do expediente. A estação retoma a verificação da fila na próxima abertura.' : state.connected ? `${el('station-waiting').textContent} comanda(s) aguardando. A estação verifica a fila automaticamente.` : 'Conecte esta estação para receber a próxima comanda.';
}
async function preparePrint() {
  const receipt = el('station-receipt'); await document.fonts.ready;
  const logo = receipt.querySelector('img');
  if (logo && !logo.complete) await Promise.race([new Promise(resolve => { logo.onload = resolve; logo.onerror = resolve; }), new Promise(resolve => setTimeout(resolve, 1200))]);
  const width = safeWidth(state.current.receipt.width);
  const height = Math.min(250, Math.max(65, Math.ceil(receipt.getBoundingClientRect().height * 25.4 / 96) + 4));
  let rule = el('station-page-size');
  if (!rule) { rule = document.createElement('style'); rule.id = 'station-page-size'; document.head.append(rule); }
  // A altura fixa deixa o navegador continuar em outra folha quando o driver
  // térmico não aceita uma página tão comprida quanto a conta inteira.
  rule.textContent = `@page { size: ${width}mm ${height}mm; margin: 0; }`;
  el('station-print-content')?.remove();
  const copy = receipt.cloneNode(true);
  copy.id = 'station-print-content';
  document.body.append(copy);
  window.addEventListener('afterprint', () => copy.remove(), { once: true });
  window.print();
}
async function openUsb(device) {
  if (!device.opened) await device.open();
  if (!device.configuration) await device.selectConfiguration(device.configurations[0]?.configurationValue || 1);
  let lastError;
  for (const iface of device.configuration.interfaces) for (const alternate of iface.alternates) {
    const endpoint = alternate.endpoints.find(item => item.direction === 'out' && item.type === 'bulk');
    if (!endpoint) continue;
    try {
      await device.claimInterface(iface.interfaceNumber);
      if (alternate.alternateSetting !== 0) await device.selectAlternateInterface(iface.interfaceNumber, alternate.alternateSetting);
      state.usbDevice = device; state.usbEndpoint = endpoint.endpointNumber;
      return;
    } catch (error) {
      lastError = error;
      try { await device.releaseInterface(iface.interfaceNumber); } catch { /* The interface was not claimed. */ }
    }
  }
  try { await device.close(); } catch { /* Device may already be unavailable. */ }
  throw new Error(lastError ? 'O Windows reservou a porta USB para o driver da impressora. Use o modo com diálogo ou o aplicativo Windows.' : 'A impressora USB não oferece uma saída de dados compatível neste navegador.');
}
async function selectUsb() {
  if (!navigator.usb || !window.isSecureContext) { notify('Seleção USB requer Chrome ou Edge em HTTPS ou localhost. Use o modo com diálogo neste navegador.'); return; }
  try {
    // requestDevice must run directly from this click to retain browser user activation.
    const device = await navigator.usb.requestDevice({ filters: [] });
    if (state.usbDevice && state.usbDevice !== device && state.usbDevice.opened) {
      try { await state.usbDevice.close(); } catch { /* The old device may be unplugged. */ }
    }
    state.usbDevice = null; state.usbEndpoint = null;
    el('station-device').textContent = `Conectando ${deviceName(device)}…`;
    await openUsb(device);
    el('station-device').textContent = `Selecionada: ${deviceName(device)} · USB ${device.vendorId.toString(16).padStart(4, '0')}:${device.productId.toString(16).padStart(4, '0')}`;
    renderConnection(); notify('Impressora USB selecionada. Ative a estação para imprimir os próximos pedidos.');
  } catch (error) {
    if (error.name === 'NotFoundError') return;
    el('station-device').textContent = 'Conexão USB indisponível. A fila de comandas permanece no painel.';
    notify(error.message);
  }
}
async function sendUsb(receipt) {
  const device = state.usbDevice, endpoint = state.usbEndpoint;
  if (!device?.opened || !endpoint) throw new Error('A impressora USB não está conectada.');
  const canvas = await receiptCanvas(receipt);
  const image = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height);
  const strips = rasterStrips(image.data, canvas.width, canvas.height);
  for (const packet of [new Uint8Array([27, 64]), ...strips, new Uint8Array([27, 100, 4, 29, 86, 1])]) {
    const result = await device.transferOut(endpoint, packet);
    if (result.status !== 'ok' || (result.bytesWritten !== undefined && result.bytesWritten !== packet.length)) throw new Error('A impressora interrompeu a transferência USB. Confira o papel antes de reenviar.');
  }
}
async function finishCurrent(success, printerUnavailable = false, errorText = '') {
  if (!state.current) return;
  await api(`/api/admin/prints/${state.current.job.id}/complete`, { method: 'POST', body: JSON.stringify(success ? { success: true } : { printerUnavailable, error: errorText || 'A comanda não saiu; confira a impressora.' }) });
  state.current = null; state.recovered = false; saveCurrent(); renderCurrent(); await refresh();
}
async function claimNext() {
  if (!state.connected || state.busy || state.current) return;
  state.busy = true;
  try {
    const result = await api('/api/admin/prints/claim', { method: 'POST', body: JSON.stringify({ printerName: method() === 'usb' ? `Estação web · ${deviceName(state.usbDevice)}` : 'Estação web · diálogo', width: el('station-width').value }) });
    if (!result.job) return;
    state.current = result; state.recovered = false; saveCurrent(); renderCurrent();
    if (method() === 'usb') {
      try { await sendUsb(result.receipt); }
      catch (error) {
        state.connected = false; state.recovered = true; renderConnection(); renderCurrent();
        await finishCurrent(false, false, `Falha USB: ${error.message}`);
        notify(`${error.message} Revise o trabalho no painel antes de reimprimir.`);
        return;
      }
      await finishCurrent(true);
      notify(`${jobTitle(result.job, result.receipt)} enviada à impressora USB.`);
      if (state.connected && state.period !== 'closed') setTimeout(claimNext, 200);
    } else { renderConnection(); await preparePrint(); }
  } catch (error) {
    state.connected = false; state.recovered = !!state.current; renderConnection(); renderCurrent(); notify(error.message);
  } finally { state.busy = false; }
}
async function connect() {
  if (state.current) { notify('Confira a comanda atual antes de conectar novamente.'); return; }
  if (method() === 'usb' && (!state.usbDevice?.opened || !state.usbEndpoint)) { notify('Selecione e conecte a impressora USB primeiro.'); return; }
  try {
    el('station-connect').disabled = true;
    if (!state.cloud) await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ printMode: 'browser', receiptWidth: el('station-width').value }) });
    state.connected = true; renderConnection(); await claimNext();
  } catch (error) { state.connected = false; renderConnection(); notify(error.message); }
  finally { el('station-connect').disabled = false; }
}
async function complete(success) {
  if (!state.current || state.busy) return;
  state.busy = true;
  try {
    await finishCurrent(success, !success, success ? '' : 'O papel não saiu; devolvido à fila pela estação web.');
    if (!success) state.connected = false;
    renderConnection(); notify(success ? 'Comanda confirmada. A próxima será aberta.' : 'Comanda devolvida à fila. Confira a impressora antes de reconectar.');
  } catch (error) { notify(error.message); }
  finally { state.busy = false; if (success && state.connected) setTimeout(claimNext, 200); }
}
async function createTest() {
  try {
    const width = el('station-width').value;
    const sample = await api(`/api/admin/receipt/sample?width=${width}`);
    await api('/api/admin/prints/test', { method: 'POST', body: JSON.stringify({ width, sampleAt: sample.sampleAt }) });
    await refresh(); notify('Teste entrou na fila. Ele será impresso após os trabalhos anteriores.');
    if (state.connected && !state.current) claimNext();
  } catch (error) { notify(error.message); }
}

el('station-login-form').onsubmit = async event => {
  event.preventDefault();
  try { await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ password: el('station-password').value }) }); el('station-password').value = ''; showApp(); await refresh(); }
  catch (error) { notify(error.message); }
};
el('station-method').onchange = renderConnection;
el('station-select-usb').onclick = selectUsb;
el('station-connect').onclick = connect;
el('station-disconnect').onclick = () => { if (state.busy) return; state.connected = false; renderConnection(); refresh().catch(error => notify(error.message)); };
el('station-refresh').onclick = () => refresh().catch(error => notify(error.message));
el('station-test').onclick = createTest;
el('station-print').onclick = async () => {
  if (!state.current || state.busy) return;
  if (method() === 'dialog') return preparePrint().catch(error => notify(error.message));
  if (!state.usbDevice?.opened) return notify('Selecione novamente a impressora USB antes de reenviar.');
  state.busy = true;
  try { await sendUsb(state.current.receipt); await finishCurrent(true); notify('Comanda reenviada por USB.'); }
  catch (error) { state.recovered = true; renderCurrent(); notify(`${error.message} Confira o papel antes de tentar novamente.`); }
  finally { state.busy = false; }
};
el('station-success').onclick = () => complete(true);
el('station-failed').onclick = () => complete(false);
window.addEventListener('beforeunload', event => { if (state.current) { event.preventDefault(); event.returnValue = ''; } });
if (navigator.usb) navigator.usb.addEventListener('disconnect', event => {
  if (event.device !== state.usbDevice) return;
  state.connected = false; state.usbEndpoint = null;
  el('station-device').textContent = 'Impressora USB desconectada. Verifique a conexão e selecione novamente.';
  renderConnection(); notify('Impressora USB desconectada. A fila aguarda sua reconexão.');
});
(async () => {
  try {
    await api('/api/admin/session'); showApp();
    try { state.current = JSON.parse(sessionStorage.getItem(savedKey) || 'null'); } catch { state.current = null; }
    state.recovered = !!state.current; renderConnection(); renderCurrent(); await refresh();
  } catch { showLogin(); }
})();
setInterval(() => {
  if (!el('station-app').classList.contains('hidden') && state.connected && state.period !== 'closed') claimNext();
}, 15000);
setInterval(() => {
  if (el('station-app').classList.contains('hidden') || state.period === 'closed') return;
  refresh().catch(error => { if (error.message.includes('administrativo')) showLogin(); });
}, 60000);
