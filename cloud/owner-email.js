import {query} from './db.js';
import {randomUUID} from 'node:crypto';

const money=cents=>(Number(cents||0)/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const date=value=>new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Recife',dateStyle:'short',timeStyle:'short'}).format(new Date(value));
const orderCode=id=>`#${String(id).padStart(4,'0')}`;
const itemsOf=order=>typeof order.items==='string'?JSON.parse(order.items):order.items;
const stamp=()=>new Date().toISOString();
const htmlEscape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

function orderHtml(order){
  const rows=itemsOf(order).map(item=>`<tr><td style="padding:11px 0;border-bottom:1px solid #eee9df;vertical-align:top;color:#26362b;font-size:13px;line-height:1.5"><strong>${htmlEscape(item.qty)}× ${htmlEscape(item.name)}</strong>${(item.components||[]).map(part=>`<br><span style="color:#778075;font-size:11px">Inclui ${htmlEscape(Number(item.qty)*Number(part.qty))}× ${htmlEscape(part.name)}</span>`).join('')}${(item.extras||[]).map(extra=>`<br><span style="color:#778075;font-size:11px">+ ${htmlEscape(extra.name)}</span>`).join('')}${item.note?`<br><span style="color:#a45b3e;font-size:11px">Obs.: ${htmlEscape(item.note)}</span>`:''}</td><td align="right" style="padding:11px 0 11px 12px;border-bottom:1px solid #eee9df;white-space:nowrap;vertical-align:top;color:#26362b;font-size:13px;font-weight:700">${htmlEscape(money(item.lineTotal))}</td></tr>`).join('');
  return `<tr><td style="padding:0 28px 20px"><table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border:1px solid #e9e4d9;border-collapse:separate;background:#fff"><tr><td colspan="2" style="padding:15px 18px;background:#f4f2eb;color:#24382c;font-size:13px;font-weight:700">Pedido ${htmlEscape(orderCode(order.id))}<span style="color:#798178;font-weight:400"> · ${htmlEscape(order.customer)}</span></td></tr><tr><td colspan="2" style="padding:0 18px"><table role="presentation" cellpadding="0" cellspacing="0" width="100%">${rows}</table></td></tr><tr><td style="padding:14px 18px;color:#71796f;font-size:12px">Total do pedido</td><td align="right" style="padding:14px 18px;color:#24382c;font-size:14px;font-weight:700;white-space:nowrap">${htmlEscape(money(order.total))}</td></tr></table></td></tr>`;
}

function emailHtml({label,title,description,facts=[],orders=[],totalLabel,total,footer,link}){
  const factRows=facts.map(([name,value])=>`<tr><td style="padding:7px 0;color:#7b8278;font-size:12px;vertical-align:top">${htmlEscape(name)}</td><td align="right" style="padding:7px 0 7px 14px;color:#26362b;font-size:12px;font-weight:700;vertical-align:top;word-break:break-word">${htmlEscape(value)}</td></tr>`).join('');
  const action=link?`<tr><td style="padding:4px 28px 26px"><a href="${htmlEscape(link)}" style="display:inline-block;padding:13px 18px;background:#ad5b3b;color:#fff;text-decoration:none;font-size:12px;font-weight:700">Abrir comprovante da InfinitePay →</a></td></tr>`:'';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:0;background:#f3f1eb;font-family:Arial,Helvetica,sans-serif"><table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:#f3f1eb"><tr><td align="center" style="padding:28px 12px"><table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:620px;background:#fffdf9;border:1px solid #e6e2d8"><tr><td style="padding:25px 28px 20px;background:#1e2d24;color:#fff"><div style="font-family:Georgia,serif;font-size:27px;letter-spacing:3px;line-height:1">YUME</div><div style="margin-top:7px;font-size:9px;font-weight:700;letter-spacing:2px;color:#c8d4c4">CULINÁRIA ORIENTAL E REGIONAL</div></td></tr><tr><td style="height:4px;background:#b56443;font-size:1px;line-height:1px">&nbsp;</td></tr><tr><td style="padding:27px 28px 18px"><div style="color:#ad5b3b;font-size:10px;font-weight:700;letter-spacing:2px">${htmlEscape(label)}</div><h1 style="margin:11px 0 9px;color:#203428;font-family:Georgia,serif;font-size:27px;font-weight:400;line-height:1.2">${htmlEscape(title)}</h1><p style="margin:0;color:#697468;font-size:13px;line-height:1.6">${htmlEscape(description)}</p></td></tr><tr><td style="padding:0 28px 24px"><table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-top:1px solid #ece8df;border-bottom:1px solid #ece8df">${factRows}</table></td></tr>${orders.map(orderHtml).join('')}${totalLabel?`<tr><td style="padding:2px 28px 25px"><table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:#203a2b"><tr><td style="padding:17px 18px;color:#e2e8df;font-size:12px;font-weight:700">${htmlEscape(totalLabel)}</td><td align="right" style="padding:17px 18px;color:#fff;font-size:21px;font-weight:700;white-space:nowrap">${htmlEscape(money(total))}</td></tr></table></td></tr>`:''}${action}<tr><td style="padding:18px 28px 24px;border-top:1px solid #ece8df;color:#8a8f85;font-size:11px;line-height:1.6">${htmlEscape(footer)}<br><span style="color:#aa5e40">Yume · Palmares, PE</span></td></tr></table></td></tr></table></body></html>`;
}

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
    ...(order.neighborhood?[`Bairro: ${order.neighborhood}`]:[]),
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

async function queue(key,kind,subject,text,html=''){
  await query(`INSERT INTO owner_notifications(event_key,kind,payload,created_at)
    VALUES($1,$2,$3,$4) ON CONFLICT(event_key) DO NOTHING`,[key,kind,JSON.stringify({subject,text,html}),stamp()]);
}

export async function queueOnlinePaymentEmail(order){
  if(order.payment_status!=='paid')return;
  await queue(`online-paid-${order.id}`,'online_paid',`Yume · venda confirmada ${orderCode(order.id)} · ${money(order.total)}`,[
    'PAGAMENTO ONLINE CONFIRMADO',
    '',...orderSummary(order),'',
    'Forma de pagamento: InfinitePay',
    `Transação: ${order.transaction_nsu||'consulte a InfinitePay'}`,
    '',
    'Este resumo de venda não substitui nota fiscal.'
  ].join('\n'),emailHtml({
    label:'PEDIDO ONLINE · PAGAMENTO CONFIRMADO',
    title:`Venda ${orderCode(order.id)} confirmada`,
    description:'Pagamento aprovado pela InfinitePay. Confira os produtos e o valor registrado.',
    facts:[['Cliente',order.customer],['Atendimento',order.fulfillment==='delivery'?'Entrega':'Retirada'],['Recebido em',date(order.created_at)],['Transação',order.transaction_nsu||'Consulte a InfinitePay'],...(order.neighborhood?[['Bairro',order.neighborhood]]:[]),...(order.address?[['Endereço',order.address]]:[])],
    orders:[order],totalLabel:'TOTAL RECEBIDO',total:order.total,
    footer:'Resumo da venda para controle interno. Não substitui nota fiscal nem o comprovante da operadora.'
  }));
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
  ].join('\n'),emailHtml({
    label:'COMPROVANTE DA OPERADORA',title:`Comprovante ${orderCode(order.id)}`,
    description:'Acesse o comprovante emitido pela InfinitePay para esta transação.',
    facts:[['Cliente',order.customer],['Transação',order.transaction_nsu||'Consulte a InfinitePay']],
    totalLabel:'VALOR PAGO',total:order.total,link:safeUrl,
    footer:'O comprovante é emitido pela InfinitePay. Este e-mail não substitui nota fiscal.'
  }));
}

