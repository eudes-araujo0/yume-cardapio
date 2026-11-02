// InfinitePay Checkout Integrado. Credentials belong only in server environment variables.
const endpoint = 'https://api.checkout.infinitepay.io';
const apiKey = process.env.INFINITEPAY_API_KEY?.trim() || '';
const defaultHandle = process.env.INFINITEPAY_HANDLE?.trim().replace(/^\$/,'') || '';
const publicBase = process.env.PUBLIC_BASE_URL?.trim().replace(/\/$/,'') || '';

export const infinitePayReady = handle => Boolean(apiKey && String(handle || defaultHandle).trim() && /^https:\/\//.test(publicBase));
export const infinitePayConfigured = infinitePayReady(defaultHandle);
export const infinitePayVerificationConfigured = Boolean(apiKey);
export const ONLINE_PAYMENT_EXPIRY_MS = 10 * 60_000;

async function request(route, payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(endpoint + route, {
      method: 'POST',
      headers: { 'Content-Type':'application/json', ...(apiKey ? {'X-Api-Key':apiKey} : {}) },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = [data?.message, data?.error?.message, typeof data?.error === 'string' ? data.error : ''].find(value => typeof value === 'string' && value.trim());
      throw new Error(`InfinitePay retornou HTTP ${response.status}${message ? `: ${message.replace(/\s+/g, ' ').slice(0, 120)}` : ''}.`);
    }
    return data;
  } finally { clearTimeout(timer); }
}

export async function createInfinitePayLink(order, configuredHandle = defaultHandle) {
  const handle = String(configuredHandle || defaultHandle).trim().replace(/^\$/,'');
  if (!infinitePayReady(handle)) throw new Error('InfinitePay ainda não configurada.');
  const deadline = Date.parse(order.created_at) + ONLINE_PAYMENT_EXPIRY_MS;
  if (!Number.isFinite(deadline) || deadline <= Date.now()) throw new Error('O prazo de 10 minutos deste pedido terminou. Faça um novo pedido.');
  const payload = {
    ...(apiKey ? {} : {handle}),
    order_nsu: order.payment_nsu,
    items: [{quantity:1,price:order.total,description:`Pedido Yume ${order.code}`}],
    customer: {name:order.customer,phone_number:`+55${order.phone}`}
  };
  if (apiKey) payload.options = {single_payment:true,valid_until:new Date(deadline).toISOString()};
  if (/^https:\/\//.test(publicBase)) {
    payload.redirect_url = `${publicBase}/pagamento/retorno?pedido=${order.id}&chave=${encodeURIComponent(order.token)}`;
    if (apiKey && handle) payload.webhook = {url:`${publicBase}/api/payments/infinitepay/webhook`,events:['paid']};
  }
  const result = await request('/links',payload);
  const url = result.url || result.checkout_url || result.link || result.payment_url;
  if (!url || !/^https:\/\/(?:([a-z0-9-]+\.)*infinitepay\.io|checkout\.infinitepay\.com\.br)\//i.test(url)) throw new Error('A InfinitePay não retornou um link de checkout válido.');
  return {url,raw:result};
}

export async function verifyInfinitePay(order,transactionNsu,slug,configuredHandle = defaultHandle) {
  const handle = String(configuredHandle || defaultHandle).trim().replace(/^\$/,'');
  if (!infinitePayVerificationConfigured || !handle) throw new Error('Verificação InfinitePay requer InfiniteTag e API Key no servidor.');
  if (!transactionNsu || !slug) throw new Error('Dados insuficientes para conferir o pagamento.');
  const data = await request('/payment_check',{handle,order_nsu:order.payment_nsu,transaction_nsu:transactionNsu,slug});
  return {paid:data.paid===true && Number(data.amount)===Number(order.total),data};
}
