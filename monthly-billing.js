// Cobranças do serviço do site. Nunca utiliza a API Key dos pedidos da Yume.
const endpoint='https://api.checkout.infinitepay.io';
export const BILLING_HANDLE='eudes-junior12';
export const MONTHLY_AMOUNT=13000;
export const overdueInvoiceSql="SELECT month FROM monthly_invoices WHERE status='pending' AND due_on < ";
export const billingMonths=Array.from({length:12},(_,index)=>{
  const date=new Date(Date.UTC(2026,10+index,1));
  const month=date.toISOString().slice(0,7);
  return {month,due_on:`${month}-01`,amount:MONTHLY_AMOUNT,payment_nsu:`yume-mensalidade-${month}`,status:index===0?'paid_external':'pending'};
});
export const billingReady=()=>Boolean(process.env.YUME_BILLING_INFINITEPAY_API_KEY?.trim()&&/^https:\/\//.test(process.env.PUBLIC_BASE_URL||''));
async function request(route,payload){
  const key=process.env.YUME_BILLING_INFINITEPAY_API_KEY?.trim();
  if(!key)throw new Error('A chave de cobrança das mensalidades ainda não foi configurada.');
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
  try{
    const response=await fetch(endpoint+route,{method:'POST',headers:{'Content-Type':'application/json','X-Api-Key':key},body:JSON.stringify(payload),signal:controller.signal});
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(`InfinitePay retornou HTTP ${response.status}.`);
    return data;
  }finally{clearTimeout(timer);}
}
export async function createBillingLink(invoice){
  if(!billingReady())throw new Error('Configure YUME_BILLING_INFINITEPAY_API_KEY e PUBLIC_BASE_URL para cobrar mensalidades.');
  if(invoice.status!=='pending')throw new Error('Esta mensalidade não está pendente.');
  const base=process.env.PUBLIC_BASE_URL.trim().replace(/\/$/,'');
  const result=await request('/links',{
    handle:BILLING_HANDLE,order_nsu:invoice.payment_nsu,
    items:[{quantity:1,price:Number(invoice.amount),description:`Mensalidade Yume ${invoice.month}`}],
    options:{single_payment:true},
    redirect_url:`${base}/admin?mensalidade=${encodeURIComponent(invoice.month)}`,
    webhook:{url:`${base}/api/billing/infinitepay/webhook`,events:['paid']}
  });
  const url=result.url||result.checkout_url||result.link||result.payment_url;
  if(!url||!/^https:\/\/(?:([a-z0-9-]+\.)*infinitepay\.io|checkout\.infinitepay\.com\.br)\//i.test(url))throw new Error('A InfinitePay não retornou um link válido.');
  return url;
}
export async function verifyBillingPayment(invoice,transactionNsu,slug){
  if(!transactionNsu||!slug)throw new Error('A operadora ainda não enviou os dados de confirmação.');
  const result=await request('/payment_check',{handle:BILLING_HANDLE,order_nsu:invoice.payment_nsu,transaction_nsu:transactionNsu,slug});
  return result.paid===true&&Number(result.amount)===Number(invoice.amount);
}
