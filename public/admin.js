const $=s=>document.querySelector(s);
const money=n=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format((Number(n)||0)/100);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date=s=>new Date(s).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
const labels={overview:'Visão geral',orders_online:'Pedidos Online',orders_in_person:'Pedidos Presenciais',orders_archive:'Pedidos Antigos',tables:'Mesas presenciais',products:'Cardápio',combos:'Combos',schedule:'Horários',printing:'Impressão',revenue:'Faturamento',coupons:'Cupons',reports:'Relatórios',payments:'Pagamentos',fiscal:'Fiscal',monthly:'Mensalidades'};
const statusText={awaiting_payment:'Aguardando pagamento',received:'Recebido',preparing:'Em preparo',ready:'Pronto',on_the_way:'A caminho',delivered:'Entregue',cancelled:'Cancelado'};
const defaultWhatsAppPickup=`Olá, {cliente}! Aqui é a equipe da *Yume*. 👋

🥢 *Seu pedido {pedido} está pronto para retirada!*
Pode passar para buscar. É só informar o número do pedido à nossa equipe. 😊

*Itens do pedido*
{itens}

💳 *Pagamento:* {pagamento}
📍 *Retirada:* Rodovia BR 101 Sul, Km 187, s/n, Santa Rosa, Palmares - PE.
💰 *Total do pedido:* {total}

Esperamos você! 🍣`;
const defaultWhatsAppDelivery=`Olá, {cliente}! Aqui é a equipe da *Yume*. 👋

🛵 *Seu pedido {pedido} saiu para entrega!*
Ele já está a caminho do endereço cadastrado. 😊

*Itens do pedido*
{itens}

💳 *Pagamento:* {pagamento}
🏠 *Entregar em:* {endereco}
{referencia}
💰 *Total do pedido:* {total}

Obrigado por escolher a Yume! 🍣`;
const state={data:null,view:'overview',timer:null,shiftTimer:null,polling:false,lastMarkup:'',lastView:'',calendarMonth:null,calendarDays:null,productSearch:'',productPeriod:'all',showInactive:false,categoryOrderDraft:null,categoryOrderOpen:false,samplePreview:null,printTestBusy:false,printerInventory:null,tableDetail:null,tableManagerTab:'people',tableSearch:'',tableResponsible:'',tableSelectedProduct:null,orderSoundEnabled:false,seenKitchenOrders:null,archiveChannel:'all',archiveSearch:'',revenuePeriod:'day',revenueDate:'',revenueData:null,revenueLoadedAt:0,monthlyData:null};
function toast(msg){const el=$('#admin-toast');el.textContent=msg;el.classList.add('show');clearTimeout(toast.t);toast.t=setTimeout(()=>el.classList.remove('show'),3600);}
async function api(path,options={}){const r=await fetch(path,{headers:{'Content-Type':'application/json'},...options});if(r.status===402)location.replace('/mensalidade.html'+location.search);let d;try{d=await r.json()}catch{d={error:'Erro de conexão.'}}if(!r.ok)throw new Error(d.error||'Falha na operação.');return d;}
function playOrderSound(){
  const Audio=window.AudioContext||window.webkitAudioContext;
  if(!Audio)return;
  try{
    const context=new Audio(),oscillator=context.createOscillator(),volume=context.createGain();
    oscillator.type='sine';oscillator.frequency.setValueAtTime(660,context.currentTime);oscillator.frequency.setValueAtTime(880,context.currentTime+.14);
    volume.gain.setValueAtTime(.001,context.currentTime);volume.gain.linearRampToValueAtTime(.12,context.currentTime+.03);volume.gain.exponentialRampToValueAtTime(.001,context.currentTime+.38);
    oscillator.connect(volume);volume.connect(context.destination);oscillator.start();oscillator.stop(context.currentTime+.4);oscillator.onended=()=>context.close().catch(()=>{});
  }catch{ /* O navegador pode bloquear áudio; o painel continua atualizando. */ }
}
function rememberKitchenOrders(data){
  const eligible=(data.todayOrders||[]).filter(order=>!['awaiting_payment','cancelled'].includes(order.status));
  if(state.seenKitchenOrders&&state.orderSoundEnabled&&eligible.some(order=>!state.seenKitchenOrders.has(order.id)))playOrderSound();
  state.seenKitchenOrders=new Set(eligible.map(order=>order.id));
}
async function refresh(render=true,animate=true){
  const previousMonth=state.data?.localDate?.slice(0,7);
  const next=await api('/api/admin/dashboard');rememberKitchenOrders(next);state.data=next;
  if(!state.calendarMonth||state.calendarMonth===previousMonth||state.calendarMonth===state.data.localDate.slice(0,7)){state.calendarMonth=state.data.localDate.slice(0,7);state.calendarDays=state.data.calendar;}
  updateDashboardUi(render,animate);
  scheduleShiftCheck();startPolling();
}
async function refreshLive(render=true){
  if(!state.data)return refresh(render,false);
  const view=state.view;
  const next=await api(`/api/admin/dashboard/live?view=${encodeURIComponent(view)}`);
  if(view!==state.view)return;
  if(next.localDate!==state.data.localDate)return refresh(render,false);
  rememberKitchenOrders(next);
  state.data={...state.data,...next,metrics:{...state.data.metrics,...next.metrics},payment:next.payment?{...state.data.payment,...next.payment}:state.data.payment};
  updateDashboardUi(render,false);
  scheduleShiftCheck();startPolling();
}
function updateDashboardUi(render,animate){
  const active=(state.data.todayOrders||[]).filter(order=>!['delivered','cancelled'].includes(order.status));
  $('#online-badge').textContent=active.filter(order=>order.fulfillment!=='table').length;
  const occupied=Number(state.data.occupiedTableCount??state.data.tables?.filter(table=>table.session).length??0);
  const billing=Number(state.data.billingTableCount??state.data.tables?.filter(table=>table.session?.status==='billing').length??0);
  const tablesBadge=$('#tables-badge');
  tablesBadge.textContent=occupied;
  tablesBadge.classList.toggle('awaiting-payment',billing>0);
  tablesBadge.title=billing?`${billing} mesa(s) aguardando pagamento`:'Nenhuma mesa aguardando pagamento';
  $('#archive-badge').textContent=(state.data.archiveOrders||[]).length;
  $('#admin-clock').textContent=`Palmares · ${state.data.localTime}`;
  $('#download-app').classList.toggle('hidden',!state.data.appDownloadAvailable);
  if(render)renderView(animate,!animate);
  const operationClock=$('#operation-clock');if(operationClock)operationClock.textContent=`Horário de Palmares · ${state.data.localTime}`;
  const syncClock=$('#order-sync-time');if(syncClock)syncClock.textContent=`Sincronizado às ${state.data.localTime}`;
}
function heading(kicker,title,desc,actions=''){return `<div class="admin-heading"><div><div class="eyebrow dark-eyebrow">${kicker}</div><h1>${title}</h1><p>${desc}</p></div><div class="admin-heading-actions">${actions}</div></div>`;}
function statusPill(status,fulfillment){return `<span class="status-pill ${esc(status)}">● ${status==='delivered'&&fulfillment==='pickup'?'Retirado':status==='delivered'&&fulfillment==='table'?'Servido':statusText[status]||esc(status)}</span>`;}
const fulfillmentLabel=order=>order.fulfillment==='table'?`Mesa ${String(order.table_number).padStart(2,'0')}`:order.fulfillment==='delivery'?'Entrega':'Retirada';
function empty(text){return `<div class="admin-empty">${text}</div>`;}
function renderOverview(){const d=state.data,m=d.metrics,active=d.todayOrders.filter(o=>!['delivered','cancelled'].includes(o.status)).slice(0,5);return `${heading('BOM TER VOCÊ AQUI','Visão geral','Tudo o que acontece na Yume, em um só lugar.',`<button class="btn btn-primary btn-small" data-view="orders_online">Ver pedidos online <span>→</span></button>`)}<div class="metric-grid"><div class="metric"><small>Pedidos hoje</small><strong>${m.todayOrders}</strong><span>● Pedidos recebidos</span></div><div class="metric"><small>Faturamento hoje</small><strong>${money(m.revenue)}</strong><span>● Pedidos não cancelados</span></div><div class="metric"><small>Ticket médio</small><strong>${money(m.average)}</strong><span>● Valor médio por pedido</span></div><div class="metric"><small>Em andamento</small><strong>${m.active}</strong><span>${m.printErrors?'⚠ '+m.printErrors+' falha(s) de impressão':'● Impressão sem falhas'}</span></div></div><div class="admin-grid"><div class="panel"><div class="panel-head"><h2>Pedidos em andamento</h2><button data-view="orders_online">Ver online →</button></div><div class="panel-body">${active.length?active.map(o=>`<div class="order-mini"><div class="order-icon">▤</div><div class="order-mini-info"><strong>${o.code} · ${esc(o.customer)}</strong><small>${o.items.length} produto(s) · ${date(o.created_at)} · ${fulfillmentLabel(o)}</small></div>${statusPill(o.status,o.fulfillment)}<b>${money(o.total)}</b></div>`).join(''):empty('Ainda não há pedidos em andamento. Quando chegarem, aparecerão aqui.')}</div></div><div><div class="panel"><div class="panel-head"><h2>Operação agora</h2></div><div class="panel-body"><div class="order-mini"><div class="order-icon">◷</div><div class="order-mini-info"><strong>${d.period==='breakfast'?'Café da manhã':d.period==='dinner'?'Sushi & jantar':'Cardápio fechado'}</strong><small id="operation-clock">Horário de São Paulo · --:--</small></div></div><div class="order-mini"><div class="order-icon">▣</div><div class="order-mini-info"><strong>${d.cloudMode?'Fila de impressão online':d.settings.printMode==='windows'?'Impressora Windows':d.settings.printMode==='browser'?'Estação web':'Simulação de impressão'}</strong><small>${d.cloudMode?'Site ou aplicativo Windows':d.settings.printMode==='browser'?'Navegador conectado quando a aba estiver aberta':d.settings.printerName||'Nenhuma impressora física selecionada'}</small></div></div><div class="order-mini"><div class="order-icon">✧</div><div class="order-mini-info"><strong>${d.products.filter(p=>p.active).length} produtos ativos</strong><small>${d.coupons.filter(c=>c.active).length} cupom(ns) ativo(s)</small></div></div></div></div><div class="notice-box">O cardápio foi conferido com os dois PDFs recebidos. Em Cardápio, os produtos estão organizados por turno e seção.</div></div></div>`;}
function kitchenLabel(kitchen){return ({not_queued:'Ainda não enviada',pending:'Na fila de impressão',awaiting_printer:'Aguardando impressora',printing:'Enviando à impressora',printed:'Enviado à estação',simulated:'Simulado · sem papel',error:'Erro · revisar impressão'})[kitchen?.status]||'Aguardando';}
function nextOrderStep(order){const next={received:['preparing','Iniciar preparo'],preparing:order.fulfillment==='delivery'?['on_the_way','Saiu para entrega']:['ready',order.fulfillment==='table'?'Pronto para servir':'Pronto para retirada'],ready:['delivered',order.fulfillment==='table'?'Marcar servido':'Marcar retirado']};return next[order.status]||null;}
function orderItems(order){return order.items.map(item=>`<div class="order-item-line"><div><strong>${item.qty}× ${esc(item.name)}</strong>${item.components?.map(part=>`<small>Inclui ${item.qty*part.qty}× ${esc(part.name)}</small>`).join('')||''}${item.extras?.length?`<small>+ ${item.extras.map(x=>esc(x.name)).join(', ')}</small>`:''}${item.note?`<small>Obs.: ${esc(item.note)}</small>`:''}</div><b>${money(item.lineTotal)}</b></div>`).join('');}
const channelOf=order=>order.fulfillment==='table'?'in_person':'online';
const manageableTable=order=>order.fulfillment==='table'&&state.data.tables?.some(table=>table.number===order.table_number&&table.session?.id===order.table_session_id);
const visibleOrders=()=>state.data.todayOrders.filter(order=>channelOf(order)===(state.view==='orders_in_person'?'in_person':'online'));
function whatsAppPhone(value){const digits=String(value||'').replace(/\D/g,'');if(/^55\d{10,11}$/.test(digits))return digits;if(/^\d{10,11}$/.test(digits))return `55${digits}`;return '';}
function whatsAppUrl(phone,message,desktop){const text=encodeURIComponent(message);return desktop?`https://web.whatsapp.com/send?phone=${phone}&text=${text}`:`https://wa.me/${phone}?text=${text}`;}
const canNotifyWhatsApp=order=>order.fulfillment==='pickup'&&order.status==='ready'||order.fulfillment==='delivery'&&order.status==='on_the_way';
function whatsAppButton(order){
  const awaitingDispatch=order.status==='preparing'&&['delivery','pickup'].includes(order.fulfillment);
  if(!awaitingDispatch&&!canNotifyWhatsApp(order))return '';
  if(!whatsAppPhone(order.phone))return '<button class="btn btn-small order-whatsapp-button" type="button" disabled title="Este pedido não tem um celular válido">WhatsApp sem número</button>';
  if(awaitingDispatch)return `<button class="btn btn-small order-whatsapp-button" data-whatsapp-advance="${order.id}" data-status="${order.fulfillment==='delivery'?'on_the_way':'ready'}" type="button">◉ ${order.fulfillment==='delivery'?'Marcar saída e avisar no WhatsApp':'Marcar pronto e avisar no WhatsApp'} ↗</button>`;
  return `<button class="btn btn-small order-whatsapp-button" data-whatsapp-order="${order.id}" type="button">◉ Avisar no WhatsApp ↗</button>`;
}
function whatsAppMessage(order){
  const key=order.fulfillment==='pickup'?'whatsappPickupTemplate':'whatsappDeliveryTemplate';
  const fallback=order.fulfillment==='pickup'?defaultWhatsAppPickup:defaultWhatsAppDelivery;
  const savedTemplate=state.data.settings?.[key];
  const address=String(order.address||'').trim(),neighborhood=String(order.neighborhood||'').trim();
  const addressParts=[address];
  if(neighborhood&&!address.toLocaleLowerCase('pt-BR').includes(neighborhood.toLocaleLowerCase('pt-BR')))addressParts.push(neighborhood);
  if(!address.toLocaleLowerCase('pt-BR').includes('palmares'))addressParts.push('Palmares - PE');
  const cash=Number(order.cash_change_for)||0;
  const payment=order.payment_status==='paid'?'Pago pelo site (InfinitePay)':order.payment_status==='demo_paid'?'Pagamento de demonstração confirmado':order.payment==='Dinheiro na entrega'?`Dinheiro na ${order.fulfillment==='pickup'?'retirada':'entrega'}${cash>0?` · troco para ${money(cash)}`:''}`:order.payment||'A combinar';
  const items=(order.items||[]).map(item=>`➡️ ${item.qty}x ${item.name}${item.extras?.length?`\n   + ${item.extras.map(extra=>extra.name).join(', ')}`:''}${item.note?`\n   Obs.: ${item.note}`:''}`).join('\n\n');
  const values={cliente:order.customer||'cliente',pedido:order.code||`#${order.id}`,itens:items||'Itens disponíveis no painel do pedido',total:money(order.total),status:order.fulfillment==='pickup'?'pronto para retirada':'saiu para entrega',pagamento:payment,endereco:addressParts.filter(Boolean).join(', '),referencia:order.reference?`📌 *Referência:* ${order.reference}`:''};
  return String(savedTemplate&&!savedTemplate.includes('\uFFFD')?savedTemplate:fallback).replace(/\{(cliente|pedido|itens|total|status|pagamento|endereco|referencia)\}/gi,(_,name)=>values[name.toLowerCase()]).replace(/\n[ \t]*\n[ \t]*\n/g,'\n\n').trim();
}
function whatsAppTemplatesModal(){
  const settings=state.data.settings||{};
  modal(`<div class="modal-title"><h2>Mensagens do WhatsApp</h2><button class="icon-close" data-modal-close>×</button></div><p class="mini-chart">Defina a mensagem que a equipe poderá revisar antes de abrir a conversa com o cliente. O envio é feito manualmente no WhatsApp.</p><form id="whatsapp-template-form" class="admin-form"><label>Pedido pronto para retirada<textarea name="whatsappPickupTemplate" rows="12" maxlength="800" required>${esc(settings.whatsappPickupTemplate||defaultWhatsAppPickup)}</textarea></label><label>Pedido saiu para entrega<textarea name="whatsappDeliveryTemplate" rows="12" maxlength="800" required>${esc(settings.whatsappDeliveryTemplate||defaultWhatsAppDelivery)}</textarea></label><p class="mini-chart">Campos disponíveis: {cliente}, {pedido}, {itens}, {total}, {pagamento}, {endereco}, {referencia} e {status}. Endereço e referência são preenchidos nos pedidos para entrega.</p><button class="btn btn-primary" type="submit">Salvar mensagens →</button></form>`);
}
function whatsAppPreview(id){
  const order=(state.data.todayOrders||[]).find(item=>item.id===Number(id));
  if(!order||!canNotifyWhatsApp(order))return toast('Atualize o painel para conferir o status deste pedido.');
  const phone=whatsAppPhone(order.phone);
  if(!phone)return toast('Este pedido não tem um celular válido.');
  modal(`<div class="modal-title"><h2>Avisar cliente pelo WhatsApp</h2><button class="icon-close" data-modal-close>×</button></div><p class="mini-chart">${esc(order.code)} · ${esc(order.customer)} · ${esc(order.phone)}. Revise a mensagem; o WhatsApp abrirá a conversa para você enviar.</p><label class="whatsapp-preview-label">Mensagem para o cliente<textarea id="whatsapp-preview-message" maxlength="3000">${esc(whatsAppMessage(order))}</textarea></label><div class="admin-heading-actions"><button class="btn btn-primary order-whatsapp-confirm" type="button" data-whatsapp-open="${order.id}">Abrir conversa no WhatsApp ↗</button><button class="btn btn-outline" type="button" data-modal-close>Cancelar</button></div>`);
}
document.addEventListener('click',event=>{
  if(event.target.closest('#whatsapp-settings'))return whatsAppTemplatesModal();
  const dispatch=event.target.closest('[data-whatsapp-advance]');
  if(dispatch)return advanceOrder(dispatch.dataset.whatsappAdvance,dispatch.dataset.status);
  const preview=event.target.closest('[data-whatsapp-order]');
  if(preview)return whatsAppPreview(preview.dataset.whatsappOrder);
  const open=event.target.closest('[data-whatsapp-open]');
  if(!open)return;
  const order=(state.data.todayOrders||[]).find(item=>item.id===Number(open.dataset.whatsappOpen));
  const phone=whatsAppPhone(order?.phone),message=$('#whatsapp-preview-message')?.value.trim();
  if(!phone||!message)return toast('Confira o celular e a mensagem antes de abrir o WhatsApp.');
  const desktop=!/Android|iPhone|iPad|iPod/i.test(navigator.userAgent||'');
  window.open(whatsAppUrl(phone,message,desktop),'_blank','noopener,noreferrer');
  closeModal();
});
document.addEventListener('submit',async event=>{
  if(event.target.id!=='whatsapp-template-form')return;
  event.preventDefault();
  const form=event.target,values={whatsappPickupTemplate:form.elements.whatsappPickupTemplate.value.trim(),whatsappDeliveryTemplate:form.elements.whatsappDeliveryTemplate.value.trim()};
  const submit=form.querySelector('[type=submit]');submit.disabled=true;
  try{await api('/api/admin/settings',{method:'PUT',body:JSON.stringify(values)});closeModal();await refresh();toast('Mensagens do WhatsApp salvas.');}
  catch(error){submit.disabled=false;toast(error.message);}
});
function orderBoardCard(order){
  const next=nextOrderStep(order),items=order.items||[];
  return `<article class="order-board-card" data-order-id="${order.id}"><div class="order-board-card-top"><strong>${esc(order.code)}</strong><span>${date(order.created_at)}</span></div><div class="order-board-card-person"><h3>${esc(order.customer)}</h3><span>${esc(fulfillmentLabel(order))}</span></div><div class="order-board-card-status">${statusPill(order.status,order.fulfillment)}<span>${items.reduce((sum,item)=>sum+Number(item.qty||0),0)} item(ns)</span></div><div class="order-board-card-items">${items.slice(0,4).map(item=>`<div><span>${item.qty}× ${esc(item.name)}</span><b>${money(item.lineTotal)}</b></div>`).join('')}${items.length>4?`<small>+ ${items.length-4} item(ns) no pedido</small>`:''}</div>${order.notes?`<p class="order-board-note">Obs.: ${esc(order.notes)}</p>`:''}<div class="order-board-card-total"><span>Total</span><strong>${money(order.total)}</strong></div><div class="order-board-card-meta"><span>▣ ${esc(kitchenLabel(order.kitchen))}</span><span>${esc(order.payment)}</span></div>${order.status==='on_the_way'?'<p class="delivery-countdown" aria-live="off"></p>':''}<div class="order-board-card-actions">${next?`<button class="btn btn-primary btn-small" data-advance="${order.id}" data-status="${next[0]}">${next[1]} →</button>`:''}${manageableTable(order)?`<button class="btn btn-outline btn-small" data-table-manage="${order.table_number}">Gerenciar mesa</button>`:''}${whatsAppButton(order)}<button class="btn btn-outline btn-small" data-order="${order.id}">Detalhes</button><button class="btn btn-outline btn-small" data-receipt="${order.id}">Comanda</button>${order.status!=='awaiting_payment'?`<button class="btn btn-outline btn-small" data-reprint="${order.id}">Reimprimir</button>`:''}<button class="btn btn-outline btn-small order-delete-button" data-delete-order="${order.id}">Excluir pedido</button></div></article>`;
}
function renderOrders(){
  const inPerson=state.view==='orders_in_person',orders=visibleOrders();
  const columns=[
    {key:'new',title:'Novos pedidos',statuses:['awaiting_payment','received']},
    {key:'confirmed',title:'Pedido confirmado',statuses:['preparing']},
    {key:'dispatch',title:inPerson?'Prontos para servir':'Entrega ou retirada',statuses:['ready','on_the_way']},
    {key:'finished',title:'Pedidos finalizados',statuses:['delivered','cancelled']}
  ];
  const actions=`${inPerson?'<button class="btn btn-outline btn-small" data-view="tables">Ver mesas →</button>':''}${!inPerson?'<button class="btn btn-outline btn-small" id="whatsapp-settings" type="button">Mensagens WhatsApp</button>':''}<a class="btn btn-outline btn-small" href="/api/admin/export">Exportar CSV ↓</a>`;
  return `${heading('CENTRAL DE PEDIDOS',inPerson?'Pedidos Presenciais':'Pedidos Online',inPerson?'Acompanhe os pedidos das mesas por QR Code, da cozinha ao salão.':'Acompanhe entregas e retiradas desde o pagamento até a conclusão.',actions)}<div class="order-board-toolbar"><div><strong>Os pedidos chegam automaticamente, sem atualizar a página.</strong><small><span class="online-dot"></span> Atualização a cada 30 segundos · <span id="order-sync-time">Sincronizando…</span></small></div><div class="order-board-toolbar-actions"><button type="button" class="order-sound-toggle ${state.orderSoundEnabled?'enabled':''}" aria-pressed="${state.orderSoundEnabled}">${state.orderSoundEnabled?'♪ Som ligado':'♪ Ligar som'}</button><button type="button" id="orders-refresh">↻ Sincronizar agora</button></div></div><div class="order-board">${columns.map(column=>{const list=orders.filter(order=>column.statuses.includes(order.status)).sort((a,b)=>column.key==='finished'?Date.parse(b.created_at)-Date.parse(a.created_at):Date.parse(a.created_at)-Date.parse(b.created_at));return `<section class="order-board-column stage-${column.key}" aria-label="${column.title}"><header><h2><span class="order-board-dot"></span>${column.title}</h2><b>${list.length}</b></header><div class="order-board-column-body">${list.length?list.map(orderBoardCard).join(''):`<div class="order-board-empty">Nenhum pedido nesta etapa.</div>`}</div></section>`;}).join('')}</div>`;
}
function renderArchive(){
  const orders=(state.data.archiveOrders||[]).filter(order=>{
    if(state.archiveChannel!=='all'&&channelOf(order)!==state.archiveChannel)return false;
    const search=state.archiveSearch.trim().toLocaleLowerCase('pt-BR');
    return !search||[order.code,order.customer,order.phone,fulfillmentLabel(order),...(order.items||[]).map(item=>item.name)].some(value=>String(value||'').toLocaleLowerCase('pt-BR').includes(search));
  });
  const filters=[['all','Todos'],['online','Online'],['in_person','Presenciais']];
  return `${heading('HISTÓRICO OPERACIONAL','Pedidos Antigos','Pedidos do dia anterior ficam aqui por um dia. Depois saem desta tela; os registros continuam disponíveis para relatórios e conferência.')}<div class="archive-toolbar"><div class="archive-filters">${filters.map(([key,label])=>`<button class="${state.archiveChannel===key?'active':''}" data-archive-channel="${key}" aria-pressed="${state.archiveChannel===key}">${label}</button>`).join('')}</div><input id="archive-search" type="search" value="${esc(state.archiveSearch)}" placeholder="Buscar pedido ou cliente" aria-label="Buscar pedidos antigos"></div><div class="panel"><div class="table-wrap"><table class="admin-table"><thead><tr><th>Pedido</th><th>Cliente</th><th>Origem</th><th>Itens</th><th>Status</th><th>Total</th><th>Ações</th></tr></thead><tbody>${orders.map(order=>`<tr><td><strong>${esc(order.code)}</strong><small>${date(order.created_at)}</small></td><td>${esc(order.customer)}</td><td>${esc(fulfillmentLabel(order))}</td><td>${esc((order.items||[]).map(item=>`${item.qty}× ${item.name}`).join(', '))}</td><td>${statusPill(order.status,order.fulfillment)}</td><td><strong>${money(order.total)}</strong></td><td><div class="table-actions"><button data-order="${order.id}">Detalhes</button><button data-receipt="${order.id}">Comanda</button></div></td></tr>`).join('')}</tbody></table>${orders.length?'':empty('Nenhum pedido do dia anterior nesta seleção.')}</div></div>`;
}
function occupiedTableCard(table){
  const session=table.session,billing=session.status==='billing',number=String(table.number).padStart(2,'0');
  const printJob=(state.data.jobs||[]).find(job=>job.table_session_id===session.id&&['conta_mesa','reimpressao_conta'].includes(job.kind));
  const printStatus=({awaiting_printer:'Aguardando impressora',printing:'Enviando à impressora',printed:'Enviada à estação',error:'Erro de impressão'})[printJob?.status];
  return `<article class="occupied-table-card ${billing?'awaiting-payment':''}" id="occupied-table-${table.number}">
    <header><div><small>MESA</small><h3>${number}</h3></div><span class="status-pill ${billing?'awaiting_printer':'preparing'}">● ${billing?'Aguardando pagamento':'Em atendimento'}</span></header>
    <div class="occupied-table-summary"><div><small>Responsável</small><strong>${esc(session.responsible||'A definir')}</strong></div><div><small>Pedidos</small><strong>${table.orderCount}</strong></div><div><small>Saldo a receber</small><strong>${money(table.due)}</strong><small>Consumo ${money(table.total)}</small></div></div>
    ${billing?'<p class="occupied-table-alert" role="status"><strong>Mesa bloqueada para novos clientes.</strong> Registre o pagamento para liberá-la.</p>':'<p class="occupied-table-note">Atendimento aberto. Novos itens ainda podem ser lançados nesta mesa.</p>'}
    ${printStatus?`<small class="occupied-table-print">Conta na impressora: ${esc(printStatus)}</small>`:''}
    <div class="table-card-actions occupied-table-actions">
      <button class="table-action-primary" data-table-manage="${table.number}" data-table-tab="${billing?'people':'add'}">${billing?'Acertar por cliente':'＋ Lançar item'}</button>
      <button data-table-manage="${table.number}" data-table-tab="people">Dividir conta</button>
      <button data-table-bill="${session.id}">Conta geral</button>
      ${billing?`<button class="${printJob?.status==='printed'?'payment-due':''}" data-table-pay="${session.id}">${printJob?.status==='printed'?'<span aria-hidden="true">●</span> ':''}Receber saldo geral</button><button data-table-reopen="${session.id}" data-table-number="${table.number}">Reabrir atendimento</button><button data-table-reprint="${session.id}">Reimprimir conta</button>`:table.orderCount?`<button data-table-print-last="${session.id}">Imprimir último pedido</button><button data-table-close="${session.id}">Finalizar e imprimir conta</button>`:''}
    </div>
  </article>`;
}
function renderTables(){
  const tables=state.data.tables||[];
  const occupiedTables=tables.filter(table=>table.session).sort((a,b)=>(b.session.status==='billing')-(a.session.status==='billing')||a.number-b.number);
  const occupied=occupiedTables.length;
  const live=!!state.data.cloudMode;
  return `${heading('ATENDIMENTO NO SALÃO','Mesas presenciais',`${tables.length} QR codes exclusivos para o Cardápio 01. Pedidos vão direto para a cozinha e compõem uma única conta por mesa.`,live?`<button class="btn btn-primary btn-small" id="print-table-codes">Imprimir os ${tables.length} QR codes ↓</button>`:`<a class="btn btn-primary btn-small" href="https://www.yumeculinariaoriental.com.br/admin" target="_blank" rel="noopener">Abrir painel online ↗</a>`)}
    <div class="notice-box green">${live?'Fixe cada código na mesa correspondente. Cada novo pedido envia uma comanda à cozinha imediatamente. A conta consolidada, com todos os itens consumidos, só será impressa quando o atendente finalizar o atendimento da mesa.':'Este é o ambiente de teste do computador. Os códigos abaixo abrem apenas o localhost neste PC. Para imprimir os QR codes das mesas e receber pedidos reais no Neon, use o painel online da Yume.'}</div>
    <div class="metric-grid table-metrics"><div class="metric"><small>Mesas configuradas</small><strong>${tables.length}</strong></div><div class="metric"><small>Mesas ocupadas</small><strong>${occupied}</strong></div><div class="metric"><small>Contas em aberto</small><strong>${money(tables.reduce((sum,table)=>sum+table.total,0))}</strong></div><div class="metric"><small>Aguardando acerto</small><strong>${tables.filter(table=>table.session?.status==='billing').length}</strong></div></div>
    <section class="occupied-tables" aria-labelledby="occupied-tables-title"><div class="occupied-tables-head"><div><div class="eyebrow dark-eyebrow">ATENDIMENTO ATUAL</div><h2 id="occupied-tables-title">Mesas ocupadas <span>${occupied}</span></h2><p>As mesas continuam aqui até o pagamento ser registrado.</p></div></div>
      ${occupied?`<div class="occupied-tables-grid">${occupiedTables.map(occupiedTableCard).join('')}</div>`:`<div class="occupied-tables-empty">Nenhuma mesa ocupada no momento.</div>`}
    </section>
    <div class="table-qr-section-head"><div><div class="eyebrow dark-eyebrow">IDENTIFICAÇÃO DAS MESAS</div><h2>QR Codes das mesas</h2></div><p>Use os códigos abaixo para iniciar o atendimento em uma mesa livre.</p></div>
    <div class="tables-grid">${tables.map(table=>{
      const session=table.session,number=String(table.number).padStart(2,'0');
      const printJob=state.data.jobs.find(job=>job.table_session_id===session?.id&&['conta_mesa','reimpressao_conta'].includes(job.kind));
      return `<article class="table-card"><div class="table-qr-print"><div class="table-qr-heading"><img src="/assets/logo-horizontal.png" alt="Yume"><span>MESA <b>${number}</b></span></div>${live?'':'<span class="table-local-marker">TESTE LOCAL · NÃO IMPRIMIR</span>'}<img class="table-qr-image" src="/api/admin/tables/${table.number}/qr.svg" alt="QR Code da mesa ${number}" loading="eager"><p>${live?'Aponte a câmera e acesse o cardápio da Yume.':'Funciona apenas neste computador.'}</p></div><div class="table-card-control"><span class="status-pill ${session?.status==='billing'?'awaiting_printer':session?'preparing':'printed'}">● ${session?.status==='billing'?'Aguardando pagamento':session?'Em atendimento':'Livre'}</span><strong>${table.orderCount} pedido(s) · ${money(table.total)}</strong>${session?`<small>Responsável: ${esc(session.responsible||'A definir')}</small>`:''}${printJob?`<small>Conta na impressora: ${esc(({awaiting_printer:'aguardando conexão',printing:'enviando',printed:'enviada',error:'erro de impressão'})[printJob.status]||printJob.status)}</small>`:''}<div class="table-card-actions"><button class="table-action-primary" data-table-manage="${table.number}" data-table-tab="${session?.status==='billing'?'people':'add'}">${session?.status==='billing'?'Acertar conta':'Abrir mesa'}</button>${session?`<button data-table-manage="${table.number}" data-table-tab="people">Dividir conta</button>`:''}</div></div></article>`;
    }).join('')}</div><div class="panel table-history"><div class="panel-head"><h2>Contas pagas recentemente</h2></div><div class="table-wrap"><table class="admin-table"><thead><tr><th>Mesa</th><th>Responsável</th><th>Pagamento</th><th>Pedidos</th><th>Total</th><th>Ações</th></tr></thead><tbody>${(state.data.tableHistory||[]).map(session=>`<tr><td><strong>Mesa ${String(session.table_number).padStart(2,'0')}</strong></td><td>${esc(session.responsible)}</td><td>${esc(session.payment_method)}<small>${date(session.paid_at)}</small></td><td>${session.order_count}</td><td><strong>${money(session.total)}</strong></td><td><div class="table-actions"><button data-table-bill="${session.id}">Ver conta</button><button data-table-people="${session.id}">Por cliente</button><button data-table-reprint="${session.id}">Reimprimir</button></div></td></tr>`).join('')}</tbody></table>${state.data.tableHistory?.length?'':empty('Nenhuma conta de mesa paga ainda.')}</div></div>`;
}
function categoryOrder(){
  const available=[...new Set(state.data.products.map(product=>product.category))];
  let saved=[];try{saved=JSON.parse(state.data.settings.menuCategoryOrder||'[]');}catch{}
  if(!Array.isArray(saved))saved=[];
  const draft=state.categoryOrderDraft||saved;
  state.categoryOrderDraft=[...draft.filter(name=>available.includes(name)),...available.filter(name=>!draft.includes(name))];
  return state.categoryOrderDraft;
}
function renderProducts(){
  const order=categoryOrder();
  const p=state.data.products.filter(x=>!x.isCombo&&(state.showInactive||x.active)&&(state.productPeriod==='all'||x.period===state.productPeriod)&&`${x.name} ${x.category} ${x.description}`.toLowerCase().includes(state.productSearch));
  const row=x=>`<tr><td><div class="product-cell"><img class="product-thumb" src="${esc(x.image)}" alt=""><div><strong>${esc(x.name)}</strong><small>${esc(x.description).slice(0,60)}...</small></div></div></td><td>${x.period==='breakfast'?'Manhã':x.period==='both'?'Ambos':'Noite'}</td><td>${esc(x.category)}</td><td><strong>${x.quoteOnly?'Sob consulta':money(x.price)}</strong></td><td>${x.active?'<span class="status-pill printed">● Ativo</span>':'<span class="status-pill simulated">● Oculto</span>'}</td><td><div class="table-actions"><button data-edit-product="${x.id}">Editar</button><button data-toggle-product="${x.id}" data-active="${x.active?'0':'1'}">${x.active?'Desativar':'Ativar'}</button><button class="danger" data-delete-product="${x.id}">Excluir</button></div></td></tr>`;
  const sections=['breakfast','dinner','both'].map(period=>{
    const items=p.filter(x=>x.period===period);
    if(!items.length)return '';
    const categories=order.filter(category=>items.some(item=>item.category===category));
    return `<section class="admin-menu-period"><div class="admin-menu-period-head"><h2>${period==='breakfast'?'Café da manhã regional':period==='dinner'?'Sushi e jantar':'Todos os períodos'}</h2><span>${items.length} produto(s)</span></div>${categories.map(category=>{const products=items.filter(x=>x.category===category);return `<div class="admin-menu-category"><div class="admin-menu-category-head"><h3>${esc(category)}</h3><span>${products.length} item(ns)</span></div><div class="table-wrap"><table class="admin-table"><thead><tr><th>Produto</th><th>Período</th><th>Categoria</th><th>Preço</th><th>Disponibilidade</th><th>Ações</th></tr></thead><tbody>${products.map(row).join('')}</tbody></table></div></div>`;}).join('')}</section>`;
  }).join('');
  let saved=[];try{saved=JSON.parse(state.data.settings.menuCategoryOrder||'[]');}catch{}
  const savedVisible=Array.isArray(saved)?[...saved.filter(name=>order.includes(name)),...order.filter(name=>!saved.includes(name))]:order;
  const changed=JSON.stringify(order)!==JSON.stringify(savedVisible);
  const ordering=`<details class="category-order-panel" ${state.categoryOrderOpen?'open':''}><summary><span><strong>Organizar seções do cardápio</strong><small>Defina a sequência que o cliente vê no PC e no celular.</small></span><b>${changed?'Alterações não salvas':'Editar ordem'} ↓</b></summary><div class="category-order-body"><p>Use as setas para mudar a posição. “Todos” continua sempre no início. A ordem vale para o período em que cada seção estiver disponível.</p><div class="category-order-list">${order.map((name,index)=>`<div class="category-order-row"><span class="category-order-number">${String(index+1).padStart(2,'0')}</span><strong>${esc(name)}</strong><div><button type="button" data-move-category="${index}" data-direction="-1" aria-label="Subir ${esc(name)}" ${index===0?'disabled':''}>↑</button><button type="button" data-move-category="${index}" data-direction="1" aria-label="Descer ${esc(name)}" ${index===order.length-1?'disabled':''}>↓</button></div></div>`).join('')}</div><div class="category-order-actions"><button type="button" class="btn btn-outline btn-small" id="cancel-category-order" ${changed?'':'disabled'}>Desfazer</button><button type="button" class="btn btn-primary btn-small" id="save-category-order" ${changed?'':'disabled'}>Salvar ordem das seções →</button></div></div></details>`;
  return `${heading('CURADORIA DA CASA','Cardápio','Produtos organizados por período e seção, conforme os cardápios da Yume.',`<button class="btn btn-primary btn-small" id="new-product">+ Novo produto</button>`)}${ordering}<div class="product-admin-toolbar"><input id="product-search" type="search" placeholder="Buscar prato ou categoria" value="${esc(state.productSearch)}" aria-label="Buscar produtos"><select id="product-period" aria-label="Filtrar período"><option value="all" ${state.productPeriod==='all'?'selected':''}>Todos os períodos</option><option value="breakfast" ${state.productPeriod==='breakfast'?'selected':''}>Café da manhã</option><option value="dinner" ${state.productPeriod==='dinner'?'selected':''}>Sushi e jantar</option></select><label><input id="show-inactive" type="checkbox" ${state.showInactive?'checked':''}> Mostrar desativados</label><span>${p.length} produto(s)</span></div>${sections||empty('Nenhum produto encontrado nesta seção.')}`;
}
function renderCombos(){
  const combos=state.data.products.filter(product=>product.isCombo);
  return `${heading('OFERTAS DA CASA','Combos promocionais','Monte ofertas com produtos já cadastrados. O valor anterior é a soma atual dos itens; a cozinha recebe a composição completa.',`<button class="btn btn-primary btn-small" id="new-combo">+ Montar combo</button>`)}
    <div class="notice-box green">O combo aparece apenas no turno escolhido. Se algum item for desativado, ele sai do cardápio automaticamente até ser ajustado.</div>
    <div class="admin-combo-grid">${combos.map(combo=>`<article class="admin-combo-card"><img src="${esc(combo.image)}" alt=""><div><span class="eyebrow dark-eyebrow">${combo.period==='breakfast'?'CAFÉ REGIONAL':'SUSHI E JANTAR'} · ${combo.popular?'DESTAQUE':'OFERTA'}</span><h2>${esc(combo.name)}</h2><p>${esc(combo.description)}</p><div class="admin-combo-parts">${(combo.comboItems||[]).map(part=>{const product=state.data.products.find(item=>item.id===Number(part.productId));return `<span>${part.qty}× ${esc(product?.name||'Produto removido')}</span>`;}).join('')}</div><div class="admin-combo-prices"><del>${combo.originalPrice?money(combo.originalPrice):'Revisar itens'}</del><strong>${money(combo.price)}</strong>${combo.originalPrice?`<small>Economia de ${money(combo.originalPrice-combo.price)}</small>`:''}</div><div class="admin-combo-actions"><span class="status-pill ${combo.active&&combo.originalPrice>combo.price?'printed':'simulated'}">${!combo.active?'● Rascunho':combo.originalPrice>combo.price?'● Publicado':'● Revisar itens'}</span><button data-edit-combo="${combo.id}">Editar</button><button data-toggle-product="${combo.id}" data-active="${combo.active?'0':'1'}">${combo.active?'Desativar':'Ativar'}</button><button class="danger" data-delete-product="${combo.id}">Excluir</button></div></div></article>`).join('')||empty('Nenhum combo publicado. Abra “Montar combo” para ver uma sugestão pronta e ajustar itens e preço.')}</div>`;
}
function calendarKindLabel(kind){return {holiday:'Feriado / horário especial',regular:'Horário padrão',open:'Aberto · café e jantar',breakfast:'Aberto · só café',dinner:'Aberto · só jantar',closed:'Fechado para pedidos'}[kind]||'Dia comum';}
function calendarDayLabel(day){return day.overrideKind?calendarKindLabel(day.overrideKind):day.monday?'Segunda-feira':day.holiday?.name||'Dia comum';}
function calendarDayHours(day){const hours=day.closed?'Fechado':day.breakfastOpen&&day.dinnerOpen?`${day.breakfastStart} + ${day.dinnerStart}`:day.breakfastOpen?`${day.breakfastStart}–${day.breakfastEnd}`:`${day.dinnerStart}–${day.dinnerEnd}`;return day.blocks?.length?`${hours} · Pausa ${day.blocks.map(block=>`${block.start}–${block.end}`).join(', ')}`:hours;}
function renderCalendar(){
  const days=state.calendarDays||state.data.calendar,ym=state.calendarMonth||state.data.localDate.slice(0,7);
  const month=new Date(`${ym}-01T12:00:00Z`).toLocaleDateString('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'});
  const offset=new Date(`${ym}-01T12:00:00Z`).getUTCDay();
  return `<div class="calendar-panel"><div class="calendar-head"><div><span class="eyebrow dark-eyebrow">PALMARES · PE</span><h2>Calendário de funcionamento</h2><p>Segundas ficam fechadas por padrão. Use as exceções abaixo para abrir ou fechar uma data específica.</p></div><div class="calendar-nav"><button data-calendar-move="-1" aria-label="Mês anterior">←</button><strong>${esc(month)}</strong><button data-calendar-move="1" aria-label="Próximo mês">→</button></div></div><div class="calendar-grid">${['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'].map(x=>`<b class="calendar-weekday">${x}</b>`).join('')}${Array.from({length:offset},()=>'<span class="calendar-blank"></span>').join('')}${days.map(day=>`<div class="calendar-day ${day.closed?'is-sunday':day.holiday?'is-holiday':''} ${day.date===state.data.localDate?'is-today':''}" title="${esc(calendarDayLabel(day))}"><strong>${Number(day.date.slice(-2))}</strong><small>${esc(calendarDayLabel(day))}</small><span>${esc(calendarDayHours(day))}</span></div>`).join('')}</div><div class="calendar-legend"><span>● Dia comum: ${esc(state.data.settings.breakfastStart)}–${esc(state.data.settings.breakfastEnd)}</span><span>● Segunda: fechado</span><span>● Feriado: ${esc(state.data.settings.holidayBreakfastStart)}–${esc(state.data.settings.holidayBreakfastEnd)}</span><span>● Noite: ${esc(state.data.settings.dinnerStart)}–${esc(state.data.settings.dinnerEnd)}</span></div><form id="special-date-form" class="special-date-form"><label>Data<input name="date" type="date" value="${esc(state.data.localDate)}" required></label><label>Motivo<input name="name" placeholder="Ex.: feriado local ou expediente normal" required></label><label>Aplicar como<select name="kind"><option value="holiday">Feriado / horário especial</option><option value="regular">Dia comum / horário padrão</option><option value="open">Abrir café e jantar</option><option value="breakfast">Abrir só café</option><option value="dinner">Abrir só jantar</option><option value="closed">Fechar pedidos</option></select></label><button class="btn btn-primary btn-small" type="submit">Salvar data</button></form><div class="special-date-list">${state.data.specialDates.length?state.data.specialDates.map(x=>`<span>${esc(x.date.split('-').reverse().join('/'))} · ${esc(x.name)} · ${calendarKindLabel(x.kind)} <button data-special-delete="${esc(x.date)}" aria-label="Remover data">×</button></span>`).join(''):'<small>Nenhuma data manual cadastrada.</small>'}</div><p class="calendar-source">Base legal: Lei Municipal 2.168/2018, calendário de feriados nacionais e Data Magna de Pernambuco. Pontos facultativos não entram automaticamente.</p></div>`;
}
function renderTimeBlocks(){
  const raw=state.data.settings.timeBlocks;
  let blocks=[];try{const parsed=JSON.parse(raw||'[]');if(Array.isArray(parsed))blocks=parsed;}catch{}
  const today=state.data.localDate,now=state.data.localTime||'18:00';
  const list=blocks.map(block=>`<div class="time-block-row"><div><strong>${esc(block.date.split('-').reverse().join('/'))} · ${esc(block.start)}–${esc(block.end)}</strong><small>${esc(block.reason)}${block.date===today&&now>=block.start&&now<block.end?' · BLOQUEIO ATIVO':''}</small></div><button class="btn btn-outline btn-small" data-time-block-delete="${esc(block.id)}" type="button">Remover bloqueio</button></div>`).join('');
  return `<section class="calendar-panel time-block-panel"><div class="calendar-head"><div><span class="eyebrow dark-eyebrow">PAUSA PROGRAMADA</span><h2>Bloquear por horário</h2><p>Escolha uma data e um intervalo. Nesse período, ninguém consegue finalizar novos pedidos. Ao terminar, o site reabre automaticamente se ainda estiver no horário de funcionamento.</p></div></div><form id="time-block-form" class="special-date-form time-block-form"><label>Data<input name="date" type="date" value="${esc(today)}" required></label><label>Das<input name="start" type="time" value="${esc(now)}" required></label><label>Até<input name="end" type="time" value="${esc(state.data.settings.dinnerEnd||'23:00')}" required></label><label>Motivo (opcional)<input name="reason" maxlength="90" placeholder="Ex.: pausa na cozinha"></label><button class="btn btn-primary btn-small" type="submit">Bloquear horário</button></form><div class="time-block-list">${list||'<small>Nenhum horário bloqueado.</small>'}</div></section>`;
}
function renderSchedule(){const s=state.data.settings;return `${heading('CONTROLE AUTOMÁTICO','Horários','O site usa o horário local de Palmares, PE.') }<div class="notice-box green">Café da manhã de terça a domingo <strong>${esc(s.breakfastStart)}–${esc(s.breakfastEnd)}</strong>; feriados <strong>${esc(s.holidayBreakfastStart)}–${esc(s.holidayBreakfastEnd)}</strong>. Sushi e jantar de terça a domingo <strong>${esc(s.dinnerStart)}–${esc(s.dinnerEnd)}</strong>. Segundas ficam fechadas por padrão, mas você pode abrir uma data específica no calendário abaixo. Fora desses horários, o cardápio completo permanece disponível para consulta e o checkout fica indisponível.</div><form id="schedule-form" class="settings-grid"><div class="setting-card"><h3>Terça a domingo · café</h3><p>Horário padrão da manhã.</p><div class="admin-form"><div class="form-grid"><label>Início<input type="time" name="breakfastStart" value="${esc(s.breakfastStart)}"></label><label>Fim<input type="time" name="breakfastEnd" value="${esc(s.breakfastEnd)}"></label></div></div></div><div class="setting-card"><h3>Feriados · café</h3><p>Horário especial automático para feriados de terça a domingo.</p><div class="admin-form"><div class="form-grid"><label>Início<input type="time" name="holidayBreakfastStart" value="${esc(s.holidayBreakfastStart)}"></label><label>Fim<input type="time" name="holidayBreakfastEnd" value="${esc(s.holidayBreakfastEnd)}"></label></div></div></div><div class="setting-card"><h3>Noite · sushi & jantar</h3><p>O café sai do menu ao encerrar a manhã.</p><div class="admin-form"><div class="form-grid"><label>Início<input type="time" name="dinnerStart" value="${esc(s.dinnerStart)}"></label><label>Fim<input type="time" name="dinnerEnd" value="${esc(s.dinnerEnd)}"></label></div></div></div><div class="setting-card"><h3>Operação & entrega</h3><div class="admin-form"><p>Taxas por bairro. O valor escolhido pelo cliente entra no total do pedido.</p><div class="form-grid"><label>Santa Rosa, Santa Luzia, Santo Onofre, Coab 1 e 2, Centro (R$)<input name="deliveryFeeNear" type="number" min="0" step="0.01" value="${(Number(s.deliveryFeeNear)/100).toFixed(2)}"></label><label>Nova Palmares, Quilombo 1 e 2, Sierra, Nilton Carneiro (R$)<input name="deliveryFeeMiddle" type="number" min="0" step="0.01" value="${(Number(s.deliveryFeeMiddle)/100).toFixed(2)}"></label><label>Quilombo 3 (R$)<input name="deliveryFeeFar" type="number" min="0" step="0.01" value="${(Number(s.deliveryFeeFar)/100).toFixed(2)}"></label></div><label>Previsão de preparo (minutos)<input name="estimatedMinutes" type="number" min="1" value="${esc(s.estimatedMinutes)}"></label><label class="switch-row">Aceitar novos pedidos <input name="openOrders" type="checkbox" ${s.openOrders==='true'?'checked':''}></label></div></div><div class="setting-card"><h3>Liberação manual</h3><p>Abre ou fecha todos os dias até você voltar para automático. Para mudar somente uma data, use o calendário abaixo.</p><div class="admin-form"><label>Período ativo<select name="periodOverride"><option value="auto" ${s.periodOverride==='auto'?'selected':''}>Automático (recomendado)</option><option value="breakfast" ${s.periodOverride==='breakfast'?'selected':''}>Liberar café da manhã</option><option value="dinner" ${s.periodOverride==='dinner'?'selected':''}>Liberar sushi e jantar</option><option value="closed" ${s.periodOverride==='closed'?'selected':''}>Fechar pedidos</option></select></label></div></div><div><button class="btn btn-primary" type="submit">Salvar horários e operação <span>→</span></button></div></form>${renderCalendar()}`;}
function printJobTitle(job){
  if(job.kind==='teste')return `Teste de impressão · Exemplo da comanda · ${esc(job.receipt_width)} mm`;
  if(['conta_mesa','reimpressao_conta'].includes(job.kind))return `Conta da mesa ${String(job.table_number).padStart(2,'0')} · ${job.kind==='reimpressao_conta'?'Reimpressão':'Primeira via'}`;
  return `Pedido #${String(job.order_id).padStart(4,'0')} · ${esc(job.customer)} · ${job.kind==='reimpressao'?'Reimpressão':'Primeira via'}`;
}
function renderStationList(stations){
  if(!stations.length)return '<p>Nenhum computador registrado. Abra a Yume Estação no PC da cozinha, entre com a senha do painel e clique em “Buscar impressoras”.</p>';
  return stations.map(station=>{
    const status=station.online?'Conectado':'Offline';
    const lastSeen=station.lastSeen?'Última comunicação em '+date(station.lastSeen):'Sem horário registrado';
    const detail=station.online?station.printers.length+' impressora(s) detectada(s)':lastSeen;
    return `<div class="order-mini"><div class="order-mini-info"><strong>PC · ${esc(station.host)}</strong><small>${esc(detail)}</small></div><span class="status-pill ${station.online?'printed':'error'}">● ${status}</span></div>`;
  }).join('');
}
function renderPrinting(){
  const s=state.data.settings,jobs=state.data.jobs,cloud=!!state.data.cloudMode;
  const waiting=jobs.filter(j=>['pending','awaiting_printer'].includes(j.status)).length;
  const inventory=state.printerInventory||{printers:[],stations:[]};
  const printers=inventory.printers||[];
  const selected=s.printerName||'';
  const currentOnline=printers.includes(selected);
  const stations=inventory.stations||[];
  const stationOnline=stations.some(station=>station.online);
  return `${heading(cloud?'IMPRESSÃO ONLINE':'IMPRESSÃO LOCAL','Impressão','Comandas térmicas, fila persistente e reimpressão controlada.',`<button id="refresh-printers" class="btn btn-outline btn-small">Buscar impressoras ↻</button><button id="sample-receipt" class="btn btn-outline btn-small">Ver exemplo da comanda</button><button id="test-print" class="btn btn-outline btn-small">Testar impressão</button>`)}
    <div class="notice-box">Instale a <strong>Yume Estação</strong> no computador da cozinha e entre com a senha do painel. Ela detecta as impressoras do Windows e permanece na bandeja, sem exigir uma aba aberta. Escolha a impressora abaixo e salve. As comandas liberadas entram automaticamente na fila. O teste imprime apenas um exemplo, sem criar pedido ou pagamento.</div>
    <div class="settings-grid">
      <div class="setting-card"><h3>Impressora da cozinha</h3>
        ${cloud?(state.printerInventory?renderStationList(stations):'<p>Consultando computadores…</p>'):'<p>Impressoras instaladas neste computador.</p>'}
        <form id="printer-form" class="admin-form">
        <input type="hidden" name="printMode" value="windows">
        <label>Impressoras disponíveis no Windows<select name="printerName" id="printer-select" required><option value="">${stationOnline?'Selecione uma impressora':'Aguardando estação Windows'}</option>${printers.map(name=>`<option value="${esc(name)}" ${name===selected?'selected':''}>${esc(name)}</option>`).join('')}${selected&&!currentOnline?`<option value="${esc(selected)}" selected disabled>${esc(selected)} · desconectada</option>`:''}</select></label>
        <label>Largura do papel<select name="receiptWidth"><option value="80" ${s.receiptWidth==='80'?'selected':''}>80 mm · padrão</option><option value="58" ${s.receiptWidth==='58'?'selected':''}>58 mm · compacta</option></select></label>
        <button type="submit" class="btn btn-primary btn-small" ${printers.length?'':'disabled'}>Salvar impressora →</button>
      </form><p><small>Para a Elgin i7 Plus, use papel de 80 mm. ${cloud?'<a href="/estacao-web" target="_blank" rel="noopener">Usar estação no navegador ↗</a> (opcional; a aba precisa ficar aberta).':''}</small></p></div>
      <div class="setting-card"><h3>Estado da fila</h3><p><strong>${waiting} aguardando</strong> · ${jobs.filter(j=>j.status==='printed').length} enviados à estação · ${jobs.filter(j=>j.status==='error').length} exigem revisão</p><p>${jobs.filter(j=>j.status==='simulated').length} simulações de teste. Reimpressões preservam as vias anteriores no histórico.</p><div class="notice-box green">A prévia usa o mesmo conteúdo enviado à impressora. Comanda não fiscal, com número, itens, adicionais, observações e total.</div></div>
    </div>
    <div class="panel" style="margin-top:20px"><div class="panel-head"><h2>Histórico de impressão</h2></div><div class="panel-body printer-queue">${jobs.length?jobs.map(j=>`<div class="print-job"><div><strong>${printJobTitle(j)}</strong><small>${date(j.created_at)} · ${j.printer?esc(j.printer)+' · ':''}${j.attempts} tentativa(s)${j.error?' · '+esc(j.error):''}</small></div><span class="status-pill ${esc(j.status)}">${({awaiting_printer:'Aguardando impressora',pending:'Pendente',printing:'Enviando',printed:'Enviado',simulated:'Simulado',error:'Revisar erro'})[j.status]||esc(j.status)}</span>${j.status==='error'?`<button data-print-retry="${j.id}">Tentar novamente</button>`:''}</div>`).join(''):empty('Ainda não há impressões.')}</div></div>`;
}
function renderCoupons(){const cs=state.data.coupons;return `${heading('MAIS MOTIVOS PARA VOLTAR','Cupons','Crie ofertas simples para divulgar nas redes e estimular novos pedidos.',`<button class="btn btn-primary btn-small" id="new-coupon">+ Criar cupom</button>`)}<div class="notice-box green">O cupom <strong>YUME10</strong> já está disponível na demonstração: 10% de desconto.</div><div class="table-wrap"><table class="admin-table"><thead><tr><th>Código</th><th>Desconto</th><th>Status</th><th>Ação</th></tr></thead><tbody>${cs.map(c=>`<tr><td><strong>${esc(c.code)}</strong></td><td>${c.percent}%</td><td>${c.active?'<span class="status-pill printed">● Ativo</span>':'<span class="status-pill simulated">● Inativo</span>'}</td><td><button data-edit-coupon="${esc(c.code)}" class="btn btn-outline btn-small">Editar</button></td></tr>`).join('')}</tbody></table></div>`;}
function renderRevenue(){
  const report=state.revenueData,periodKey=state.revenuePeriod,period=report?.[periodKey],dateValue=state.revenueDate||state.data.localDate;
  const dateLabel=day=>new Date(`${day}T12:00:00Z`).toLocaleDateString('pt-BR',{timeZone:'UTC'});
  const options=[['day','Diário'],['week','Semanal'],['month','Mensal']];
  const toolbar=`<div class="revenue-controls"><div class="revenue-tabs">${options.map(([key,label])=>`<button type="button" data-revenue-period="${key}" class="${periodKey===key?'active':''}" aria-pressed="${periodKey===key}">${label}</button>`).join('')}</div><div class="revenue-date"><label for="revenue-date">Data de referência</label><input id="revenue-date" type="date" value="${esc(dateValue)}" max="${esc(state.data.localDate)}"><button type="button" id="revenue-refresh">Atualizar ↻</button></div></div>`;
  if(!report)return `${heading('RESULTADOS DA YUME','Faturamento','Consulte os recebimentos por dia, semana ou mês.')}${toolbar}<div class="panel">${empty('Carregando faturamento…')}</div>`;
  const max=Math.max(1,...period.slots.map(slot=>slot.amount));
  const range=periodKey==='day'?dateLabel(period.start):`${dateLabel(period.start)} a ${dateLabel(period.end)}`;
  const sourceLabel={online:'Online · InfinitePay',presencial:'Mesas presenciais',dinheiro:'Dinheiro na entrega/retirada'};
  return `${heading('RESULTADOS DA YUME','Faturamento','Recebimentos confirmados e contas de mesa pagas, conforme a data de pagamento.')}${toolbar}<div class="revenue-period-cards">${options.map(([key,label])=>`<button type="button" class="revenue-period-card ${periodKey===key?'active':''}" data-revenue-period="${key}"><small>${label}</small><strong>${money(report[key].total)}</strong><span>${report[key].count} recebimento(s)</span></button>`).join('')}</div><div class="revenue-summary"><div class="panel"><div class="panel-head"><h2>${options.find(([key])=>key===periodKey)[1]} · ${range}</h2></div><div class="panel-body"><div class="revenue-total">${money(period.total)}</div><p>${period.count} recebimento(s) · valor médio ${money(period.count?Math.round(period.total/period.count):0)}</p><div class="revenue-source-list">${Object.entries(sourceLabel).map(([key,label])=>`<div><span>${label}</span><strong>${money(period.totals[key])}</strong></div>`).join('')}</div></div></div><div class="panel"><div class="panel-head"><h2>${periodKey==='day'?'Por hora':'Por dia'}</h2></div><div class="panel-body"><div class="revenue-bars" role="img" aria-label="Faturamento ${periodKey==='day'?'por hora':'por dia'}">${period.slots.map(slot=>`<div class="revenue-bar"><div class="revenue-bar-track"><span style="height:${slot.amount?Math.max(6,Math.round(slot.amount/max*100)):0}%" title="${esc(slot.label)} · ${money(slot.amount)}"></span></div><small>${esc(slot.label)}</small></div>`).join('')}</div></div></div></div><div class="panel"><div class="panel-head"><h2>Recebimentos do período</h2><span>${period.entries.length} registro(s)</span></div><div class="table-wrap"><table class="admin-table"><thead><tr><th>Data</th><th>Pedido / mesa</th><th>Cliente</th><th>Origem</th><th>Forma</th><th>Valor</th></tr></thead><tbody>${period.entries.map(entry=>`<tr><td>${date(entry.occurredAt)}</td><td><strong>${esc(entry.code)}</strong></td><td>${esc(entry.customer||'—')}</td><td>${esc(sourceLabel[entry.source])}</td><td>${esc(entry.method)}</td><td><strong>${money(entry.amount)}</strong></td></tr>`).join('')}</tbody></table>${period.entries.length?'':empty('Nenhum recebimento registrado neste período.')}</div></div><div class="notice-box">Dinheiro na entrega ou retirada entra quando o pedido é marcado como entregue ou retirado. Pagamentos de teste e pedidos aguardando pagamento não entram no faturamento. Estornos não são conciliados automaticamente.</div>`;
}
function renderReports(){const orders=state.data.orders.filter(o=>!['cancelled','awaiting_payment'].includes(o.status));const rank=new Map();const periods={breakfast:{orders:0,revenue:0},dinner:{orders:0,revenue:0}};for(const o of orders){periods[o.period].orders++;periods[o.period].revenue+=o.total;for(const i of o.items)rank.set(i.name,(rank.get(i.name)||0)+i.qty);}const top=[...rank.entries()].sort((a,b)=>b[1]-a[1]).slice(0,7),max=top[0]?.[1]||1;return `${heading('NÚMEROS QUE CONTAM HISTÓRIAS','Relatórios','Uma visão clara dos pedidos registrados nesta demonstração.',`<a class="btn btn-outline btn-small" href="/api/admin/export">Exportar pedidos CSV ↓</a>`)}<div class="metric-grid"><div class="metric"><small>Pedidos registrados</small><strong>${orders.length}</strong></div><div class="metric"><small>Vendas registradas</small><strong>${money(orders.reduce((n,o)=>n+o.total,0))}</strong></div><div class="metric"><small>Manhã</small><strong>${periods.breakfast.orders}</strong><span>${money(periods.breakfast.revenue)}</span></div><div class="metric"><small>Noite</small><strong>${periods.dinner.orders}</strong><span>${money(periods.dinner.revenue)}</span></div></div><div class="admin-grid"><div class="panel"><div class="panel-head"><h2>Produtos mais pedidos</h2></div><div class="panel-body report-bars">${top.length?top.map(([name,n])=>`<div class="report-bar"><div><strong>${esc(name)}</strong><span>${n} unidade(s)</span></div><div class="report-track"><div class="report-fill" data-width="${Math.round(n/max*100)}%"></div></div></div>`).join(''):empty('As preferências aparecerão depois do primeiro pedido.')}</div></div><div class="panel"><div class="panel-head"><h2>Leitura rápida</h2></div><div class="panel-body"><p class="mini-chart">Use os dados para ajustar destaque de produtos, horários, combos e campanhas. Este relatório usa os pedidos registrados nesta demonstração.</p><div class="order-mini"><div class="order-icon">☀</div><div class="order-mini-info"><strong>Café da manhã</strong><small>${periods.breakfast.orders} pedidos · ${money(periods.breakfast.revenue)}</small></div></div><div class="order-mini"><div class="order-icon">☾</div><div class="order-mini-info"><strong>Sushi & jantar</strong><small>${periods.dinner.orders} pedidos · ${money(periods.dinner.revenue)}</small></div></div></div></div></div>`;}
function renderPayments(){
  const orders=state.data.orders.filter(o=>o.status!=='cancelled');
  const online=orders.filter(o=>['InfinitePay','InfinitePay Demo'].includes(o.payment));
  const paid=online.filter(o=>['paid','demo_paid'].includes(o.payment_status));
  const pending=online.filter(o=>!['paid','demo_paid'].includes(o.payment_status));
  const delivery=orders.filter(o=>o.fulfillment!=='table'&&!['InfinitePay','InfinitePay Demo'].includes(o.payment));
  const tableSessions=new Map([...(state.data.tableHistory||[]),...(state.data.tables||[]).map(table=>table.session).filter(Boolean)].map(session=>[Number(session.id),session]));
  const tablePaid=(state.data.tableHistory||[]).reduce((sum,session)=>sum+Number(session.total),0);
  const configured=state.data.payment?.infinitePayConfigured;
  const checkoutError=state.data.payment?.lastCheckoutError;
  const emailConfigured=state.data.payment?.ownerEmailConfigured;
  const emailSummary=state.data.payment?.ownerEmailSummary||{};
  const paymentLabel=o=>o.fulfillment==='table'?({open:'Conta aberta',billing:'Aguardando acerto',paid:'Pago'})[tableSessions.get(Number(o.table_session_id))?.status]||'Consulte Mesas':o.payment_status==='paid'?'Confirmado':o.payment_status==='demo_paid'?'Simulado e confirmado':o.payment_status==='pending'||o.payment_status==='demo_pending'?'Aguardando':'Dinheiro a receber';
  const paymentClass=o=>o.fulfillment==='table'?tableSessions.get(Number(o.table_session_id))?.status==='paid'?'printed':'awaiting_printer':o.payment_status==='paid'?'printed':o.payment_status==='demo_paid'?'simulated':o.payment_status==='pending'||o.payment_status==='demo_pending'?'awaiting_printer':'received';
  return `${heading('CONTROLE FINANCEIRO','Pagamentos','Consulte o meio de pagamento e a situação de cada pedido.')}
    <form id="infinitepay-form" class="setting-card admin-form"><h3>InfinitePay</h3><p>Conta que receberá os pagamentos do checkout.</p><label>InfiniteTag<input name="infinitePayHandle" value="${esc(state.data.settings.infinitePayHandle||'')}" placeholder="eudes-junior12" required></label><button class="btn btn-primary btn-small" type="submit">Salvar InfiniteTag</button></form>
    <div class="notice-box ${configured&&!checkoutError?'green':''}">${configured?'Chave da InfinitePay presente no servidor. Confirme uma criação de link e um pagamento real antes de considerar o checkout liberado. A cozinha só recebe a comanda após a confirmação verificada.':'InfiniteTag definida. Para ativar cobrança online e confirmação segura, habilite o Checkout Integrado no app InfinitePay e cadastre INFINITEPAY_API_KEY nas variáveis de produção da Vercel.'}</div>
    ${checkoutError?`<div class="notice-box"><strong>Checkout ainda indisponível no pedido #${String(checkoutError.order_id).padStart(4,'0')}:</strong> ${esc(checkoutError.detail)}. Verifique no app da InfinitePay se o Checkout Integrado está habilitado e se a API Key de produção pertence à conta correta. O pedido continua aguardando pagamento.</div>`:''}
    <div class="notice-box ${emailConfigured?'green':''}"><strong>Avisos por e-mail:</strong> ${emailConfigured?'chave Resend cadastrada; teste o envio':'aguardando RESEND_API_KEY na Vercel'}. Destino: ${esc(state.data.payment?.ownerEmailRecipient||'controledevendasyume@gmail.com')}. ${Number(emailSummary.pending||0)} pendente(s) · ${Number(emailSummary.sent||0)} enviado(s). <button id="test-owner-email" class="btn btn-outline btn-small" type="button" ${emailConfigured?'':'disabled'}>Testar e-mail</button><br>As vendas confirmadas enviam resumo; o comprovante da InfinitePay segue por link quando a operadora o fornecer.</div>
    <div class="metric-grid"><div class="metric"><small>Online confirmado</small><strong>${money(paid.reduce((n,o)=>n+o.total,0))}</strong><span>${paid.length} pedido(s), incluindo simulações</span></div><div class="metric"><small>Online pendente</small><strong>${money(pending.reduce((n,o)=>n+o.total,0))}</strong><span>${pending.length} pedido(s)</span></div><div class="metric"><small>Na entrega</small><strong>${money(delivery.reduce((n,o)=>n+o.total,0))}</strong><span>${delivery.length} pedido(s) a cobrar</span></div><div class="metric"><small>Mesas recebidas</small><strong>${money(tablePaid)}</strong><span>Últimas ${(state.data.tableHistory||[]).length} contas pagas</span></div></div>
    <div class="panel"><div class="panel-head"><h2>Histórico de pagamentos</h2></div><div class="table-wrap"><table class="admin-table"><thead><tr><th>Pedido</th><th>Cliente</th><th>Data</th><th>Método</th><th>Situação</th><th>Valor</th><th>Ações</th></tr></thead><tbody>${orders.map(o=>`<tr><td><strong>${o.code}</strong></td><td>${esc(o.customer)}</td><td>${date(o.created_at)}</td><td>${esc(o.payment)}</td><td><span class="status-pill ${paymentClass(o)}">${paymentLabel(o)}</span></td><td><strong>${money(o.total)}</strong></td><td><div class="table-actions"><button data-order="${o.id}">Detalhes</button><button data-receipt="${o.id}">Comanda</button></div></td></tr>`).join('')}</tbody></table>${orders.length?'':empty('Nenhum pagamento registrado.')}</div></div>
    <div class="notice-box green">As mesas são pagas ao fechar a conta com a equipe; registre o recebimento em Mesas presenciais. Pagamento online de entrega e retirada aparece para clientes quando a integração estiver pronta.</div>`;
}
function renderFiscal(){return `${heading('DOCUMENTOS & COMANDAS','Fiscal','Diferencie a comanda interna da emissão de nota fiscal eletrônica.') }<div class="notice-box">A emissão fiscal real exige integração com um emissor, credenciamento do estabelecimento, certificado digital e configuração tributária. Esta demonstração não emite documentos com validade fiscal.</div><div class="fiscal-cards"><div class="fiscal-card"><div class="symbol">▤</div><h3>Comanda não fiscal</h3><p>Pronta para a operação local. Cada pedido gera uma comanda interna com itens, observações, cliente e total, além da possibilidade de reimprimir.</p><ul><li>Impressão automática pela estação local</li><li>Histórico e tentativas registrados</li><li>Prévia de comanda em cada pedido</li></ul><span class="status-pill printed">● Disponível na demo</span></div><div class="fiscal-card"><div class="symbol">▧</div><h3>NFC-e / DANFE</h3><p>Módulo previsto para integrar um emissor fiscal adequado ao estado e à empresa. A emissão e autorização são etapas distintas da impressão do DANFE.</p><ul><li>Credenciamento e CSC</li><li>Certificado digital e dados tributários</li><li>Integração, homologação e contingência</li></ul><span class="status-pill simulated">● Aguardando dados fiscais</span></div></div><div class="panel" style="margin-top:19px"><div class="panel-head"><h2>Para ativar a emissão real</h2></div><div class="panel-body"><p class="mini-chart">São necessários CNPJ, inscrição estadual, UF, regime tributário, certificado, CSC e provedor fiscal definido com o contador. O documento fiscal só será apresentado como emitido após autorização do fisco.</p></div></div>`;}
function renderMonthlyReminder(){
  const rule='O vencimento é sempre no dia 1. Você pode pagar até o fim desse dia pelo painel.';
  const invoice=state.monthlyData?.invoices?.find(row=>row.status==='pending');
  if(!invoice)return '';
  const due=invoice.due_on;
  const daysLeft=(Date.parse(due)-Date.parse(state.data.localDate))/86400000;
  if(!(daysLeft>=0&&daysLeft<=3))return '';
  const formatted=due.split('-').reverse().join('/');
  const title=daysLeft===0?`Vence hoje (${formatted}): mensalidade de ${money(invoice.amount)}`:`Próxima mensalidade: ${money(invoice.amount)} em ${formatted}`;
  return `<aside class="monthly-reminder" aria-label="Aviso de mensalidade"><div><strong>${esc(title)}</strong><p>${rule}</p></div><button class="btn btn-small" type="button" data-view="monthly">Ver mensalidades →</button></aside>`;
}
function renderMonthly(){
  const data=state.monthlyData;
  if(!data)return `${heading('SERVIÇO DO SITE','Mensalidades','Acompanhe as 12 mensalidades do contrato.')}${empty('Carregando mensalidades…')}`;
  const invoices=data.invoices||[],paid=invoices.filter(row=>row.status!=='pending'),pending=invoices.filter(row=>row.status==='pending');
  const monthName=month=>{const label=new Date(`${month}-01T12:00:00Z`).toLocaleDateString('pt-BR',{timeZone:'UTC',month:'long',year:'numeric'});return label[0].toLocaleUpperCase('pt-BR')+label.slice(1);};
  return `${heading('SERVIÇO DO SITE','Mensalidades','12 mensalidades de R$ 130,00. A primeira, de 01/11/2026, foi paga por fora.',`<button class="btn btn-outline btn-small" id="refresh-monthly" type="button">Atualizar situação</button>`)}
    <div class="metric-grid"><div class="metric"><small>Contrato</small><strong>${money(invoices.reduce((sum,row)=>sum+Number(row.amount),0))}</strong><span>12 parcelas de R$ 130,00</span></div><div class="metric"><small>Já pagas</small><strong>${paid.length} / 12</strong><span>Inclui o primeiro pagamento por fora</span></div><div class="metric"><small>Em aberto</small><strong>${money(pending.reduce((sum,row)=>sum+Number(row.amount),0))}</strong><span>${pending.length} mensalidade(s)</span></div></div>
    <div class="notice-box green">Estas mensalidades são do serviço do site e não entram no faturamento do restaurante. Os pagamentos futuros serão direcionados à InfiniteTag <strong>$${esc(data.handle)}</strong>. A cobrança dos pedidos dos clientes continua separada.</div>
    ${data.configured?'':`<div class="notice-box">Pagamento online das mensalidades em preparação. Cadastre <strong>YUME_BILLING_INFINITEPAY_API_KEY</strong>, da conta $${esc(data.handle)}, nas variáveis do servidor. A chave dos pedidos da Yume permanece exclusiva do restaurante.</div>`}
    <div class="monthly-grid">${invoices.map((row,index)=>`<article class="monthly-card ${row.status!=='pending'?'monthly-paid':''}"><div class="monthly-card-top"><span>PARCELA ${String(index+1).padStart(2,'0')} / 12</span><span class="status-pill ${row.status==='pending'?'awaiting_printer':'printed'}">${row.status==='paid_external'?'● Pago por fora':row.status==='paid_online'?'● Pago online':'● Em aberto'}</span></div><h2>${esc(monthName(row.month))}</h2><div class="monthly-price">${money(row.amount)}</div><p>Vencimento: ${row.due_on.slice(8,10)}/${row.due_on.slice(5,7)}/${row.due_on.slice(0,4)}${row.paid_at?` · Pago em ${esc(new Date(row.paid_at).toLocaleDateString('pt-BR'))}`:''}</p>${row.status==='pending'?`<button class="btn btn-primary btn-small" data-monthly-pay="${esc(row.month)}" type="button" ${data.configured?'':'disabled'}>Pagar com InfinitePay →</button>`:'<span class="monthly-settled">Mensalidade quitada</span>'}</article>`).join('')}</div>`;
}
function renderView(animate=true,onlyIfChanged=false){
  if(!state.data)return;
  $('#crumb').textContent=labels[state.view];
  document.querySelectorAll('#admin-nav button').forEach(b=>b.classList.toggle('active',b.dataset.view===state.view));
  const render={overview:renderOverview,orders_online:renderOrders,orders_in_person:renderOrders,orders_archive:renderArchive,tables:renderTables,products:renderProducts,combos:renderCombos,schedule:()=>renderSchedule()+renderTimeBlocks(),printing:renderPrinting,revenue:renderRevenue,coupons:renderCoupons,reports:renderReports,payments:renderPayments,fiscal:renderFiscal,monthly:renderMonthly}[state.view];
  const markup=(state.view==='overview'?renderMonthlyReminder():'')+render();
  if(onlyIfChanged&&state.lastView===state.view&&state.lastMarkup===markup)return;
  $('#admin-content').innerHTML=markup;
  updateAdminCountdown();
  state.lastMarkup=markup;
  state.lastView=state.view;
  const operationClock=$('#operation-clock');if(operationClock)operationClock.textContent=`Horário de São Paulo · ${state.data.localTime}`;
  const syncClock=$('#order-sync-time');if(syncClock)syncClock.textContent=`Sincronizado às ${state.data.localTime}`;
  if(animate&&window.gsap){
    gsap.fromTo('#admin-content > *',{opacity:0,y:10},{opacity:1,y:0,duration:.35,stagger:.035,ease:'power2.out'});
    if(state.view==='reports')gsap.to('.report-fill',{width:(i,el)=>el.dataset.width,duration:.8,stagger:.06,ease:'power2.out'});
  }else if(state.view==='reports'){
    document.querySelectorAll('.report-fill').forEach(el=>el.style.width=el.dataset.width);
  }
}
function updateAdminCountdown(){
  if(!state.data)return;
  document.querySelectorAll('.order-board-card[data-order-id]').forEach(card=>{
    const order=state.data.todayOrders.find(item=>item.id===Number(card.dataset.orderId));
    const clock=card.querySelector('.delivery-countdown');
    if(order?.status!=='on_the_way'||!order.dispatched_at||!clock)return;
    const remaining=Math.max(0,Math.ceil((Date.parse(order.dispatched_at)+180000-Date.now())/1000));
    clock.textContent=remaining?`Conclusão automática em ${String(Math.floor(remaining/60)).padStart(2,'0')}:${String(remaining%60).padStart(2,'0')}`:'Concluindo entrega automaticamente…';
  });
}
setInterval(updateAdminCountdown,1000);
async function loadRevenue(showToast=true){
  if(!state.data)return;
  const date=state.revenueDate||state.data.localDate;
  try{state.revenueData=await api(`/api/admin/revenue?date=${encodeURIComponent(date)}`);state.revenueDate=date;state.revenueLoadedAt=Date.now();if(state.view==='revenue')renderView(false);}
  catch(error){if(showToast)toast(error.message);}
}
async function loadMonthly(showToast=true){try{state.monthlyData=await api('/api/admin/monthly');if(state.view==='monthly'||state.view==='overview')renderView(false,true);}catch(error){if(showToast)toast(error.message);}}
async function loadMonthlyOnEntry(){
  const url=new URL(location.href),month=url.searchParams.get('mensalidade');
  if(!/^\d{4}-\d{2}$/.test(month||''))return loadMonthly(false);
  state.view='monthly';
  await loadMonthly(false);
  const transaction=url.searchParams.get('transaction_nsu'),slug=url.searchParams.get('slug');
  if(transaction&&slug){
    try{
      const result=await api(`/api/admin/monthly/${month}/verify`,{method:'POST',body:JSON.stringify({transaction_nsu:transaction,slug})});
      await loadMonthly(false);
      toast(result.paid?'Mensalidade confirmada pela InfinitePay.':'A mensalidade ainda não foi confirmada pela operadora.');
    }catch(error){toast(error.message);}
  }else toast('Confira a situação da mensalidade; a confirmação pode levar alguns instantes.');
  for(const key of ['mensalidade','transaction_nsu','slug'])url.searchParams.delete(key);
  history.replaceState({},'',url.pathname+url.search+url.hash);
}
function setView(v){state.view=v;renderView();if(v==='printing')listPrinters(false);if(v==='revenue')loadRevenue();if(v==='monthly')loadMonthly();$('.admin-sidebar').classList.remove('open');window.scrollTo({top:0,behavior:'smooth'});if(state.data)startPolling();const staticViews=['products','combos','schedule','coupons','fiscal','monthly'];(staticViews.includes(v)?refresh(true,false):refreshLive(true)).catch(error=>toast(error.message));}
function modal(html){$('#admin-modal').innerHTML=html;$('#admin-modal-backdrop').classList.toggle('table-manager-open',html.includes('class="table-manager"'));$('#admin-modal-backdrop').classList.remove('hidden');if(window.gsap)gsap.fromTo('#admin-modal',{opacity:0,y:18},{opacity:1,y:0,duration:.25});}
function closeModal(){$('#admin-modal-backdrop').classList.add('hidden')}
function orderModal(id){
  const o=[...(state.data.todayOrders||[]),...(state.data.archiveOrders||[]),...state.data.orders].find(x=>x.id===Number(id));if(!o)return;
  const next=nextOrderStep(o);
  modal(`<div class="modal-title"><h2>Pedido ${o.code}</h2><button class="icon-close" data-modal-close>×</button></div><p class="mini-chart">${o.fulfillment==='table'?'Pedido presencial':'Pedido online'} · ${date(o.created_at)} · ${o.period==='breakfast'?'Café da manhã':'Sushi & jantar'}</p><div class="settings-grid" style="gap:8px"><div><strong style="font-size:11px">${esc(o.customer)}</strong><p class="mini-chart">${esc(o.phone)} · ${fulfillmentLabel(o)}<br>${o.fulfillment==='delivery'?[o.neighborhood,o.address].filter(Boolean).map(esc).join(' · '):''}<br>${esc(o.reference)}</p></div><div><strong style="font-size:11px">Pagamento</strong><p class="mini-chart">${esc(o.payment)} · ${esc(o.payment_status||'')}<br>Cupom: ${esc(o.coupon||'—')}</p></div></div><div class="panel"><div class="panel-head"><h2>Itens do pedido</h2></div><div class="panel-body">${orderItems(o)}<div class="summary-line total"><span>Total</span><strong>${money(o.total)}</strong></div></div></div><p class="mini-chart">Observação geral: ${esc(o.notes||'—')}</p><div class="notice-box green">Cozinha: <strong>${kitchenLabel(o.kitchen)}</strong>. A comanda entra na fila automaticamente quando o pedido é liberado.</div><div class="admin-form"><label>Andamento atual<strong>${statusPill(o.status,o.fulfillment)}</strong></label><div class="admin-heading-actions">${next?`<button class="btn btn-primary btn-small" data-advance="${o.id}" data-status="${next[0]}">${next[1]} →</button>`:''}${o.status!=='awaiting_payment'?`<button class="btn btn-outline btn-small" type="button" data-reprint="${o.id}">Reimprimir</button>`:''}<button class="btn btn-outline btn-small" type="button" data-receipt="${o.id}">Ver comanda</button>${!['delivered','cancelled'].includes(o.status)?`<button class="btn btn-outline btn-small" type="button" data-cancel-order="${o.id}">Cancelar pedido</button>`:''}</div></div>`);
  if(whatsAppButton(o))$('#admin-modal .admin-heading-actions')?.insertAdjacentHTML('afterbegin',whatsAppButton(o));
}
async function prepareProductPhoto(file){
  if(!file.type.startsWith('image/'))throw new Error('Escolha uma foto do produto.');
  if(file.size>15_000_000)throw new Error('A foto original deve ter até 15 MB.');
  const source=URL.createObjectURL(file),image=new Image();
  try{await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new Error('Não foi possível abrir esta imagem.'));image.src=source;});}
  finally{URL.revokeObjectURL(source);}
  for(const limit of [1400,1200,1000,800]){
    const scale=Math.min(1,limit/Math.max(image.naturalWidth,image.naturalHeight));
    const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
    const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(image,0,0,canvas.width,canvas.height);
    for(const quality of [.84,.68,.52]){const dataUrl=canvas.toDataURL('image/jpeg',quality);if(dataUrl.length<800_000)return dataUrl;}
  }
  throw new Error('A foto ainda está grande demais. Escolha uma imagem menor.');
}
async function editProductPhoto(file,product){
  if(!file.type.startsWith('image/'))throw new Error('Escolha uma foto do produto.');
  if(file.size>15_000_000)throw new Error('A foto original deve ter até 15 MB.');
  const source=URL.createObjectURL(file),image=new Image();
  try{await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new Error('Não foi possível abrir esta imagem.'));image.src=source;});}
  finally{URL.revokeObjectURL(source);}
  return new Promise(resolve=>{
    const overlay=document.createElement('div');
    overlay.className='photo-editor-backdrop';
    overlay.innerHTML=`<div class="photo-editor" role="dialog" aria-modal="true" aria-labelledby="photo-editor-title">
      <div class="photo-editor-head"><div><span class="eyebrow dark-eyebrow">CARDÁPIO YUME</span><h2 id="photo-editor-title">Ajustar foto</h2><p>Arraste a imagem para enquadrar. Confira como aparecerá no PC e no celular antes de enviar.</p></div><button type="button" class="icon-close" data-photo-cancel aria-label="Cancelar ajuste">×</button></div>
      <div class="photo-editor-grid"><div class="photo-editor-work"><div class="photo-editor-stage"><canvas id="photo-crop-canvas" aria-label="Área de enquadramento da foto"></canvas></div><div class="photo-editor-controls">
        <label>Formato da foto<select id="photo-crop-ratio"><option value="1.333333">Horizontal · 4:3</option><option value="1">Quadrado · 1:1</option><option value="1.5">Horizontal · 3:2</option><option value="0.8">Vertical · 4:5</option></select></label>
        <label>Zoom <output id="photo-crop-zoom-value">100%</output><input id="photo-crop-zoom" type="range" min="100" max="250" value="100"></label>
        <label>Posição horizontal<input id="photo-crop-x" type="range" min="0" max="100" value="50"></label>
        <label>Altura / posição vertical<input id="photo-crop-y" type="range" min="0" max="100" value="50"></label>
      </div><button type="button" class="photo-editor-reset" id="photo-crop-reset">Restaurar enquadramento</button></div>
      <div class="photo-editor-previews"><strong>Prévia no cardápio</strong><div class="photo-editor-preview"><small>PC</small><div class="photo-preview-desktop"><img alt="Prévia da foto no cardápio para PC"><div><span>${esc(product.category||'Categoria')}</span><strong>${esc(product.name||'Nome do produto')}</strong><p>${esc(product.description||'Descrição do produto')}</p><b>${product.price||'R$ 0,00'}</b></div></div></div><div class="photo-editor-preview"><small>CELULAR</small><div class="photo-preview-mobile"><div><strong>${esc(product.name||'Nome do produto')}</strong><p>${esc(product.description||'Descrição do produto')}</p><b>${product.price||'R$ 0,00'}</b></div><img alt="Prévia da foto no cardápio para celular"></div></div><p>O mesmo arquivo será usado nos dois formatos. As prévias mostram o recorte aplicado pelo cardápio.</p></div></div>
      <div class="photo-editor-actions"><button type="button" class="btn btn-outline btn-small" data-photo-cancel>Cancelar</button><button type="button" class="btn btn-primary btn-small" id="photo-crop-apply">Usar esta foto →</button></div>
    </div>`;
    document.body.appendChild(overlay);
    const stage=overlay.querySelector('#photo-crop-canvas'),ratioInput=overlay.querySelector('#photo-crop-ratio'),zoomInput=overlay.querySelector('#photo-crop-zoom'),xInput=overlay.querySelector('#photo-crop-x'),yInput=overlay.querySelector('#photo-crop-y');
    const previewImages=overlay.querySelectorAll('.photo-editor-preview img');
    const bounds=()=>{const ratio=Number(ratioInput.value),zoom=Number(zoomInput.value)/100,width=image.naturalWidth,height=image.naturalHeight,baseWidth=Math.min(width,height*ratio),baseHeight=baseWidth/ratio,cropWidth=baseWidth/zoom,cropHeight=baseHeight/zoom,maxX=width-cropWidth,maxY=height-cropHeight;return {x:maxX*Number(xInput.value)/100,y:maxY*Number(yInput.value)/100,width:cropWidth,height:cropHeight,maxX,maxY};};
    const draw=()=>{const ratio=Number(ratioInput.value),crop=bounds();stage.width=680;stage.height=Math.round(680/ratio);const context=stage.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,stage.width,stage.height);context.drawImage(image,crop.x,crop.y,crop.width,crop.height,0,0,stage.width,stage.height);const preview=stage.toDataURL('image/jpeg',.78);previewImages.forEach(item=>item.src=preview);overlay.querySelector('#photo-crop-zoom-value').value=`${zoomInput.value}%`;};
    const finish=value=>{window.removeEventListener('keydown',onKeydown,true);overlay.remove();resolve(value);};
    const onKeydown=event=>{if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();finish(null);}};
    window.addEventListener('keydown',onKeydown,true);
    overlay.querySelectorAll('[data-photo-cancel]').forEach(button=>button.onclick=()=>finish(null));
    overlay.onclick=event=>{if(event.target===overlay)finish(null);};
    [ratioInput,zoomInput,xInput,yInput].forEach(input=>input.addEventListener('input',draw));
    overlay.querySelector('#photo-crop-reset').onclick=()=>{ratioInput.value='1.333333';zoomInput.value='100';xInput.value='50';yInput.value='50';draw();};
    let drag=null;
    stage.onpointerdown=event=>{drag={x:event.clientX,y:event.clientY,startX:Number(xInput.value),startY:Number(yInput.value)};stage.setPointerCapture(event.pointerId);};
    stage.onpointermove=event=>{if(!drag)return;const crop=bounds(),rect=stage.getBoundingClientRect();if(crop.maxX)xInput.value=String(Math.max(0,Math.min(100,drag.startX-(event.clientX-drag.x)*crop.width/rect.width/crop.maxX*100)));if(crop.maxY)yInput.value=String(Math.max(0,Math.min(100,drag.startY-(event.clientY-drag.y)*crop.height/rect.height/crop.maxY*100)));draw();};
    stage.onpointerup=stage.onpointercancel=()=>{drag=null;};
    overlay.querySelector('#photo-crop-apply').onclick=()=>{const crop=bounds(),output=document.createElement('canvas'),scale=Math.min(1,1400/Math.max(crop.width,crop.height));output.width=Math.max(1,Math.round(crop.width*scale));output.height=Math.max(1,Math.round(crop.height*scale));const context=output.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,output.width,output.height);context.drawImage(image,crop.x,crop.y,crop.width,crop.height,0,0,output.width,output.height);output.toBlob(blob=>{if(blob)finish(blob);else toast('Não foi possível preparar a foto. Tente outra imagem.');},'image/jpeg',.9);};
    draw();overlay.querySelector('[data-photo-cancel]').focus();
  });
}
function productModal(id){
  const p=state.data.products.find(x=>x.id===Number(id))||{name:'',description:'',price:0,category:'',period:'dinner',image:'',badge:'',popular:false,active:true,extras:[],images:[]};
  const requiredOptions=p.extras.filter(extra=>extra.requiredGroup);
  const requiredGroup=requiredOptions[0]?.requiredGroup||'';
  let photos=[...new Set([p.image,...(p.images||[])].filter(Boolean))].slice(0,5);
  modal(`<div class="modal-title"><h2>${id?'Editar produto':'Novo produto'}</h2><button class="icon-close" data-modal-close>×</button></div>
    <form id="product-form" class="admin-form">
      <div class="form-grid"><label>Nome<input name="name" required value="${esc(p.name)}"></label><label>Preço (R$)<input name="price" type="number" min="0" step="0.01" required value="${(p.price/100).toFixed(2)}"></label></div>
      <label>Descrição<textarea name="description" required>${esc(p.description)}</textarea></label>
      <div class="form-grid"><label>Período<select name="period"><option value="breakfast" ${p.period==='breakfast'?'selected':''}>Manhã</option><option value="dinner" ${p.period==='dinner'?'selected':''}>Noite</option><option value="both" ${p.period==='both'?'selected':''}>Ambos</option></select></label><label>Categoria<input name="category" required value="${esc(p.category)}"></label></div>
      <div class="product-photo-manager"><strong>Fotos do produto</strong><p>Escolha uma foto nova ou toque em “Ajustar” numa foto existente. Defina recorte, zoom e altura, com prévia para PC e celular. A primeira é a imagem principal; até 5 fotos por produto.</p><div id="product-photo-list" class="product-photo-list"></div><label class="product-upload-button">+ Escolher e ajustar fotos<input id="product-photo-upload" type="file" accept="image/*" multiple></label><small id="product-upload-status">JPG, PNG e fotos do celular. Os ajustes só entram no cardápio quando você salvar o produto.</small><input name="image" type="hidden"><input name="images" type="hidden"></div>
      <label>Selo de destaque<input name="badge" value="${esc(p.badge)}" placeholder="Ex.: Mais pedido"></label>
      <div class="required-options-editor"><strong>Escolha obrigatória</strong><p>Use quando o cliente precisar escolher exatamente uma opção, como o sabor de um suco. Deixe vazio para não exigir escolha.</p><div class="form-grid"><label>Nome da escolha<input name="requiredGroup" maxlength="60" value="${esc(requiredGroup)}" placeholder="Ex.: Sabor do suco"></label><label>Opções (uma por linha: Nome | preço em R$)<textarea name="requiredChoices" placeholder="Maracujá | 0,00&#10;Goiaba | 0,00&#10;Acerola | 0,00">${esc(requiredOptions.map(x=>`${x.name} | ${(x.price/100).toFixed(2)}`).join('\n'))}</textarea></label></div></div>
      <label>Adicionais opcionais (um por linha: Nome | preço em R$)<textarea name="extras" placeholder="Shoyu extra | 3,00">${esc(p.extras.filter(x=>!x.requiredGroup).map(x=>`${x.name} | ${(x.price/100).toFixed(2)}`).join('\n'))}</textarea></label>
      <div class="form-grid"><label class="switch-row">Em destaque <input name="popular" type="checkbox" ${p.popular?'checked':''}></label><label class="switch-row">Produto ativo <input name="active" type="checkbox" ${p.active?'checked':''}></label><label class="switch-row">Valor sob consulta <input name="quoteOnly" type="checkbox" ${p.quoteOnly?'checked':''}></label></div>
      <div class="product-modal-actions"><button class="btn btn-primary" type="submit">Salvar produto →</button>${id?`<button class="btn btn-outline" type="button" data-toggle-product="${id}" data-active="${p.active?'0':'1'}">${p.active?'Desativar':'Ativar'}</button><button class="btn btn-outline danger" type="button" data-delete-product="${id}">Excluir produto</button>`:''}</div>
    </form>`);
  const form=$('#product-form'),fileInput=$('#product-photo-upload');
  const photoContext=()=>({name:form.elements.name.value,description:form.elements.description.value,category:form.elements.category.value,price:money(Math.round(Number(form.elements.price.value||0)*100))});
  const renderPhotos=()=>{
    form.elements.image.value=photos[0]||'';form.elements.images.value=photos.join('\n');
    $('#product-photo-list').innerHTML=photos.length?photos.map((url,index)=>`<div class="product-photo-tile"><img src="${esc(url)}" alt="Foto ${index+1} do produto"><div>${index===0?'<span>Principal</span>':`<button type="button" data-photo-primary="${index}">Definir principal</button>`}<button type="button" data-photo-adjust="${index}" aria-label="Ajustar foto ${index+1}">Ajustar foto</button><button type="button" data-photo-remove="${index}" aria-label="Remover foto ${index+1}">Remover</button></div></div>`).join(''):'<div class="product-photo-empty">Nenhuma foto adicionada.</div>';
  };
  renderPhotos();
  $('#product-photo-list').onclick=async e=>{
    if(fileInput.disabled)return;
    const primary=e.target.closest('[data-photo-primary]'),adjust=e.target.closest('[data-photo-adjust]'),remove=e.target.closest('[data-photo-remove]');
    if(primary){photos.unshift(photos.splice(Number(primary.dataset.photoPrimary),1)[0]);renderPhotos();return;}
    if(remove){photos.splice(Number(remove.dataset.photoRemove),1);renderPhotos();return;}
    if(!adjust)return;
    const index=Number(adjust.dataset.photoAdjust),status=$('#product-upload-status');fileInput.disabled=true;status.textContent='Carregando foto para ajuste...';
    try{
      const response=await fetch(photos[index]);if(!response.ok)throw new Error('Não foi possível abrir esta foto. Envie-a novamente.');
      const edited=await editProductPhoto(await response.blob(),photoContext());
      if(!edited){status.textContent='Ajuste cancelado.';return;}
      status.textContent='Enviando foto ajustada...';
      const dataUrl=await prepareProductPhoto(edited),result=await api('/api/admin/images',{method:'POST',body:JSON.stringify({dataUrl})});
      photos[index]=result.url;renderPhotos();status.textContent='Foto ajustada. Salve o produto para publicar.';
    }catch(error){status.textContent=error.message;toast(error.message);}finally{fileInput.disabled=false;}
  };
  fileInput.onchange=async()=>{const files=[...fileInput.files];if(!files.length)return;fileInput.disabled=true;const status=$('#product-upload-status');let added=0;status.textContent='Ajuste a foto antes de enviar.';try{for(const file of files){if(photos.length>=5)throw new Error('Limite de 5 fotos por produto.');const edited=await editProductPhoto(file,photoContext());if(!edited)continue;status.textContent='Enviando foto ajustada...';const dataUrl=await prepareProductPhoto(edited);const result=await api('/api/admin/images',{method:'POST',body:JSON.stringify({dataUrl})});photos.push(result.url);added++;renderPhotos();}status.textContent=added?'Fotos prontas. Salve o produto para publicar.':'Nenhuma foto enviada.';}catch(error){status.textContent=error.message;toast(error.message);}finally{fileInput.value='';fileInput.disabled=false;}};
  form.onsubmit=async e=>{e.preventDefault();if(fileInput.disabled){toast('Aguarde o envio da foto terminar.');return;}if(!photos.length){toast('Envie pelo menos uma foto do produto.');return;}const f=Object.fromEntries(new FormData(form).entries());const group=f.requiredGroup.trim();const requiredLines=f.requiredChoices.split('\n').map(line=>line.trim()).filter(Boolean);if((group&&!requiredLines.length)||(!group&&requiredLines.length)||requiredLines.length===1){toast('Informe o nome da escolha e pelo menos duas opções obrigatórias, ou deixe os dois campos vazios.');return;}const parseLines=(lines,prefix,requiredGroup='')=>lines.map((line,i)=>{const [name,rawPrice='0']=line.split('|');const price=Math.round(Number(rawPrice.trim().replace(',','.'))*100);if(!name?.trim()||!Number.isFinite(price)||price<0)throw new Error(`Confira a opção: ${line}`);return {id:`${prefix}${i}`,name:name.trim(),price,...(requiredGroup?{requiredGroup}:{})};});let extras;try{extras=[...parseLines(requiredLines,'choice',group),...parseLines(f.extras.split('\n').map(line=>line.trim()).filter(Boolean),'extra')];}catch(error){toast(error.message);return;}const b={...f,id:id||undefined,price:Math.round(Number(f.price)*100),popular:form.elements.popular.checked,active:form.elements.active.checked,quoteOnly:form.elements.quoteOnly.checked,extras,images:photos};try{await api('/api/admin/products',{method:'PUT',body:JSON.stringify(b)});closeModal();await refresh();toast('Produto salvo. O cardápio já foi atualizado.');}catch(error){toast(error.message);}};
}
function comboModal(id){
  const dinnerProducts=state.data.products.filter(product=>!product.isCombo&&product.active&&!product.quoteOnly&&product.period==='dinner');
  const suggested=['Filé à parmegiana','Rolinho de queijo'].map(name=>dinnerProducts.find(product=>product.name===name)).filter(Boolean);
  if(suggested.length<2)suggested.push(...dinnerProducts.filter(product=>!suggested.includes(product)).slice(0,2-suggested.length));
  const examplePrice=Math.round(suggested.reduce((sum,product)=>sum+product.price,0)*.9/100)*100;
  const combo=state.data.products.find(product=>product.id===Number(id)&&product.isCombo)||{name:'Combo Jantar Yume',description:suggested.length===2?`${suggested[0].name} com ${suggested[1].name}, uma combinação especial da casa.`:'Escolha seus pratos favoritos em uma oferta especial da casa.',price:examplePrice,period:'dinner',active:false,popular:true,comboItems:suggested.map(product=>({productId:product.id,qty:1})),image:suggested[0]?.image||''};
  const selected=new Map((combo.comboItems||[]).map(part=>[Number(part.productId),Number(part.qty)]));
  let coverId=Number(state.data.products.find(product=>selected.has(product.id)&&product.image===combo.image)?.id)||Number(selected.keys().next().value)||0;
  modal(`<div class="modal-title"><h2>${id?'Editar combo':'Montar combo promocional'}</h2><button class="icon-close" data-modal-close>×</button></div>${id?'':'<div class="notice-box green">Modelo sugerido para prévia. Ajuste os itens e o preço; marque “Publicar combo” quando quiser exibi-lo aos clientes.</div>'}<form id="combo-form" class="admin-form"><div class="form-grid"><label>Nome da oferta<input name="name" required maxlength="100" value="${esc(combo.name)}" placeholder="Ex.: Noite Yume para dois"></label><label>Turno<select name="period"><option value="breakfast" ${combo.period==='breakfast'?'selected':''}>Café regional</option><option value="dinner" ${combo.period==='dinner'?'selected':''}>Sushi e jantar</option></select></label></div><label>Descrição curta<textarea name="description" required maxlength="350" placeholder="Conte o que torna este combo especial.">${esc(combo.description)}</textarea></label><label>Buscar itens do cardápio<input id="combo-search" type="search" placeholder="Nome ou categoria"></label><div class="combo-builder-list" id="combo-builder-list"></div><div class="form-grid"><label>Foto de capa (de um dos itens)<select name="coverProductId" id="combo-cover"></select></label><label>Preço promocional (R$)<input name="price" type="number" min="0.01" step="0.01" required value="${combo.price?(combo.price/100).toFixed(2):''}" placeholder="Ex.: 42,00"></label></div><div class="combo-builder-preview" id="combo-preview"></div><div class="form-grid"><label class="switch-row">Publicar combo <input name="active" type="checkbox" ${combo.active?'checked':''}></label><label class="switch-row">Destaque da página <input name="popular" type="checkbox" ${combo.popular?'checked':''}></label></div><button class="btn btn-primary" type="submit" id="combo-save">Salvar combo →</button></form>`);
  const form=$('#combo-form'),all=state.data.products.filter(product=>!product.isCombo&&product.active&&!product.quoteOnly);
  function eligible(){return all.filter(product=>product.period===form.elements.period.value||product.period==='both');}
  function renderChoices(){const search=$('#combo-search').value.trim().toLowerCase();$('#combo-builder-list').innerHTML=eligible().filter(product=>`${product.name} ${product.category}`.toLowerCase().includes(search)).map(product=>`<div class="combo-builder-row"><label><input type="checkbox" data-combo-product="${product.id}" ${selected.has(product.id)?'checked':''}><img src="${esc(product.image)}" alt=""><span><strong>${esc(product.name)}</strong><small>${esc(product.category)} · ${money(product.price)}</small></span></label><input type="number" data-combo-qty="${product.id}" min="1" max="10" value="${selected.get(product.id)||1}" ${selected.has(product.id)?'':'disabled'} aria-label="Quantidade de ${esc(product.name)}"></div>`).join('')||'<p class="mini-chart">Nenhum produto disponível para essa busca.</p>';}
  function updatePreview(){const allowed=new Set(eligible().map(product=>product.id));for(const key of selected.keys())if(!allowed.has(key))selected.delete(key);const parts=[...selected].map(([productId,qty])=>({product:all.find(p=>p.id===productId),qty})).filter(part=>part.product),original=parts.reduce((sum,part)=>sum+part.product.price*part.qty,0),promo=Math.round(Number(form.elements.price.value||0)*100),saving=original-promo;
    if(!parts.some(part=>part.product.id===coverId))coverId=parts[0]?.product.id||0;
    $('#combo-cover').innerHTML=parts.map(part=>`<option value="${part.product.id}" ${part.product.id===coverId?'selected':''}>${esc(part.product.name)}</option>`).join('')||'<option value="">Selecione os itens acima</option>';
    const cover=parts.find(part=>part.product.id===coverId)?.product;
    $('#combo-preview').innerHTML=`<strong>Prévia da oferta no cardápio</strong><div class="combo-builder-display">${cover?`<img src="${esc(cover.image)}" alt="Foto de capa do combo">`:''}<div><span class="eyebrow dark-eyebrow">OFERTA DA CASA</span><h3>${esc(form.elements.name.value||'Nome do combo')}</h3><p>${esc(form.elements.description.value||'Descrição da oferta')}</p><p>${parts.length?parts.map(part=>`${part.qty}× ${esc(part.product.name)}`).join(' · '):'Selecione pelo menos dois produtos.'}</p><div class="combo-builder-prices"><del>${money(original)}</del><b>${promo?money(promo):'Defina o preço'}</b></div><small>${parts.length<2?'Escolha no mínimo dois produtos.':saving>0?`Cliente economiza ${money(saving)}.`:'O preço promocional deve ser menor que a soma dos itens.'}</small></div></div>`;
    $('#combo-save').disabled=parts.length<2||promo<1||saving<=0;
  }
  renderChoices();updatePreview();
  form.elements.period.onchange=()=>{renderChoices();updatePreview();};
  $('#combo-search').oninput=renderChoices;
  $('#combo-builder-list').onchange=e=>{const check=e.target.closest('[data-combo-product]'),qty=e.target.closest('[data-combo-qty]');if(check){const productId=Number(check.dataset.comboProduct);if(check.checked)selected.set(productId,Number(check.closest('.combo-builder-row').querySelector('[data-combo-qty]').value)||1);else selected.delete(productId);renderChoices();updatePreview();}else if(qty){selected.set(Number(qty.dataset.comboQty),Number(qty.value));updatePreview();}};
  form.elements.price.oninput=updatePreview;
  form.elements.name.oninput=updatePreview;
  form.elements.description.oninput=updatePreview;
  $('#combo-cover').onchange=e=>{coverId=Number(e.target.value);updatePreview();};
  form.onsubmit=async e=>{e.preventDefault();const input={id:id||undefined,name:form.elements.name.value,description:form.elements.description.value,period:form.elements.period.value,price:Math.round(Number(form.elements.price.value)*100),items:[...selected].map(([productId,qty])=>({productId,qty})),coverProductId:coverId,active:form.elements.active.checked,popular:form.elements.popular.checked};try{await api('/api/admin/combos',{method:'PUT',body:JSON.stringify(input)});closeModal();await refresh();toast('Combo salvo. O destaque foi atualizado no cardápio.');}catch(error){toast(error.message);}};
}
function couponModal(code){const c=state.data.coupons.find(x=>x.code===code)||{code:'',percent:10,active:1};modal(`<div class="modal-title"><h2>${code?'Editar cupom':'Novo cupom'}</h2><button class="icon-close" data-modal-close>×</button></div><form id="coupon-form" class="admin-form"><label>Código<input name="code" maxlength="16" required value="${esc(c.code)}" placeholder="EX.: YUME15"></label><label>Desconto (%)<input name="percent" type="number" min="1" max="50" required value="${c.percent}"></label><label class="switch-row">Ativo <input name="active" type="checkbox" ${c.active?'checked':''}></label><button class="btn btn-primary" type="submit">Salvar cupom →</button></form>`);$('#coupon-form').onsubmit=async e=>{e.preventDefault();const b=Object.fromEntries(new FormData(e.currentTarget).entries());b.active=e.currentTarget.elements.active.checked;try{await api('/api/admin/coupons',{method:'PUT',body:JSON.stringify(b)});closeModal();await refresh();toast('Cupom salvo.');}catch(err){toast(err.message);}};}
function receiptMarkup(receipt){
  const styles=new Set(['brand','subtitle','rule','order','tag','section','item','paid_item','detail','note','summary','total','footer']);
  return `<div class="thermal-sheet thermal-${receipt.width}" aria-label="Prévia da comanda ${receipt.width} milímetros"><img class="thermal-logo" src="/assets/logo-horizontal.png" alt="Yume Culinária Oriental e Regional">${receipt.lines.slice(Math.max(0,receipt.lines.findIndex(line=>line.text==='COMANDA DE PRODUÇÃO'||line.text==='CONTA DE CONSUMO · NÃO FISCAL'))).map(line=>`<div class="thermal-line ${styles.has(line.style)?line.style:'body'}">${esc(line.text)||'&nbsp;'}</div>`).join('')}</div>`;
}
async function showReceipt(id=null,width=null,preloaded=null){
  try{
    const selected=[58,80].includes(Number(width))?Number(width):([58,80].includes(Number(state.data.settings.receiptWidth))?Number(state.data.settings.receiptWidth):80);
    const endpoint=id?`/api/admin/orders/${id}/receipt?format=json&width=${selected}`:`/api/admin/receipt/sample?width=${selected}`;
    const receipt=preloaded||await api(endpoint);
    if(!id)state.samplePreview=receipt;
    modal(`<div class="modal-title"><h2>${id?`Comanda #${String(id).padStart(4,'0')}`:'Exemplo de comanda'}</h2><button class="icon-close" data-modal-close>×</button></div><p class="mini-chart">Prévia do conteúdo e da hierarquia de fontes para impressão térmica.</p><label class="receipt-size-picker">Largura do papel <select id="receipt-width"><option value="80" ${selected===80?'selected':''}>80 mm</option><option value="58" ${selected===58?'selected':''}>58 mm</option></select></label><div class="receipt-preview-wrap">${receiptMarkup(receipt)}</div><div class="notice-box">Comanda não fiscal. A largura e o corte finais dependem do driver e da impressora instalada.</div>${id?`<button class="btn btn-primary btn-small" data-reprint="${id}">Gerar nova via na fila →</button>`:'<button class="btn btn-primary btn-small" id="test-sample-print">Testar impressão desta comanda →</button>'}`);
    $('#receipt-width').onchange=e=>showReceipt(id,Number(e.target.value));
  }catch(e){toast(e.message);}
}
async function testPrint(preview=null){
  if(state.printTestBusy)return;
  state.printTestBusy=true;
  try{
    const receipt=preview||await api(`/api/admin/receipt/sample?width=${Number(state.data.settings.receiptWidth||80)}`);
    const result=await api('/api/admin/prints/test',{method:'POST',body:JSON.stringify({width:receipt.width,sampleAt:receipt.sampleAt})});
    await refresh();
    if(!preview)await showReceipt(null,receipt.width,receipt);
    const job=state.data.jobs.find(x=>x.id===result.jobId);
    toast(job?.status==='printed'?'Comanda de teste enviada à estação. Confira a saída do papel.':'Teste registrado na fila. A comanda sairá quando uma estação estiver conectada.');
  }catch(error){toast(error.message);}
  finally{state.printTestBusy=false;}
}
async function advanceOrder(id,status){
  try{
    await api(`/api/admin/orders/${id}/status`,{method:'PATCH',body:JSON.stringify({status})});
    closeModal();
    await refresh();
    const updated=(state.data.todayOrders||[]).find(order=>order.id===Number(id));
    if(updated&&canNotifyWhatsApp(updated)&&whatsAppPhone(updated.phone))whatsAppPreview(id);
    else toast('Etapa atualizada. O cliente verá a mudança automaticamente.');
  }catch(e){toast(e.message);}
}
async function reprint(id){try{await api(`/api/admin/orders/${id}/reprint`,{method:'POST',body:'{}'});await refresh();toast(`Nova via do pedido #${String(id).padStart(4,'0')} enviada para a fila.`);}catch(e){toast(e.message);}}
async function deleteOrder(id){
  const order=(state.data.todayOrders||[]).find(item=>item.id===Number(id));
  if(!order)return;
  const message=`Excluir ${order.code} · ${order.customer} das listas de pedidos?\n\nO pedido continuará registrado para relatórios e conferência. Esta ação não cancela pagamentos, impressão pendente nem a conta da mesa.`;
  if(!window.confirm(message))return;
  try{await api(`/api/admin/orders/${id}`,{method:'DELETE'});closeModal();await refresh();toast(`${order.code} removido das listas.`);}catch(error){toast(error.message);}
}
async function showTableBill(id){
  try{
    const receipt=await api(`/api/admin/tables/sessions/${id}/bill`);
    modal(`<div class="modal-title"><h2>Conta geral · não fiscal</h2><button class="icon-close" data-modal-close>×</button></div><p class="mini-chart">Todos os pedidos da mesa, com os pagamentos já registrados e o saldo restante.</p><div class="receipt-preview-wrap">${receiptMarkup(receipt)}</div><div class="notice-box">A conta geral continua disponível. Ela é enviada à impressora quando o atendente finaliza o atendimento.</div>`);
  }catch(error){toast(error.message);}
}
async function showPersonBill(id,name,paid=false){
  try{const receipt=await api(`/api/admin/tables/sessions/${id}/people/bill?name=${encodeURIComponent(name)}&paid=${paid?'1':'0'}`);
    const number=state.tableDetail?.session?.id===Number(id)?state.tableDetail.number:null;
    modal(`<div class="modal-title"><h2>${paid?'Consumo pago':'Conta individual'} · ${esc(name)}</h2><button class="icon-close" data-modal-close>×</button></div><p class="mini-chart">Somente os itens de ${esc(name)}. Documento não fiscal.</p><div class="receipt-preview-wrap">${receiptMarkup(receipt)}</div><div class="table-add-actions"><button class="btn btn-primary btn-small" data-table-person-print="${id}" data-person-name="${esc(name)}" data-person-paid="${paid?'1':'0'}">Enviar à impressora</button>${number?`<button class="btn btn-outline btn-small" data-table-manage="${number}">Voltar à mesa</button>`:''}</div>`);
  }catch(error){toast(error.message);}
}
async function showTablePeople(id){
  try{const data=await api(`/api/admin/tables/sessions/${id}/people`);
    modal(`<div class="modal-title"><h2>Mesa ${String(data.session.table_number).padStart(2,'0')} · contas individuais</h2><button class="icon-close" data-modal-close>×</button></div><p class="mini-chart">Consumo ${money(data.total)} · recebido ${money(data.paid)} · saldo ${money(data.due)}</p><div class="table-people-list">${data.people.map(person=>`<article class="table-person-card"><div><strong>${esc(person.name)}</strong><small>${money(person.total)} de consumo</small><b>${person.due?`Pendente ${money(person.due)}`:'Quitado'}</b></div><div class="table-add-actions">${person.paid?`<button class="btn btn-outline btn-small" data-table-person-bill="${id}" data-person-name="${esc(person.name)}" data-person-paid="1">Ver consumo pago</button><button class="btn btn-outline btn-small" data-table-person-print="${id}" data-person-name="${esc(person.name)}" data-person-paid="1">Reimprimir</button>`:''}</div></article>`).join('')}</div><button class="btn btn-outline btn-small" data-table-bill="${id}">Ver conta geral</button>`);
  }catch(error){toast(error.message);}
}
function tableProducts(){
  return state.data.products.filter(product=>product.active&&!product.quoteOnly&&(!product.isCombo||product.comboComponents?.length));
}
function normalizeTableSearch(value){
  return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').replace(/[^a-z0-9]/g,'');
}
function tableSearchText(product){
  const name=normalizeTableSearch(product.name);
  const beerBrands=['heineken','budweiser','stellaartois','corona','brahma','skol','antarctica','itaipava','devassa'];
  const sodas=['cocacola','cocacolalata','guarana','h2o','pepsi','fanta','sprite'];
  return normalizeTableSearch(`${product.name} ${product.category} ${product.description}`)
    +(beerBrands.some(brand=>name.includes(brand))?'cerveja':'')
    +(sodas.some(soda=>name.includes(soda))?'refrigerante':'');
}
function tableProductResults(){
  const query=normalizeTableSearch(state.tableSearch);
  const products=tableProducts();
  const recentIds=[...new Set((state.tableDetail?.orders||[]).flatMap(order=>order.items.map(item=>item.productId)).reverse())];
  const found=query
    ?products.filter(product=>!(query==='cerveja'&&normalizeTableSearch(product.name)==='cerveja')&&tableSearchText(product).includes(query))
    :(recentIds.length?recentIds.map(id=>products.find(product=>product.id===id)).filter(Boolean):products.filter(product=>product.popular)).slice(0,5);
  return found.length?`${query?'':`<p class="table-result-label">${recentIds.length?'Pedir novamente':'Sugestões rápidas'}</p>`}${found.map(product=>`<button class="table-product-result" type="button" data-table-pick="${product.id}"><span><strong>${esc(product.name)}</strong><small>${esc(product.category)}</small></span><b>${money(product.price)}</b></button>`).join('')}`:`<p class="mini-chart">${query?'Nenhum item encontrado com esse nome.':'Digite o nome do prato ou bebida para buscar.'}</p>`;
}
function tableItemEditor(){
  const product=tableProducts().find(item=>item.id===state.tableSelectedProduct);
  if(!product)return '';
  const extras=product.extras||[],groups=[...new Set(extras.map(extra=>extra.requiredGroup).filter(Boolean))];
  const people=state.tableDetail?.people||[];
  return `<form id="table-item-form" class="admin-form"><input type="hidden" name="productId" value="${product.id}">
    <div class="table-selected-product"><img src="${esc(product.image)}" alt=""><div><strong>${esc(product.name)}</strong><small>${money(product.price)} · ${esc(product.category)}</small></div></div>
    <div class="table-item-basics"><label>Quem vai consumir?<input name="customer" maxlength="80" placeholder="Nome do cliente ou Administrador" list="table-customer-names" autocomplete="off"></label><label>Quantidade<input name="qty" type="number" min="1" max="30" value="1" required></label></div>
    <datalist id="table-customer-names">${people.map(person=>`<option value="${esc(person.name)}">`).join('')}</datalist>
    ${people.length?`<div class="table-customer-quick"><small>Selecionar alguém da mesa</small><div>${people.map(person=>`<button type="button" data-table-customer="${esc(person.name)}">${esc(person.name)}</button>`).join('')}</div></div>`:''}
    ${groups.map((group,i)=>`<fieldset class="table-extra-group"><legend>${esc(group)} · escolha uma opção</legend>${extras.filter(extra=>extra.requiredGroup===group).map(extra=>`<label><input type="radio" name="table-extra-${i}" data-extra-id="${esc(extra.id)}" required><span>${esc(extra.name)} ${extra.price?`+ ${money(extra.price)}`:''}</span></label>`).join('')}</fieldset>`).join('')}
    ${extras.filter(extra=>!extra.requiredGroup).length?`<fieldset class="table-extra-group"><legend>Opcionais</legend>${extras.filter(extra=>!extra.requiredGroup).map(extra=>`<label><input type="checkbox" data-extra-id="${esc(extra.id)}"><span>${esc(extra.name)} ${extra.price?`+ ${money(extra.price)}`:''}</span></label>`).join('')}</fieldset>`:''}
    <label>Observação para a cozinha · opcional<textarea name="note" maxlength="120" placeholder="Ex.: sem cebola"></textarea></label>
    <div class="table-item-submit"><button class="btn btn-primary btn-small" type="submit" value="yes">Adicionar e enviar à cozinha →</button><button class="btn btn-outline btn-small" type="submit" value="no">Adicionar sem imprimir</button></div></form>`;
}
function tableManagerOrder(order,closed){
  const active=order.items.map((item,index)=>`<div class="table-manager-item"><span><strong>${item.qty}× ${esc(item.name)}</strong>${item.extras?.length?`<small>${item.extras.map(extra=>esc(extra.name)).join(', ')}</small>`:''}</span><b>${money(item.lineTotal)}</b>${!closed&&!order.table_payment_id?`<button type="button" data-table-remove="${order.id}" data-item-index="${index}" data-item-qty="${item.qty}" data-item-name="${esc(item.name)}">Remover</button>`:''}</div>`).join('');
  const removed=(order.removedItems||[]).map(item=>`<div class="table-manager-item removed"><span><strong>${item.qty}× ${esc(item.name)}</strong><small>Item removido${item.removedAt?` · ${date(item.removedAt)}`:''}</small></span><b>${money(item.lineTotal)}</b><span class="table-removed-badge">Não cobrado</span></div>`).join('');
  return `<section class="${order.table_payment_id?'paid':''}" data-table-order-person="${esc(order.customer.toLocaleLowerCase('pt-BR'))}"><header><strong>Pedido ${esc(order.code)} · ${esc(order.customer)}${order.table_payment_id?' · PAGO':''}${order.status==='cancelled'?' · itens removidos':''}</strong><small>${date(order.created_at)}</small></header>${active}${removed}${!closed&&!order.table_payment_id&&order.status!=='cancelled'&&order.customer.trim().toLocaleLowerCase('pt-BR')==='administrador'?`<div class="table-assign-row"><button type="button" class="btn btn-outline btn-small" data-table-assign="${order.id}">Atribuir pedido a um cliente →</button></div>`:''}</section>`;
}
function tablePersonAccounts(people,session,closed,closures){
  const closedKeys=new Set(closures.map(item=>item.customer_key));
  return [...people].sort((a,b)=>Number(!!b.due)-Number(!!a.due)).map(person=>{
    const finalized=closed||closedKeys.has(person.key),unpaid=person.due>0;
    return `<article class="table-person-card" data-table-person="${esc(person.key)}"><div class="table-person-main"><div><strong>${esc(person.name)}</strong><small>Consumo ${money(person.total)}${person.paid?` · recebido ${money(person.paid)}`:''}</small><span class="table-person-state ${person.due?finalized?'waiting':'open':'paid'}">${person.due?finalized?'Conta finalizada · aguardando pagamento':'Conta aberta · ainda pode pedir':'Pagamento registrado'}</span></div><b class="${unpaid?'':'settled'}">${unpaid?`A pagar ${money(person.due)}`:'Pago ✓'}</b></div><div class="table-person-actions">${unpaid?`<button class="btn btn-outline btn-small" data-table-person-bill="${session.id}" data-person-name="${esc(person.name)}">Ver conta</button><button class="btn btn-outline btn-small" data-table-person-print="${session.id}" data-person-name="${esc(person.name)}">Imprimir consumo de ${esc(person.name)}</button>${finalized?`<button class="btn btn-primary btn-small" data-table-person-pay="${session.id}" data-person-name="${esc(person.name)}">Registrar pagamento · ${money(person.due)}</button>${!closed?`<button class="btn btn-outline btn-small" data-table-person-reopen="${session.id}" data-person-name="${esc(person.name)}">Reabrir conta</button>`:''}`:''}`:''}${person.paid?`<button class="btn btn-outline btn-small" data-table-person-bill="${session.id}" data-person-name="${esc(person.name)}" data-person-paid="1">Ver consumo pago</button><button class="btn btn-outline btn-small" data-table-person-print="${session.id}" data-person-name="${esc(person.name)}" data-person-paid="1">Reimprimir pago</button>`:''}</div></article>`;
  }).join('');
}
function renderTableManager(){
  const detail=state.tableDetail,session=detail.session,closed=session?.status==='billing';
  const orders=detail.orders||[];
  const itemCount=orders.reduce((count,order)=>count+(order.items||[]).reduce((sum,item)=>sum+item.qty,0),0);
  const hasItems=session?.status==='open'&&orders.some(order=>order.status!=='cancelled');
  const people=detail.people||[];
  const tab=closed?(state.tableManagerTab==='add'?'people':state.tableManagerTab):(state.tableManagerTab==='items'?'add':state.tableManagerTab);
  const responsibleField=!session?`<label class="table-responsible">Responsável pela mesa<input id="table-responsible" maxlength="80" value="${esc(state.tableResponsible)}" placeholder="Nome do cliente ou responsável"></label>`:'';
  const addItems=`<section class="table-manager-add"><button type="button" class="table-jump-items" data-table-jump-items>Ver e remover itens (${itemCount}) ↓</button>${state.tableSelectedProduct?`<button type="button" class="table-change-product" data-table-change-product>← Trocar produto</button><h3>Confirmar lançamento</h3><p>Confira o cliente e a quantidade antes de adicionar à mesa.</p>${responsibleField}<div id="table-item-editor">${tableItemEditor()}</div>`:`<h3>Adicionar item</h3><p>Busque o produto, escolha quem vai consumir e confirme o envio para a cozinha.</p>${responsibleField}<input id="table-product-search" type="search" placeholder="Buscar prato ou bebida" value="${esc(state.tableSearch)}" autocomplete="off" aria-label="Buscar item para a mesa"><div id="table-product-results" class="table-product-results">${tableProductResults()}</div>`}</section>`;
  const accounts=`<section class="table-people"><div class="table-people-heading"><div><h3>Quem vai pagar?</h3><p>Confira o consumo de cada pessoa. Imprima a conta individual e, quando ela terminar de pedir, finalize somente a conta dela para registrar o pagamento. As outras pessoas continuam com a mesa aberta. Itens lançados como Administrador podem ser atribuídos a um cliente na aba de itens.</p></div></div>${people.length>3?'<input id="table-person-filter" type="search" placeholder="Buscar pessoa pelo nome" aria-label="Filtrar contas por cliente">':''}<div class="table-people-list">${people.length?tablePersonAccounts(people,session,closed,detail.closures||[]):'<div class="admin-empty">Os nomes aparecem aqui assim que um item for lançado na mesa.</div>'}</div></section>`;
  const history=`<section class="table-manager-history" id="table-manager-items"><div class="table-people-heading"><div><h3>Itens da mesa <b>${itemCount}</b></h3><p>${closed?'Consulte o que foi pedido nesta mesa.':'Atribua os lançamentos do Administrador e remova itens antes de fechar a conta da pessoa.'}</p></div>${session?.status==='open'&&orders.length?`<button class="btn btn-outline btn-small" data-table-print-last="${session.id}">Reimprimir último pedido</button>`:''}</div>${orders.length?`<div class="table-manager-orders">${[...orders].sort((a,b)=>Number(!!a.table_payment_id)-Number(!!b.table_payment_id)).map(order=>tableManagerOrder(order,closed||(detail.closures||[]).some(item=>item.customer_key===order.customer.trim().toLocaleLowerCase('pt-BR')))).join('')}</div>`:'<div class="admin-empty">Nenhum item lançado nesta mesa.</div>'}</section>`;
  const workspace=`<div class="table-manager-workspace">${addItems}${history}</div>`;
  state.tableManagerTab=tab;
  modal(`<div class="table-manager"><div class="table-manager-head"><div class="table-manager-title"><div><small>${closed?'AGUARDANDO PAGAMENTO':session?'ATENDIMENTO EM ANDAMENTO':'MESA LIVRE'}</small><h2>Mesa ${String(detail.number).padStart(2,'0')}</h2><p>${session?`${esc(session.responsible||'Mesa')} · ${orders.length} pedido(s)`:'Informe o responsável no primeiro lançamento.'}</p></div><button class="icon-close" data-modal-close aria-label="Fechar">×</button></div><div class="table-manager-total"><span><small>Consumo</small>${money(detail.total)}</span><span><small>Recebido</small>${money(detail.paid)}</span><strong><small>Saldo da mesa</small>${money(detail.due)}</strong></div><nav class="table-manager-tabs" aria-label="Ações da mesa">${closed?`<button type="button" data-table-manager-tab="items" class="${tab==='items'?'active':''}">Itens ${itemCount?`<b>${itemCount}</b>`:''}</button>`:`<button type="button" data-table-manager-tab="add" class="${tab==='add'?'active':''}">＋ Adicionar item · Itens ${itemCount?`<b>${itemCount}</b>`:''}</button>`}<button type="button" data-table-manager-tab="people" class="${tab==='people'?'active':''}" ${!session?'disabled':''}>Dividir conta ${people.length?`<b>${people.length}</b>`:''}</button></nav></div><div class="table-manager-content">${tab==='add'?workspace:tab==='items'?history:accounts}</div><div class="table-manager-footer">${session?`<button class="btn btn-outline btn-small" data-table-bill="${session.id}">Ver conta geral</button>${closed?`<button class="btn btn-outline btn-small" data-table-reopen="${session.id}" data-table-number="${detail.number}">Reabrir mesa</button><button class="btn btn-primary btn-small" data-table-pay="${session.id}">Receber saldo geral →</button>`:hasItems?`<button class="btn btn-primary btn-small" data-table-close="${session.id}">Finalizar e imprimir conta →</button>`:''}`:'<span>Comece buscando um produto.</span>'}</div></div>`);
  if(tab==='add'&&!state.tableSelectedProduct)$('#table-product-search')?.focus();
}
async function openTableManager(number,reset=true,tab=null){
  try{state.tableDetail=await api(`/api/admin/tables/${number}/detail`);if(reset){state.tableSearch='';state.tableResponsible='';state.tableSelectedProduct=null;state.tableManagerTab=tab||(state.tableDetail.session?'people':'add');}else if(tab)state.tableManagerTab=tab;renderTableManager();}catch(error){toast(error.message);}
}
function confirmTableItemRemoval(button){
  const orderId=Number(button.dataset.tableRemove),index=Number(button.dataset.itemIndex),max=Number(button.dataset.itemQty),name=button.dataset.itemName,number=state.tableDetail.number;
  modal(`<div class="modal-title"><h2>Remover item da conta?</h2><button class="icon-close" data-modal-close>×</button></div><p><strong>${esc(name)}</strong></p><label class="table-responsible">Quantidade a remover<select id="table-remove-qty">${Array.from({length:max},(_,i)=>`<option value="${i+1}">${i+1}</option>`).join('')}</select></label><div class="notice-box">O item ficará visível como removido e não será cobrado. Se a comanda já saiu na cozinha, avise a equipe para interromper o preparo.</div><div class="table-add-actions"><button class="btn btn-primary btn-small" data-table-remove-confirm="${orderId}" data-item-index="${index}" data-table-number="${number}">Confirmar retirada</button><button class="btn btn-outline btn-small" data-table-manage="${number}" data-table-tab="add">Voltar</button></div>`);
}
function assignTableOrder(id){
  const names=(state.tableDetail?.people||[]).filter(person=>person.key!=='administrador'&&person.due).map(person=>person.name);
  modal(`<div class="modal-title"><h2>Atribuir consumo</h2><button class="icon-close" data-modal-close>×</button></div><p>Informe quem consumiu os itens deste pedido. Eles sairão da conta “Administrador” e entrarão na conta do cliente, sem mudar o total da mesa.</p><form id="table-assign-form" class="admin-form"><input type="hidden" name="orderId" value="${id}"><label>Nome do cliente<input name="customer" list="table-assign-names" maxlength="80" required minlength="2" autocomplete="off" placeholder="Digite ou escolha o nome"></label><datalist id="table-assign-names">${names.map(name=>`<option value="${esc(name)}">`).join('')}</datalist><button class="btn btn-primary" type="submit">Salvar responsável pelo consumo →</button></form>`);
}
function confirmPersonAfterPrint(id,name,number){
  modal(`<div class="modal-title"><h2>Consumo de ${esc(name)}</h2><button class="icon-close" data-modal-close>×</button></div><p>A conta individual foi enviada para a fila de impressão. Confira se ela saiu no papel e escolha o próximo passo:</p><div class="notice-box"><strong>Finalizar conta</strong> impede novos itens para ${esc(name)} e libera o registro do pagamento dela. As outras pessoas continuam pedindo na mesa.</div><div class="table-add-actions"><button class="btn btn-primary btn-small" data-table-person-close="${id}" data-person-name="${esc(name)}" data-table-number="${number}">Finalizar conta de ${esc(name)}</button><button class="btn btn-outline btn-small" data-table-manage="${number}" data-table-tab="people">Manter conta de ${esc(name)} aberta</button></div>`);
}
function confirmTableClose(id){
  modal(`<div class="modal-title"><h2>Finalizar atendimento da mesa?</h2><button class="icon-close" data-modal-close>×</button></div><p>Confirme apenas quando a mesa terminar de pedir. Novos pedidos ficarão bloqueados e a conta completa será enviada à impressora para entregar ao responsável.</p><button class="btn btn-primary" data-table-close-confirm="${id}">Confirmar e imprimir conta final →</button>`);
}
function confirmTableReopen(id,number){
  modal(`<div class="modal-title"><h2>Reabrir atendimento?</h2><button class="icon-close" data-modal-close>×</button></div><p>A mesa ${String(number).padStart(2,'0')} voltará a aceitar itens. Qualquer conta já impressa deve ser descartada; ao finalizar novamente, uma conta atualizada será enviada à impressora.</p><div class="table-add-actions"><button class="btn btn-primary btn-small" data-table-reopen-confirm="${id}" data-table-number="${number}">Reabrir mesa</button><button class="btn btn-outline btn-small" data-table-manage="${number}">Voltar</button></div>`);
}
function tablePayment(id){
  const table=(state.data.tables||[]).find(item=>Number(item.session?.id)===Number(id));
  modal(`<div class="modal-title"><h2>Registrar saldo geral</h2><button class="icon-close" data-modal-close>×</button></div><form id="table-payment-form" class="admin-form"><input type="hidden" name="sessionId" value="${id}"><p class="table-payment-amount">Saldo restante: <strong>${money(table?.due||0)}</strong></p><label>Forma recebida<select name="method"><option>Dinheiro</option><option>Pix</option><option>Cartão</option></select></label><p class="mini-chart">Este acerto quita o saldo restante da mesa, após descontar os pagamentos individuais. A mesa será liberada.</p><button class="btn btn-primary" type="submit">Confirmar recebimento →</button></form>`);
}
function tablePersonPayment(id,name){
  const table=(state.data.tables||[]).find(item=>Number(item.session?.id)===Number(id));
  const person=table?.people?.find(item=>item.name===name);
  modal(`<div class="modal-title"><h2>Receber de ${esc(name)}</h2><button class="icon-close" data-modal-close>×</button></div><form id="table-person-payment-form" class="admin-form"><input type="hidden" name="sessionId" value="${id}"><input type="hidden" name="tableNumber" value="${table?.number||''}"><input type="hidden" name="name" value="${esc(name)}"><p class="table-payment-amount">Somente esta pessoa: <strong>${money(person?.due||0)}</strong></p><label>Forma recebida<select name="method"><option>Dinheiro</option><option>Pix</option><option>Cartão</option></select></label><p class="mini-chart">Confirme após receber. Os itens desta pessoa serão descontados do saldo da mesa, sem apagar o consumo nem a conta geral.</p><button class="btn btn-primary" type="submit">Registrar pagamento individual →</button></form>`);
}
async function printTableCodes(){
  const images=[...document.querySelectorAll('.table-qr-image')];
  await Promise.all(images.map(img=>img.complete?Promise.resolve():new Promise(resolve=>{img.onload=resolve;img.onerror=resolve;})));
  document.body.classList.add('printing-table-codes');
  window.print();
}
window.addEventListener('afterprint',()=>document.body.classList.remove('printing-table-codes'));
async function listPrinters(showToast=true,render=true){
  try{
    const d=await api('/api/admin/printers');
    const changed=JSON.stringify(state.printerInventory)!==JSON.stringify(d);
    state.printerInventory=d;
    if(render&&changed&&state.view==='printing'&&!document.activeElement?.closest('#printer-form'))renderView(false,true);
    if(showToast)toast(d.error||`${d.printers.length} impressora(s) encontrada(s).`);
  }catch(e){if(showToast)toast(e.message);}
}
async function enterAdmin(){
  state.view='overview';
  state.monthlyData=null;
  $('#admin-login').classList.add('hidden');
  $('#admin-app').classList.remove('hidden');
  await refresh();
  await loadMonthlyOnEntry();
}
$('#login-form').onsubmit=async e=>{e.preventDefault();try{await api('/api/admin/login',{method:'POST',body:JSON.stringify({password:$('#login-password').value})});$('#login-error').textContent='';await enterAdmin();}catch(err){$('#login-error').textContent=err.message;}};
$('#logout').onclick=async()=>{await api('/api/admin/logout',{method:'POST',body:'{}'});clearTimeout(state.timer);clearTimeout(state.shiftTimer);state.timer=null;state.shiftTimer=null;state.data=null;$('#admin-app').classList.add('hidden');$('#admin-login').classList.remove('hidden');$('#login-password').value='';};
$('#sidebar-toggle').onclick=()=>$('.admin-sidebar').classList.toggle('open');
$('#admin-modal-backdrop').onclick=e=>{if(e.target===$('#admin-modal-backdrop'))closeModal()};
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeModal()});
document.addEventListener('click',e=>{
  const remove=e.target.closest('[data-delete-order]');
  if(remove){e.preventDefault();e.stopImmediatePropagation();return deleteOrder(remove.dataset.deleteOrder);}
  const channel=e.target.closest('[data-archive-channel]');
  if(channel){e.preventDefault();e.stopImmediatePropagation();state.archiveChannel=channel.dataset.archiveChannel;return renderView(false);}
  const revenuePeriod=e.target.closest('[data-revenue-period]');
  if(revenuePeriod){e.preventDefault();e.stopImmediatePropagation();state.revenuePeriod=revenuePeriod.dataset.revenuePeriod;return renderView(false);}
  if(e.target.closest('#revenue-refresh')){e.preventDefault();e.stopImmediatePropagation();return loadRevenue();}
});
document.addEventListener('change',e=>{
  if(e.target.id!=='revenue-date')return;
  state.revenueDate=e.target.value;
  state.revenueData=null;
  renderView(false);
  loadRevenue();
});
document.addEventListener('input',e=>{
  if(e.target.id!=='archive-search')return;
  state.archiveSearch=e.target.value;
  const position=e.target.selectionStart;
  renderView(false);
  const input=$('#archive-search');input.focus();input.setSelectionRange(position,position);
});
document.addEventListener('click',async e=>{const toggle=e.target.closest('[data-toggle-product]'),remove=e.target.closest('[data-delete-product]');if(!toggle&&!remove)return;const button=toggle||remove,id=Number(toggle?.dataset.toggleProduct||remove?.dataset.deleteProduct),product=state.data.products.find(item=>item.id===id);if(!product)return;e.preventDefault();e.stopImmediatePropagation();if(remove&&!window.confirm(`Excluir “${product.name}” do cardápio permanentemente? Os pedidos anteriores permanecerão no histórico.`))return;button.disabled=true;try{if(toggle){const active=toggle.dataset.active==='1';await api(`/api/admin/products/${id}`,{method:'PATCH',body:JSON.stringify({active})});if(!active)state.showInactive=true;toast(active?'Produto ativado.':'Produto desativado.');}else{await api(`/api/admin/products/${id}`,{method:'DELETE'});toast('Produto excluído do cardápio.');}if(!$('#admin-modal-backdrop').classList.contains('hidden'))closeModal();await refresh();}catch(error){button.disabled=false;toast(error.message);}});
document.addEventListener('click',async e=>{if(e.target.closest('[data-modal-close]'))return closeModal();const v=e.target.closest('[data-view]');if(v)return setView(v.dataset.view);const advance=e.target.closest('[data-advance]');if(advance)return advanceOrder(advance.dataset.advance,advance.dataset.status);const cancel=e.target.closest('[data-cancel-order]');if(cancel)return advanceOrder(cancel.dataset.cancelOrder,'cancelled');const order=e.target.closest('[data-order]');if(order)return orderModal(order.dataset.order);const rep=e.target.closest('[data-reprint]');if(rep)return reprint(rep.dataset.reprint);const receipt=e.target.closest('[data-receipt]');if(receipt)return showReceipt(receipt.dataset.receipt);const product=e.target.closest('[data-edit-product]');if(product)return productModal(product.dataset.editProduct);if(e.target.closest('#new-product'))return productModal(null);const combo=e.target.closest('[data-edit-combo]');if(combo)return comboModal(combo.dataset.editCombo);if(e.target.closest('#new-combo'))return comboModal(null);const coupon=e.target.closest('[data-edit-coupon]');if(coupon)return couponModal(coupon.dataset.editCoupon);if(e.target.closest('#new-coupon'))return couponModal(null);if(e.target.closest('#sample-receipt'))return showReceipt();if(e.target.closest('#test-print'))return testPrint();if(e.target.closest('#test-sample-print'))return testPrint(state.samplePreview);if(e.target.closest('#refresh-printers'))return listPrinters();if(e.target.closest('#test-owner-email')){const button=e.target.closest('#test-owner-email');button.disabled=true;try{await api('/api/admin/email/test',{method:'POST',body:'{}'});await refresh();toast('E-mail de teste enviado ao proprietário.');}catch(error){button.disabled=false;toast(error.message);}return;}const retry=e.target.closest('[data-print-retry]');if(retry){try{await api(`/api/admin/prints/${retry.dataset.printRetry}/retry`,{method:'POST',body:'{}'});await refresh();toast('Nova tentativa registrada.');}catch(err){toast(err.message);}}});
document.addEventListener('click',async e=>{
  if(e.target.closest('#print-table-codes'))return printTableCodes();
  const manage=e.target.closest('[data-table-manage]');if(manage)return openTableManager(Number(manage.dataset.tableManage),true,manage.dataset.tableTab||null);
  if(e.target.closest('[data-table-jump-items]')){document.getElementById('table-manager-items')?.scrollIntoView({block:'start',behavior:'smooth'});return;}
  const managerTab=e.target.closest('[data-table-manager-tab]');if(managerTab){state.tableManagerTab=managerTab.dataset.tableManagerTab;renderTableManager();return;}
  const customer=e.target.closest('[data-table-customer]');if(customer){const field=$('#table-item-form [name="customer"]');if(field){field.value=customer.dataset.tableCustomer;field.focus();}return;}
  const pick=e.target.closest('[data-table-pick]');if(pick){state.tableSelectedProduct=Number(pick.dataset.tablePick);renderTableManager();return;}
  if(e.target.closest('[data-table-change-product]')){state.tableSelectedProduct=null;renderTableManager();return;}
  const removeItem=e.target.closest('[data-table-remove]');if(removeItem)return confirmTableItemRemoval(removeItem);
  const assignOrder=e.target.closest('[data-table-assign]');if(assignOrder)return assignTableOrder(Number(assignOrder.dataset.tableAssign));
  const confirmRemove=e.target.closest('[data-table-remove-confirm]');
  if(confirmRemove){const qty=Number($('#table-remove-qty').value),number=Number(confirmRemove.dataset.tableNumber);confirmRemove.disabled=true;try{await api(`/api/admin/tables/orders/${confirmRemove.dataset.tableRemoveConfirm}/items/${confirmRemove.dataset.itemIndex}`,{method:'DELETE',body:JSON.stringify({qty})});await refresh();await openTableManager(number,true,'add');toast('Item retirado da conta da mesa.');}catch(error){confirmRemove.disabled=false;toast(error.message);}return;}
  const printLast=e.target.closest('[data-table-print-last]');
  if(printLast){printLast.disabled=true;try{await api(`/api/admin/tables/sessions/${printLast.dataset.tablePrintLast}/print-last`,{method:'POST',body:'{}'});await refresh();toast('Último pedido enviado à fila de impressão.');}catch(error){toast(error.message);}finally{printLast.disabled=false;}return;}
  const reopen=e.target.closest('[data-table-reopen]');if(reopen)return confirmTableReopen(Number(reopen.dataset.tableReopen),Number(reopen.dataset.tableNumber));
  const confirmReopen=e.target.closest('[data-table-reopen-confirm]');
  if(confirmReopen){const number=Number(confirmReopen.dataset.tableNumber);confirmReopen.disabled=true;try{await api(`/api/admin/tables/sessions/${confirmReopen.dataset.tableReopenConfirm}/reopen`,{method:'POST',body:'{}'});await refresh();await openTableManager(number);toast('Atendimento reaberto. Nova conta será impressa ao finalizar novamente.');}catch(error){confirmReopen.disabled=false;toast(error.message);}return;}
  const bill=e.target.closest('[data-table-bill]');if(bill)return showTableBill(bill.dataset.tableBill);
  const tablePeople=e.target.closest('[data-table-people]');if(tablePeople)return showTablePeople(tablePeople.dataset.tablePeople);
  const personBill=e.target.closest('[data-table-person-bill]');if(personBill)return showPersonBill(personBill.dataset.tablePersonBill,personBill.dataset.personName,personBill.dataset.personPaid==='1');
  const personPrint=e.target.closest('[data-table-person-print]');if(personPrint){personPrint.disabled=true;try{const id=Number(personPrint.dataset.tablePersonPrint),name=personPrint.dataset.personName,paid=personPrint.dataset.personPaid==='1';await api(`/api/admin/tables/sessions/${id}/people/print`,{method:'POST',body:JSON.stringify({name,paid})});await refresh(false);const number=state.tableDetail?.session?.id===id?state.tableDetail.number:null;if(!paid&&number&&state.tableDetail.session.status==='open'&&!state.tableDetail.closures?.some(item=>item.customer_key===name.trim().toLocaleLowerCase('pt-BR')))confirmPersonAfterPrint(id,name,number);else toast('Conta individual enviada à fila de impressão.');}catch(error){toast(error.message);}finally{personPrint.disabled=false;}return;}
  const personClose=e.target.closest('[data-table-person-close]');if(personClose){personClose.disabled=true;try{await api(`/api/admin/tables/sessions/${personClose.dataset.tablePersonClose}/people/close`,{method:'POST',body:JSON.stringify({name:personClose.dataset.personName})});await refresh();await openTableManager(Number(personClose.dataset.tableNumber),true,'people');toast(`Conta de ${personClose.dataset.personName} finalizada. Registre o pagamento quando receber.`);}catch(error){personClose.disabled=false;toast(error.message);}return;}
  const personReopen=e.target.closest('[data-table-person-reopen]');if(personReopen){personReopen.disabled=true;try{await api(`/api/admin/tables/sessions/${personReopen.dataset.tablePersonReopen}/people/reopen`,{method:'POST',body:JSON.stringify({name:personReopen.dataset.personName})});await refresh();await openTableManager(state.tableDetail.number,true,'people');toast(`Conta de ${personReopen.dataset.personName} reaberta.`);}catch(error){personReopen.disabled=false;toast(error.message);}return;}
  const personPay=e.target.closest('[data-table-person-pay]');if(personPay)return tablePersonPayment(personPay.dataset.tablePersonPay,personPay.dataset.personName);
  const close=e.target.closest('[data-table-close]');if(close)return confirmTableClose(close.dataset.tableClose);
  const payment=e.target.closest('[data-table-pay]');if(payment)return tablePayment(payment.dataset.tablePay);
  const finish=e.target.closest('[data-table-close-confirm]');
  if(finish){try{await api(`/api/admin/tables/sessions/${finish.dataset.tableCloseConfirm}/close`,{method:'POST',body:'{}'});closeModal();await refresh();const table=state.data.tables.find(item=>Number(item.session?.id)===Number(finish.dataset.tableCloseConfirm));if(table)await openTableManager(table.number,true,'people');toast('Atendimento finalizado. Conta enviada à fila de impressão.');}catch(error){toast(error.message);}return;}
  const reprint=e.target.closest('[data-table-reprint]');
  if(reprint){try{await api(`/api/admin/tables/sessions/${reprint.dataset.tableReprint}/reprint`,{method:'POST',body:'{}'});await refresh();toast('Nova via da conta enviada à fila.');}catch(error){toast(error.message);}}
});
document.addEventListener('input',e=>{
  if(e.target.id==='table-responsible'){state.tableResponsible=e.target.value;return;}
  if(e.target.id!=='table-product-search')return;
  state.tableSearch=e.target.value;
  $('#table-product-results').innerHTML=tableProductResults();
});
document.addEventListener('input',e=>{
  if(e.target.id!=='table-person-filter')return;
  const key=e.target.value.trim().toLocaleLowerCase('pt-BR');
  document.querySelectorAll('[data-table-person]').forEach(card=>{card.hidden=!card.dataset.tablePerson.includes(key);});
  document.querySelectorAll('[data-table-order-person]').forEach(card=>{card.hidden=!!key&&!card.dataset.tableOrderPerson.includes(key);});
});
document.addEventListener('submit',async e=>{
  if(e.target.id!=='table-assign-form')return;
  e.preventDefault();
  const form=e.target,orderId=Number(form.elements.orderId.value),customer=form.elements.customer.value.trim(),number=state.tableDetail.number;
  const button=form.querySelector('[type=submit]');button.disabled=true;
  try{await api(`/api/admin/tables/orders/${orderId}/customer`,{method:'PATCH',body:JSON.stringify({customer})});await refresh();await openTableManager(number,true,'add');toast(`Pedido atribuído a ${customer}.`);}catch(error){button.disabled=false;toast(error.message);}
});
document.addEventListener('submit',async e=>{
  if(e.target.id!=='table-item-form')return;
  e.preventDefault();
  const form=e.target,number=state.tableDetail.number,submitter=e.submitter;
  const payload={productId:Number(form.elements.productId.value),qty:Number(form.elements.qty.value),extras:[...form.querySelectorAll('[data-extra-id]:checked')].map(input=>input.dataset.extraId),note:form.elements.note.value,customer:form.elements.customer.value.trim(),responsible:$('#table-responsible')?.value.trim()||state.tableDetail.session?.responsible||'',print:submitter?.value!=='no'};
  if(submitter)submitter.disabled=true;
  try{await api(`/api/admin/tables/${number}/items`,{method:'POST',body:JSON.stringify(payload)});await refresh();await openTableManager(number,true,'add');toast(payload.print?'Item lançado e comanda enviada à cozinha.':'Item lançado sem impressão.');}
  catch(error){if(submitter)submitter.disabled=false;toast(error.message);}
});
document.addEventListener('submit',async e=>{
  if(e.target.id!=='table-payment-form')return;
  e.preventDefault();
  const data=Object.fromEntries(new FormData(e.target).entries());
  try{await api(`/api/admin/tables/sessions/${data.sessionId}/pay`,{method:'POST',body:JSON.stringify({method:data.method})});closeModal();await refresh();toast('Pagamento registrado. Mesa liberada.');}catch(error){toast(error.message);}
});
document.addEventListener('submit',async e=>{
  if(e.target.id!=='table-person-payment-form')return;
  e.preventDefault();
  const data=Object.fromEntries(new FormData(e.target).entries());
  const button=e.target.querySelector('[type=submit]');button.disabled=true;
  try{const result=await api(`/api/admin/tables/sessions/${data.sessionId}/people/pay`,{method:'POST',body:JSON.stringify({name:data.name,method:data.method})});await refresh();modal(`<div class="modal-title"><h2>Pagamento registrado</h2><button class="icon-close" data-modal-close>×</button></div><p>${esc(data.name)} pagou ${money(result.amount)}. ${result.tablePaid?'Mesa quitada e liberada.':'O restante da mesa continua em aberto.'}</p><div class="table-add-actions"><button class="btn btn-primary btn-small" data-table-person-print="${data.sessionId}" data-person-name="${esc(data.name)}" data-person-paid="1">Imprimir comprovante individual</button>${!result.tablePaid&&data.tableNumber?`<button class="btn btn-outline btn-small" data-table-manage="${data.tableNumber}">Ver saldo da mesa</button>`:''}</div>`);}
  catch(error){button.disabled=false;toast(error.message);}
});
document.addEventListener('submit',async e=>{if(e.target.id==='schedule-form'){e.preventDefault();const f=e.target;const b=Object.fromEntries(new FormData(f).entries());b.openOrders=f.elements.openOrders.checked?'true':'false';for(const k of ['deliveryFeeNear','deliveryFeeMiddle','deliveryFeeFar'])b[k]=String(Math.round(Number(b[k])*100));try{await api('/api/admin/settings',{method:'PUT',body:JSON.stringify(b)});await refresh();toast('Horários e operação atualizados.');}catch(err){toast(err.message);}}if(e.target.id==='printer-form'){e.preventDefault();const b=Object.fromEntries(new FormData(e.target).entries());try{await api('/api/admin/settings',{method:'PUT',body:JSON.stringify(b)});await refresh();toast('Configuração da impressora salva.');}catch(err){toast(err.message);}}});
document.addEventListener('click',async e=>{
  const move=e.target.closest('[data-calendar-move]');
  if(move){const d=new Date(`${state.calendarMonth}-01T12:00:00Z`);d.setUTCMonth(d.getUTCMonth()+Number(move.dataset.calendarMove));const month=d.toISOString().slice(0,7);try{const result=await api(`/api/admin/calendar?month=${month}`);state.calendarMonth=month;state.calendarDays=result.days;renderView(false);}catch(error){toast(error.message);}return;}
  const del=e.target.closest('[data-special-delete]');
  if(del){try{await api(`/api/admin/calendar?date=${encodeURIComponent(del.dataset.specialDelete)}`,{method:'DELETE'});await refresh(false);const result=await api(`/api/admin/calendar?month=${state.calendarMonth}`);state.calendarDays=result.days;renderView(false);toast('Data manual removida.');}catch(error){toast(error.message);}}
});
document.addEventListener('submit',async e=>{
  if(e.target.id!=='special-date-form')return;e.preventDefault();const payload=Object.fromEntries(new FormData(e.target).entries());
  try{await api('/api/admin/calendar',{method:'PUT',body:JSON.stringify(payload)});await refresh(false);const result=await api(`/api/admin/calendar?month=${state.calendarMonth}`);state.calendarDays=result.days;renderView(false);toast('Data salva no calendário.');}catch(error){toast(error.message);}
});
document.addEventListener('submit',async e=>{
  if(e.target.id!=='time-block-form')return;
  e.preventDefault();const payload=Object.fromEntries(new FormData(e.target).entries());
  try{await api('/api/admin/time-blocks',{method:'PUT',body:JSON.stringify(payload)});await refresh(false);const result=await api(`/api/admin/calendar?month=${state.calendarMonth}`);state.calendarDays=result.days;renderView(false);toast('Horário bloqueado. Os pedidos reabrem automaticamente ao fim da pausa.');}catch(error){toast(error.message);}
});
document.addEventListener('click',async e=>{
  const button=e.target.closest('[data-time-block-delete]');if(!button)return;
  try{await api(`/api/admin/time-blocks?id=${encodeURIComponent(button.dataset.timeBlockDelete)}`,{method:'DELETE'});await refresh(false);const result=await api(`/api/admin/calendar?month=${state.calendarMonth}`);state.calendarDays=result.days;renderView(false);toast('Bloqueio removido.');}catch(error){toast(error.message);}
});
document.addEventListener('submit',async e=>{
  if(e.target.id!=='infinitepay-form')return;
  e.preventDefault();
  const infinitePayHandle=e.target.elements.infinitePayHandle.value.trim().replace(/^\$/,'');
  try{await api('/api/admin/settings',{method:'PUT',body:JSON.stringify({infinitePayHandle})});await refresh();toast('InfiniteTag atualizada.');}
  catch(error){toast(error.message);}
});
document.addEventListener('input',e=>{if(e.target.id!=='product-search')return;state.productSearch=e.target.value.toLowerCase();const pos=e.target.selectionStart;renderView(false);const input=$('#product-search');input.focus();input.setSelectionRange(pos,pos);});
document.addEventListener('change',e=>{if(e.target.id==='product-period'){state.productPeriod=e.target.value;renderView(false);}if(e.target.id==='show-inactive'){state.showInactive=e.target.checked;renderView(false);}});
document.addEventListener('toggle',e=>{if(e.target.matches?.('.category-order-panel'))state.categoryOrderOpen=e.target.open;},true);
document.addEventListener('click',async e=>{
  const move=e.target.closest('[data-move-category]');
  if(move){
    const index=Number(move.dataset.moveCategory),next=index+Number(move.dataset.direction),order=categoryOrder();
    if(next<0||next>=order.length)return;
    [order[index],order[next]]=[order[next],order[index]];
    state.categoryOrderOpen=true;renderView(false);
    $(`[data-move-category="${next}"][data-direction="${move.dataset.direction}"]`)?.focus();
    return;
  }
  if(e.target.closest('#cancel-category-order')){state.categoryOrderDraft=null;state.categoryOrderOpen=true;renderView(false);return;}
  const save=e.target.closest('#save-category-order');
  if(save){save.disabled=true;try{
    await api('/api/admin/settings',{method:'PUT',body:JSON.stringify({menuCategoryOrder:JSON.stringify(categoryOrder())})});
    state.categoryOrderDraft=null;await refresh();toast('Ordem das seções atualizada no cardápio.');
  }catch(error){save.disabled=false;toast(error.message);} }
});
function shouldRefreshView(){return ['overview','orders_online','orders_in_person','orders_archive','tables','printing','reports'].includes(state.view)&&$('#admin-modal-backdrop').classList.contains('hidden')&&document.activeElement?.id!=='archive-search'&&!document.activeElement?.closest('#printer-form');}
async function pollDashboard(){if(state.polling||document.hidden||state.data?.period==='closed')return;state.polling=true;try{if(state.view==='printing')await listPrinters(false,false);await refreshLive(shouldRefreshView());if(state.view==='revenue'&&Date.now()-state.revenueLoadedAt>60000)await loadRevenue(false);}catch{}finally{state.polling=false;}}
function startPolling(){clearTimeout(state.timer);state.timer=null;if(!state.data||state.data.period==='closed'||$('#admin-app').classList.contains('hidden'))return;const interval=['orders_online','orders_in_person','tables','printing'].includes(state.view)?30000:60000;state.timer=setTimeout(async()=>{state.timer=null;await pollDashboard();if(!$('#admin-app').classList.contains('hidden'))startPolling();},interval);}
function scheduleShiftCheck(){clearTimeout(state.shiftTimer);state.shiftTimer=null;const delay=Number(state.data?.nextTransitionMs);if(!Number.isFinite(delay)||delay<=0)return;state.shiftTimer=setTimeout(async()=>{state.shiftTimer=null;const wasOpen=state.data?.period!=='closed';if(wasOpen&&state.data?.settings?.periodOverride==='auto'){
    const untilOpen=Number(state.data.nextOpeningMs)-delay;
    state.data.period='closed';startPolling();
    if(Number.isFinite(untilOpen)&&untilOpen>0)state.shiftTimer=setTimeout(()=>refresh(true,false).catch(()=>{}),untilOpen);
    return;
  }
  try{await refreshLive(shouldRefreshView());}catch{if(!wasOpen)state.shiftTimer=setTimeout(()=>refresh(true,false).catch(()=>{}),60000);}
},delay);}
document.addEventListener('click',async event=>{
  const monthlyPay=event.target.closest('[data-monthly-pay]');
  if(monthlyPay){monthlyPay.disabled=true;try{const result=await api(`/api/admin/monthly/${monthlyPay.dataset.monthlyPay}/checkout`,{method:'POST',body:'{}'});location.href=result.url;}catch(error){monthlyPay.disabled=false;toast(error.message);}return;}
  if(event.target.closest('#refresh-monthly')){await loadMonthly();return;}
  const sound=event.target.closest('.order-sound-toggle');
  if(sound){state.orderSoundEnabled=!state.orderSoundEnabled;sound.classList.toggle('enabled',state.orderSoundEnabled);sound.setAttribute('aria-pressed',String(state.orderSoundEnabled));sound.textContent=state.orderSoundEnabled?'♪ Som ligado':'♪ Ligar som';if(state.orderSoundEnabled)playOrderSound();return;}
  const sync=event.target.closest('#orders-refresh');
  if(sync){sync.disabled=true;try{await refresh(true,false);toast('Pedidos sincronizados.');}catch(error){toast(error.message);}finally{sync.disabled=false;}}
});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state.timer)pollDashboard();});
(async()=>{try{await api('/api/admin/session');await enterAdmin();}catch{}})();