export async function queueTablePaymentEmail(session,orders){
  if(session.status!=='paid')return;
  const consumed=orders.filter(order=>order.status!=='cancelled');
  const total=consumed.reduce((sum,order)=>sum+Number(order.total),0);
  await queue(`table-paid-${session.id}`,'table_paid',`Yume · mesa ${String(session.table_number).padStart(2,'0')} recebida · ${money(total)}`,[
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
    `TOTAL DA MESA: ${money(total)}`,
    '',
    'Pagamento registrado pela equipe no painel. Este resumo não substitui nota fiscal ou comprovante da operadora.'
  ].join('\n'),emailHtml({
    label:'PEDIDO PRESENCIAL · PAGAMENTO RECEBIDO',title:`Mesa ${String(session.table_number).padStart(2,'0')} encerrada`,
    description:'Conta consolidada do atendimento presencial, com os itens consumidos em cada pedido.',
    facts:[['Responsável',session.responsible||'Não informado'],['Forma de pagamento',session.payment_method],['Quitada em',date(session.paid_at)],['Pedidos',String(consumed.length)]],
    orders:consumed,totalLabel:'TOTAL RECEBIDO DA MESA',total,
    footer:'Pagamento registrado pela equipe no painel. Este resumo não substitui nota fiscal ou comprovante da operadora.'
  }));
}

export async function queueTestOwnerEmail(){
  const key=`test-${randomUUID()}`;
  await queue(key,'test','Yume · teste dos avisos de vendas',[
    'Este é um teste de envio da Yume.',
    'O endereço do proprietário e o domínio de envio estão configurados.',
    'Nenhum pedido ou pagamento foi criado por este teste.'
  ].join('\n'),emailHtml({
    label:'TESTE DE ENVIO',title:'Avisos de vendas ativos',
    description:'Este é um teste do envio de e-mails da Yume. Nenhum pedido ou pagamento foi criado.',
    facts:[['Destino',process.env.YUME_OWNER_EMAIL?.trim()||'controledevendasyume@gmail.com']],
    footer:'Mensagem de teste do painel administrativo.'
  }));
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
        subject:payload.subject,text:payload.text,...(payload.html?{html:payload.html}:{})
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
