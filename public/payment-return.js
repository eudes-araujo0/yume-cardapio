const params=new URLSearchParams(location.search);
const orderId=params.get('pedido');
const token=params.get('chave');
const transaction=params.get('transaction_nsu');
const slug=params.get('slug');
const receiptUrl=params.get('receipt_url');
const $=selector=>document.querySelector(selector);
const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const money=value=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format((Number(value)||0)/100);
let lastVerification=0;
let loading=false;

async function verifyWhenPossible(){
  if(!transaction||!slug||Date.now()-lastVerification<15000)return;
  lastVerification=Date.now();
  try{await fetch('/api/payments/verify',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:orderId,token,transaction_nsu:transaction,slug,receipt_url:receiptUrl})});}catch{}
}

function render(order){
  const paid=order.payment_status==='paid'||order.payment_status==='demo_paid';
  const cancelled=order.status==='cancelled';
  const expired=order.payment_status==='expired';
  const pending=order.payment==='InfinitePay'&&order.payment_status==='pending'&&!cancelled;
  try{
    const saved=JSON.parse(localStorage.getItem('yume_pending_payment')||'null');
    if(pending)localStorage.setItem('yume_pending_payment',JSON.stringify({id:order.id,token,code:order.code}));
    else if(saved&&Number(saved.id)===Number(order.id))localStorage.removeItem('yume_pending_payment');
  }catch{}
  $('#resume-payment').hidden=!pending;
  $('#resume-help').hidden=!pending;
  const symbol=$('#status-symbol');
  symbol.className=`status-symbol ${cancelled?'warning':paid?'approved':''}`;
  symbol.innerHTML=cancelled?'!':paid?'✓':'<span class="spinner"></span>';
  $('#status-label').textContent=expired?'PRAZO DO PAGAMENTO ENCERRADO':cancelled?'PEDIDO CANCELADO':paid?'PAGAMENTO APROVADO':'CONFIRMANDO PAGAMENTO';
  $('#headline').innerHTML=expired?'O prazo deste pedido<br><em>terminou.</em>':cancelled?'Seu pedido foi<br><em>cancelado.</em>':paid?'Pagamento aprovado.<br><em>Agora é com a gente.</em>':'Estamos confirmando<br><em>seu pagamento.</em>';
  $('#intro-text').textContent=expired?'Não recebemos a confirmação em 10 minutos. Faça um novo pedido. Se você pagou, aguarde a confirmação automática ou fale com a equipe da Yume.':cancelled?'Se precisar de ajuda, fale com a equipe da Yume.':paid?'Seu pedido já está no fluxo da cozinha. Acompanhe cada etapa abaixo.':'A confirmação pode levar alguns instantes. Esta página será atualizada automaticamente.';
  $('#order-reference').textContent=`Pedido ${order.code} · ${order.fulfillment==='delivery'?'Entrega':order.fulfillment==='table'?'Mesa '+String(order.table_number).padStart(2,'0'):'Retirada'}`;
  const stages=order.fulfillment==='delivery'?[['paid','Pagamento confirmado'],['preparing','Em preparo na cozinha'],['on_the_way','A caminho'],['delivered','Entregue']]:[['paid','Pagamento confirmado'],['preparing','Em preparo na cozinha'],['ready',order.fulfillment==='table'?'Pronto para servir':'Pronto para retirada'],['delivered',order.fulfillment==='table'?'Servido':'Retirado']];
  const statusRank={awaiting_payment:0,received:0,preparing:1,ready:2,on_the_way:2,delivered:3};
  const rank=paid?(statusRank[order.status]??0):-1;
  $('#timeline').innerHTML=stages.map(([key,label],index)=>`<div class="step ${index<=rank?'done':''}"><span class="step-dot" aria-hidden="true"></span><div><strong>${label}</strong><small>${index<=rank?'Etapa concluída':'Aguardando'}</small></div></div>`).join('');
  const kitchen={not_queued:'A comanda será enviada após a confirmação do pagamento.',pending:'Comanda na fila de impressão da cozinha.',awaiting_printer:'Pedido confirmado. A comanda aguarda a conexão da impressora da cozinha.',printing:'Comanda sendo enviada à impressora da cozinha.',printed:'Comanda enviada à estação de impressão; a equipe confere o papel na cozinha.',simulated:'Impressão em modo de teste.',error:'A equipe está verificando a impressão da comanda.'};
  $('#kitchen').textContent=paid?(kitchen[order.kitchen?.status]||'Seu pedido está em acompanhamento pela cozinha.'):'A cozinha receberá o pedido quando o pagamento for confirmado.';
  $('#items').innerHTML=(order.items||[]).map(item=>`<div class="item"><span>${escapeHtml(item.qty)}× ${escapeHtml(item.name)}</span><strong>${money(item.lineTotal)}</strong></div>`).join('');
  $('#order-total').innerHTML=`<span>Total do pedido</span><strong>${money(order.total)}</strong>`;
  $('#track-link').href=`/cardapio?pedido=${encodeURIComponent(orderId)}&chave=${encodeURIComponent(token)}`;
}

$('#resume-payment').onclick=async()=>{
  const button=$('#resume-payment');button.disabled=true;
  try{
    const response=await fetch(`/api/orders/${encodeURIComponent(orderId)}/pay`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token})});
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||'Não foi possível retomar o pagamento.');
    if(result.paymentUrl){location.href=result.paymentUrl;return;}
    await refresh();
  }catch(error){await refresh();$('#page-error').textContent=error.message;$('#page-error').hidden=false;}
  finally{button.disabled=false;}
};

async function refresh(){
  if(loading||!orderId||!token)return;
  loading=true;
  try{
    await verifyWhenPossible();
    const response=await fetch(`/api/orders/${encodeURIComponent(orderId)}?token=${encodeURIComponent(token)}`,{cache:'no-store'});
    if(!response.ok)throw new Error('Não foi possível localizar este pedido. Confira o link recebido.');
    const data=await response.json();
    render(data.order);
    $('#page-error').hidden=true;
    if(data.order.payment_status==='paid'||data.order.payment_status==='demo_paid')lastVerification=Number.MAX_SAFE_INTEGER;
  }catch(error){$('#page-error').textContent=error.message||'Não foi possível atualizar o pedido agora.';$('#page-error').hidden=false;$('#order-reference').textContent='Aguardando dados do pedido.';}
  finally{loading=false;}
}

if(!orderId||!token){$('#page-error').textContent='O link do pedido está incompleto. Abra o link salvo no seu celular ou fale com a equipe da Yume.';$('#page-error').hidden=false;}
else{refresh();setInterval(refresh,5000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});}
