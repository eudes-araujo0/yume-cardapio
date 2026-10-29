import {query} from './db.js';
import {randomUUID} from 'node:crypto';

const money=cents=>(Number(cents||0)/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const date=value=>new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Recife',dateStyle:'short',timeStyle:'short'}).format(new Date(value));
const orderCode=id=>`#${String(id).padStart(4,'0')}`;
const itemsOf=order=>typeof order.items==='string'?JSON.parse(order.items):order.items;
const stamp=()=>new Date().toISOString();

function itemLines(order){
  return itemsOf(order).flatMap(item=>[
    `${item.qty}x ${item.name} — ${money(item.lineTotal)}`,
    ...(item.extras||[]).map(extra=>`  + ${extra.name}`),
    ...(item.note?[`  Obs.: ${item.note}`]:[])
  ]);
}

function orderSummary(order){
  return [
    `Pedido ${orderCode(order.id)} · ${date(order.created_at)}`,
    `Cliente: ${order.customer}`,
    `Telefone: ${order.phone||'não informado'}`,
    `Atendimento: ${{delivery:'Entrega',pickup:'Retirada',table:`Mesa ${order.table_number||''}`}[order.fulfillment]||order.fulfillment}`,
    ...(order.address?[`Endereço: ${order.address}`]:[]),
    ...(order.reference?[`Referência: ${order.reference}`]:[]),
    '',
    'ITENS',
    ...itemLines(order),
    '',
    `Subtotal: ${money(order.subtotal)}`,
    ...(Number(order.discount)?[`Desconto: -${money(order.discount)}`]:[]),
    ...(Number(order.delivery_fee)?[`Entrega: ${money(order.delivery_fee)}`]:[]),
    `TOTAL: ${money(order.total)}`,
    ...(order.notes?[`Observações: ${order.notes}`]:[])
  ];
}

export function validInfinitePayReceiptUrl(value){
  try{
    const url=new URL(value);
    return url.protocol==='https:'&&(/(^|\.)infinitepay\.io$/i.test(url.hostname)||/(^|\.)infinitepay\.com\.br$/i.test(url.hostname))?url.href:'';
  }catch{return '';}
}

async function queue(key,kind,subject,text){
  await query(`INSERT INTO owner_notifications(event_key,kind,payload,created_at)
    VALUES($1,$2,$3,$4) ON CONFLICT(event_key) DO NOTHING`,[key,kind,JSON.stringify({subject,text}),stamp()]);
}

export async function queueOnlinePaymentEmail(order){
  if(order.payment_status!=='paid')return;
  await queue(`online-paid-${order.id}`,'online_paid',`Yume · pagamento confirmado ${orderCode(order.id)}`,[
    'PAGAMENTO ONLINE CONFIRMADO',
    '',...orderSummary(order),'',
    'Forma de pagamento: InfinitePay',
    `Transação: ${order.transaction_nsu||'consulte a InfinitePay'}`,
    '',
    'Este resumo de venda não substitui nota fiscal.'
  ].join('\n'));
}

export async function queueInfinitePayReceiptEmail(order,receiptUrl){
  const safeUrl=validInfinitePayReceiptUrl(receiptUrl);
  if(order.payment_status!=='paid'||!safeUrl)return;
  await queue(`online-receipt-${order.id}`,'online_receipt',`Yume · comprovante InfinitePay ${orderCode(order.id)}`,[
    `Comprovante do pagamento ${orderCode(order.id)}`,
    `Cliente: ${order.customer}`,
    `Valor: ${money(order.total)}`,
    `Transação: ${order.transaction_nsu||'consulte a InfinitePay'}`,
    '',
    `Abrir comprovante emitido pela InfinitePay: ${safeUrl}`,
    '',
    'Este e-mail não substitui nota fiscal.'
  ].join('\n'));
}

export async function queueTablePaymentEmail(session,orders){
  if(session.status!=='paid')return;
  const consumed=orders.filter(order=>order.status!=='cancelled');
  await queue(`table-paid-${session.id}`,'table_paid',`Yume · mesa ${session.table_number} paga`,[
    'CONTA DA MESA RECEBIDA',
    `Mesa: ${session.table_number}`,
    `Responsável: ${session.responsible||'não informado'}`,
    `Pagamento: ${session.payment_method}`,
    `Quitada em: ${date(session.paid_at)}`,
    '',
    ...consumed.flatMap(order=>[
      `Pedido ${orderCode(order.id)} · ${order.customer}`,
      ...itemLines(order),
      `Total do pedido: ${money(order.total)}`,
      ''
    ]),
    `TOTAL DA MESA: ${money(consumed.reduce((sum,order)=>sum+Number(order.total),0))}`,
    '',
    'Pagamento registrado pela equipe no painel. Este resumo não substitui nota fiscal ou comprovante da operadora.'
  ].join('\n'));
}

export async function queueTestOwnerEmail(){
  const key=`test-${randomUUID()}`;
  await queue(key,'test','Yume · teste dos avisos de vendas',[
    'Este é um teste de envio da Yume.',
    'O endereço do proprietário e o domínio de envio estão configurados.',
    'Nenhum pedido ou pagamento foi criado por este teste.'
  ].join('\n'));
  return key;
}

export async function sendOwnerEmail(eventKey){
  const apiKey=process.env.RESEND_API_KEY?.trim();
  if(!apiKey)return false;
  const claimedAt=stamp();
  const claimed=await query(`UPDATE owner_notifications
    SET status='sending',attempts=attempts+1,claimed_at=$2
    WHERE event_key=$1 AND (
      (status='pending' AND (next_attempt_at='' OR next_attempt_at<=$2)) OR
      (status='sending' AND claimed_at<$3)
    ) RETURNING event_key,payload,attempts`,[eventKey,claimedAt,new Date(Date.now()-5*60_000).toISOString()]);
  if(!claimed.length)return false;
  const notice=claimed[0],payload=JSON.parse(notice.payload);
  try{
    const response=await fetch('https://api.resend.com/emails',{
      method:'POST',
      headers:{
        Authorization:`Bearer ${apiKey}`,
        'Content-Type':'application/json',
        'Idempotency-Key':`yume-${eventKey}`
      },
      body:JSON.stringify({
        from:process.env.RESEND_FROM_EMAIL?.trim()||'Yume <pedidos@yumeculinariaoriental.com.br>',
        to:[process.env.YUME_OWNER_EMAIL?.trim()||'controledevendasyume@gmail.com'],
        subject:payload.subject,text:payload.text
      }),
      signal:AbortSignal.timeout(7000)
    });
    if(!response.ok)throw new Error(`Resend HTTP ${response.status}`);
    const sent=await response.json();
    if(!sent.id)throw new Error('Resend não confirmou o envio.');
    await query("UPDATE owner_notifications SET status='sent',sent_at=$2,provider_id=$3,error='' WHERE event_key=$1",[eventKey,stamp(),sent.id]);
    return true;
  }catch(error){
    const delay=Math.min(3600,60*2**Math.min(Number(notice.attempts)-1,6));
    await query("UPDATE owner_notifications SET status='pending',next_attempt_at=$2,error=$3 WHERE event_key=$1",[eventKey,new Date(Date.now()+delay*1000).toISOString(),String(error.message||error).slice(0,180)]);
    console.error('Yume owner email:',eventKey,error.message);
    return false;
  }
}

export async function retryOwnerEmails(limit=1){
  if(!process.env.RESEND_API_KEY)return;
  const due=await query(`SELECT event_key FROM owner_notifications
    WHERE (status='pending' AND (next_attempt_at='' OR next_attempt_at<=$1))
       OR (status='sending' AND claimed_at<$2)
    ORDER BY created_at LIMIT $3`,[stamp(),new Date(Date.now()-5*60_000).toISOString(),limit]);
  for(const notice of due)await sendOwnerEmail(notice.event_key);
}
