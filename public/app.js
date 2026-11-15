const $=s=>document.querySelector(s);
const money=n=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format((Number(n)||0)/100);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const statusText={awaiting_payment:'Aguardando pagamento',received:'Pedido recebido',preparing:'Em preparo',ready:'Pronto para você',on_the_way:'A caminho',delivered:'Entregue',cancelled:'Cancelado'};
const menuTwo=document.body.classList.contains('menu-two');
const tableParams=new URLSearchParams(location.search);
const tableMode=!menuTwo&&location.pathname==='/cardapio'&&tableParams.has('mesa');
const tableNumber=Number(tableParams.get('mesa'));
const tableCode=tableParams.get('codigo')||'';
const cartStorageKey=tableMode?`yume_table_cart_${tableNumber}`:'yume_cart';
const menuReturnPath='/cardapio';
if(location.pathname==='/cardapio')localStorage.setItem('yume_menu_mode','01');
const state={bootstrap:null,category:'Todos',sectionActiveCategory:'Todos',sectionLockUntil:0,periodFilter:'all',query:'',cart:JSON.parse(localStorage.getItem(cartStorageKey)||'[]'),coupon:null,checkout:false,fulfillment:tableMode?'table':'delivery',neighborhood:'',neighborhoodName:'',table:null,tableError:'',track:null,trackTimer:null,periodTimer:null};
const menuUsesSections=()=>!!document.querySelector('#menu-grid')&&window.matchMedia('(max-width:760px)').matches;
const pageThemes={
  breakfast:{
    title:'Café da manhã regional',announcement:'CAFÉ DA MANHÃ REGIONAL · PALMARES',intro:'CAFÉ REGIONAL EM PALMARES',heroTitle:'O melhor da manhã<br><em>é feito aqui.</em>',heroDescription:'Cuscuz recheado, macaxeira com carne de sol, tapioca rendada e café fresquinho. Sua manhã começa aqui.',heroImage:'/assets/cuscuz-recheado-1.jpeg',heroSide:'CAFÉ DA MANHÃ REGIONAL · YUME',heroProof:'Sabores da nossa terra, preparados com carinho',menuLink:'Ver café da manhã',features:[['Feito pela manhã','Pratos regionais fresquinhos'],['Do seu jeito','Escolha seus favoritos'],['Acompanhe tudo','Do pedido à entrega']],teaserEyebrow:'CAFÉ DA MANHÃ REGIONAL',teaserTitle:'Da nossa cozinha<br><em>para sua manhã.</em>',teaserDescription:'Cuscuz, macaxeira, tapioca e outros sabores regionais para começar o dia com vontade de repetir.',teaserImage:'/assets/macaxeira-carne-sol.jpeg',teaserAlt:'Macaxeira com carne de sol da Yume',experienceEyebrow:'A MANHÃ YUME',experienceTitle:'Um começo de dia<br><em>bem regional.</em>',experienceDescription:'O aroma do café, o cuscuz quentinho e os ingredientes da nossa terra. Aqui, cada manhã ganha sabor de casa.',experienceImage:'/assets/tapioca-rendada.jpeg',experienceAlt:'Tapioca rendada da Yume',experienceSeal:'SABOR DA NOSSA TERRA',closingEyebrow:'SUA MANHÃ COMEÇA AQUI',closingTitle:'Seu café regional<br>está <em>a um clique.</em>',closingDescription:'Escolha o que vai deixar sua manhã mais gostosa.',closingImage:'/assets/cuscuz-recheado-2.jpeg',footer:'O sabor da nossa terra para começar bem o dia.',bannerEyebrow:'CAFÉ DA MANHÃ REGIONAL',bannerTitle:'Café regional, <em>do nosso jeito.</em>',bannerDescription:'Cuscuz, macaxeira, tapioca e cafés para uma manhã regional.',sectionEyebrow:'CARDÁPIO DA MANHÃ',sectionTitle:'O dia começa <em>aqui.</em>',sectionDescription:'Escolha seus pratos regionais e acompanhe o pedido em cada etapa.'
  },
  dinner:{
    title:'Sushi e jantar',announcement:'SUSHI E JANTAR · PALMARES',intro:'SUSHI E JANTAR EM PALMARES',heroTitle:'Sua noite<br><em>merece mais.</em>',heroDescription:'Sushi, combinados, pratos quentes e jantar regional para transformar a sua noite em um momento especial.',heroImage:'/assets/hero-sushi.png',heroSide:'SUSHI E JANTAR · YUME',heroProof:'Uma noite feita para saborear cada momento',menuLink:'Ver sushi e jantar',features:[['Sushi feito na hora','Frescor em cada peça'],['Jantar completo','Pratos quentes e regionais'],['Acompanhe tudo','Do pedido à entrega']],teaserEyebrow:'SUSHI E JANTAR',teaserTitle:'A noite pede<br><em>algo especial.</em>',teaserDescription:'Explore combinados, entradas japonesas e pratos quentes para escolher exatamente o que sua noite merece.',teaserImage:'/assets/sushi.png',teaserAlt:'Combinado de sushi da Yume',experienceEyebrow:'A NOITE YUME',experienceTitle:'Uma noite para<br><em>saborear com calma.</em>',experienceDescription:'Do sushi aos pratos quentes, cada opção é preparada para fazer do jantar uma experiência especial.',experienceImage:'/assets/file-parmegiana-1.jpeg',experienceAlt:'Filé à parmegiana da Yume',experienceSeal:'NOITE PARA SABOREAR',closingEyebrow:'A NOITE CHAMA',closingTitle:'Seu jantar especial<br>está <em>a um clique.</em>',closingDescription:'Sushi ou prato quente: encontre seu favorito da noite.',closingImage:'/assets/talharim-camarao.jpeg',footer:'Sushi, pratos quentes e bons momentos para sua noite.',bannerEyebrow:'SUSHI E JANTAR',bannerTitle:'Escolha o sabor <em>da noite.</em>',bannerDescription:'Sushi, entradas japonesas, pratos quentes e jantar regional em um só cardápio.',sectionEyebrow:'CARDÁPIO DA NOITE',sectionTitle:'A noite começa <em>aqui.</em>',sectionDescription:'Escolha seu sushi ou jantar e acompanhe o pedido em cada etapa.'
  },
  all:{
    title:'Cardápio completo para consulta',announcement:'CARDÁPIO COMPLETO · CONSULTA',bannerEyebrow:'YUME · PALMARES',bannerTitle:'Todos os sabores, <em>um só lugar.</em>',bannerDescription:'Conheça o café regional, o sushi e o jantar. Os pedidos voltam no próximo horário de atendimento.',sectionEyebrow:'CARDÁPIO COMPLETO',sectionTitle:'Explore com <em>calma.</em>',sectionDescription:'Todos os pratos estão disponíveis para consulta. Ao abrir um item, você verá quando poderá pedir.',footer:'Café regional, sushi e jantar feitos com carinho em Palmares.'
  }
};
function toast(msg){const el=$('#toast');el.textContent=msg;el.classList.add('show');clearTimeout(toast.t);toast.t=setTimeout(()=>el.classList.remove('show'),3600);}
async function api(path,options={}){const r=await fetch(path,{headers:{'Content-Type':'application/json'},...options});let d;try{d=await r.json();}catch{d={error:'Erro de conexão.'};}if(!r.ok)throw new Error(d.error||'Não foi possível concluir.');return d;}
function persist(){localStorage.setItem(cartStorageKey,JSON.stringify(state.cart));renderCartBadge();}
function activeProducts(){return state.bootstrap?.products||[];}
function menuCategoryOrder(){try{const value=JSON.parse(state.bootstrap?.settings?.menuCategoryOrder||'[]');return Array.isArray(value)?value:[];}catch{return [];}}
function cartOptionsValid(item,product){
  if(!product||!Array.isArray(item.extras))return false;
  const allowed=product.extras||[];
  if(item.extras.some(id=>!allowed.some(extra=>extra.id===id)))return false;
  return [...new Set(allowed.map(extra=>extra.requiredGroup).filter(Boolean))].every(group=>item.extras.filter(id=>allowed.some(extra=>extra.id===id&&extra.requiredGroup===group)).length===1);
}
function canOrderNow(){return !!state.bootstrap?.acceptingOrders&&(!tableMode||!!state.table&&!state.tableError&&state.table.session?.status!=='billing');}
function renderTableContext(){
  const el=$('#table-context');if(!el||!tableMode)return;
  el.classList.remove('hidden');
  if(state.tableError){el.innerHTML=`<span class="table-context-kicker">ATENDIMENTO NA MESA</span><h2>QR Code não reconhecido</h2><p>${esc(state.tableError)} Peça ajuda à equipe.</p>`;return;}
  const table=state.table,session=table?.session,closed=session?.status==='billing';
  const orders=table?.orders||[];
  el.innerHTML=`<div><span class="table-context-kicker">YUME · ATENDIMENTO NO SALÃO</span><h2>Mesa ${String(tableNumber).padStart(2,'0')}</h2><p>${closed?'A conta foi fechada. Faça o acerto com a equipe.':session?'Escolha mais pratos. Cada pedido será enviado à cozinha e somado à sua mesa.':'Escolha seus pratos. O pagamento será feito ao final, com a equipe.'}</p></div><div class="table-context-account"><strong>${closed?'Conta a pagar':'Consumo da mesa'} · ${money(table?.total||0)}</strong><small>${orders.length} pedido(s) ${closed?'· aguardando pagamento':'· comanda compartilhada'}</small>${orders.length?`<details><summary>Ver itens consumidos</summary>${orders.flatMap(order=>order.items.map(item=>`<div><span>${item.qty}× ${esc(item.name)}</span><b>${money(item.lineTotal)}</b></div>`)).join('')}</details>`:''}</div>`;
}
async function refreshTable(){
  if(!tableMode)return;
  try{state.table=await api(`/api/tables/${tableNumber}?codigo=${encodeURIComponent(tableCode)}`);state.tableError='';}
  catch(error){state.table=null;state.tableError=error.message;}
  renderTableContext();
  if($('#cart-drawer')?.classList.contains('open')&&!state.checkout)renderCart();
}
function cartItemTotal(i){const p=activeProducts().find(x=>x.id===i.productId);if(!p)return 0;const extras=(p.extras||[]).filter(x=>i.extras.includes(x.id));return (p.price+extras.reduce((n,x)=>n+x.price,0))*i.qty;}
function cartSubtotal(){return state.cart.reduce((n,i)=>n+cartItemTotal(i),0);}
function cartDiscount(){return state.coupon?Math.round(cartSubtotal()*state.coupon.percent/100):0;}
function deliveryFee(){return state.fulfillment==='delivery'?(state.bootstrap?.deliveryNeighborhoods||[]).find(zone=>zone.id===state.neighborhood)?.fee||0:0;}
function cartTotal(){return cartSubtotal()-cartDiscount()+deliveryFee();}
function renderCartBadge(){const count=state.cart.reduce((n,i)=>n+i.qty,0);$('#header-count').textContent=count;$('#drawer-count').textContent=`(${count})`;$('#mobile-count').textContent=`${count} ${count===1?'item':'itens'}`;$('#mobile-total').textContent=`${money(cartSubtotal())} →`;$('#mobile-cart').classList.toggle('hidden',!count);if(menuTwo){const bottomCount=$('#menu-two-bottom-count');bottomCount.textContent=count;bottomCount.classList.toggle('hidden',!count);if(state.bootstrap&&!state.checkout){renderCart();syncMenuTwoCart();}}}
function syncMenuTwoCart(){if(!menuTwo)return;const drawer=$('#cart-drawer');if(matchMedia('(min-width: 981px)').matches){drawer.classList.remove('open');drawer.setAttribute('aria-hidden','false');$('#overlay').classList.remove('open');$('#overlay').classList.add('hidden');document.body.style.overflow='';}else if(!drawer.classList.contains('open'))drawer.setAttribute('aria-hidden','true');}
function openPanel(id){$('#overlay').classList.remove('hidden');requestAnimationFrame(()=>$('#overlay').classList.add('open'));document.body.style.overflow='hidden';const el=$(id);el.classList.add('open');el.setAttribute('aria-hidden','false');if(id==='#cart-drawer')renderCart();if(window.gsap&&id!=='#cart-drawer')gsap.fromTo(el.firstElementChild,{opacity:0,y:25},{opacity:1,y:0,duration:.35,ease:'power2.out'});}
function closePanels(){document.querySelectorAll('.modal-shell.open,.cart-drawer.open').forEach(el=>{el.classList.remove('open');el.setAttribute('aria-hidden','true')});$('#overlay').classList.remove('open');setTimeout(()=>$('#overlay').classList.add('hidden'),240);document.body.style.overflow='';}
function periodCopy(){
  const {period,plan,settings,localTime,nextOpening,acceptingOrders}=state.bootstrap;
  const label=period==='breakfast'?'Café da manhã':period==='dinner'?'Sushi & jantar':plan.sunday?'Fechado aos domingos':'Cardápio para consulta';
  const hours=period==='breakfast'?`${plan.breakfastStart}–${plan.breakfastEnd}`:`${plan.dinnerStart}–${plan.dinnerEnd}`;
  const note=plan.sunday?'Domingo em Palmares':plan.holiday?`Feriado · ${plan.holiday.name}`:'Palmares · PE';
  const availability=$('#availability');
  if(availability)availability.innerHTML=`<small>${esc(note.toUpperCase())} · ${esc(localTime)}</small><strong><i class="status-dot ${!acceptingOrders?'closed':''}"></i> ${esc(label)}</strong><p>${!acceptingOrders?(period==='closed'?`Pedidos reabrem: ${esc(nextOpening)}`:'Pedidos pausados pelo restaurante'):settings.demoOverride?'Pedidos disponíveis agora':`Aceitando pedidos · ${esc(hours)}`}</p>`;
}
function adaptPage(){
  if(!state.bootstrap)return;
  const b=state.bootstrap,closed=b.period==='closed',morning=b.period==='breakfast',theme=pageThemes[b.browsePeriod]||pageThemes.all;
  if(closed&&!$('#menu-grid')){location.replace('/cardapio');return;}
  const setText=(selector,value)=>{const el=$(selector);if(el)el.textContent=value;};
  const setHtml=(selector,value)=>{const el=$(selector);if(el)el.innerHTML=value;};
  const opening=b.nextOpening.replace(/^Hoje/,'hoje').replace(/^Amanhã/,'amanhã').replace(/^Na /,'na ');
  const status=b.acceptingOrders?'Aceitando pedidos agora':b.period==='closed'?b.plan.sunday?`Domingo fechado para pedidos · Reabrimos ${opening}`:`Pedidos reabrem ${opening}`:'Pedidos pausados pelo restaurante';
  const action=b.acceptingOrders?'Fazer meu pedido':'Explorar cardápio';
  document.body.classList.toggle('morning-theme',morning);
  document.body.classList.toggle('dinner-theme',b.period==='dinner');
  document.body.classList.toggle('closed-theme',closed);
  document.body.classList.toggle('orders-closed',!b.acceptingOrders);
  document.title=`${theme.title} | Yume · Palmares`;
  const meta=$('meta[name="description"]');if(meta)meta.content=`${theme.title} da Yume em Palmares, PE. ${theme.bannerDescription}`;
  setText('.announcement-copy',theme.announcement);
  setText('.nav-menu-label',theme.title);
  setText('.footer-menu-label',theme.title);
  setText('.footer-description',theme.footer);
  setHtml('.hero-intro',`<span class="eyebrow-line"></span> ${theme.intro}`);
  setHtml('.hero-title',theme.heroTitle);
  setText('.hero-description',theme.heroDescription);
  setText('.hero-side-label',theme.heroSide);
  setText('.hero-proof-copy',theme.heroProof);
  setHtml('.hero-menu-link',`${theme.menuLink} <span>↗</span>`);
  setText('.hero-service-status',status);
  const hero=$('.hero-image');if(hero)hero.style.backgroundImage=`url('${theme.heroImage}')`;
  document.querySelectorAll('.feature-strip>div').forEach((item,index)=>{const copy=theme.features?.[index];if(copy){item.querySelector('.feature-title').textContent=copy[0];item.querySelector('.feature-detail').textContent=copy[1];}});
  setText('.teaser-eyebrow',theme.teaserEyebrow);
  setHtml('.home-menu-teaser h2',theme.teaserTitle);
  setText('.home-menu-teaser p',theme.teaserDescription);
  setHtml('.teaser-link',`${theme.menuLink} <span>↗</span>`);
  const teaser=$('.home-menu-photo');if(teaser){teaser.src=theme.teaserImage;teaser.alt=theme.teaserAlt;}
  setText('.experience-eyebrow',theme.experienceEyebrow);
  setHtml('.experience h2',theme.experienceTitle);
  setText('.experience-copy p',theme.experienceDescription);
  setHtml('.experience-link',`${theme.menuLink} <span>↗</span>`);
  setText('.experience-seal-copy',theme.experienceSeal);
  const experience=$('.experience-photo');if(experience){experience.style.backgroundImage=`url('${theme.experienceImage}')`;experience.setAttribute('aria-label',theme.experienceAlt);}
  setText('.closing-eyebrow',theme.closingEyebrow);
  setHtml('.closing-cta h2',theme.closingTitle);
  setText('.closing-description',theme.closingDescription);
  setHtml('.closing-link',`${action} <span>↗</span>`);
  const closing=$('.closing-cta');if(closing)closing.style.setProperty('--closing-image',`url('${theme.closingImage}')`);
  const banner=$('.menu-page-banner');if(banner){banner.classList.toggle('morning-banner',morning);banner.classList.toggle('closed-banner',closed);}
  setHtml('.menu-banner-eyebrow',`<span class="eyebrow-line"></span> ${theme.bannerEyebrow}`);
  setHtml('.menu-page-banner h1',theme.bannerTitle);
  setText('.menu-page-banner p',theme.bannerDescription);
  setText('.banner-service-status',status);
  setHtml('.menu-section-eyebrow',`<span class="eyebrow-line"></span> ${theme.sectionEyebrow}`);
  setHtml('.menu-section h2',theme.sectionTitle);
  setText('.menu-section .section-head p',theme.sectionDescription);
  const exceptionalSunday=b.plan.sunday&&!b.plan.closed;
  const sundayHours=[b.plan.breakfastOpen?`café ${b.plan.breakfastStart}–${b.plan.breakfastEnd}`:'',b.plan.dinnerOpen?`sushi e jantar ${b.plan.dinnerStart}–${b.plan.dinnerEnd}`:''].filter(Boolean).join(' · ');
  const hours=exceptionalSunday?`Abertura excepcional neste domingo · ${sundayHours}`:closed?`Café regional: seg–sáb ${b.settings.breakfastStart}–${b.settings.breakfastEnd}; feriados ${b.settings.holidayBreakfastStart}–${b.settings.holidayBreakfastEnd} · Sushi e jantar: seg–sáb ${b.settings.dinnerStart}–${b.settings.dinnerEnd} · Domingos fechados para pedidos`:morning?`Café regional: seg–sáb ${b.settings.breakfastStart}–${b.settings.breakfastEnd}; feriados ${b.settings.holidayBreakfastStart}–${b.settings.holidayBreakfastEnd} · Domingos fechados`:`Sushi e jantar: seg–sáb ${b.settings.dinnerStart}–${b.settings.dinnerEnd} · Domingos fechados`;
  document.querySelectorAll('.service-hours').forEach(el=>el.textContent=hours);
  if(menuTwo){setText('.menu-two-tagline',closed?'Café regional, sushi e jantar para consultar com calma.':morning?'Café da manhã regional feito com carinho para começar o dia.':'Sushi e jantar preparados para a sua noite.');const fees=(b.deliveryNeighborhoods||[]).map(zone=>zone.fee);setText('#menu-two-delivery-fee',fees.length?`Entrega conforme o bairro · ${money(Math.min(...fees))} a ${money(Math.max(...fees))}`:'Consulte a taxa ao escolher seu bairro');}
  document.body.classList.add('theme-ready');
  const homeCombo=$('#home-combo'),featured=b.products?.find(product=>product.isCombo&&product.popular);
  if(homeCombo){homeCombo.classList.toggle('hidden',!featured);homeCombo.innerHTML=featured?`<img src="${esc(featured.image)}" alt="${esc(featured.name)}"><div><span class="eyebrow">OFERTA DA CASA · ${featured.period==='breakfast'?'CAFÉ REGIONAL':'SUSHI E JANTAR'}</span><h2>${esc(featured.name)}</h2><p>${esc(featured.description)}</p><div class="combo-parts">${featured.comboComponents.map(part=>`<span>${part.qty}× ${esc(part.name)}</span>`).join('')}</div><div class="combo-prices"><del>${money(featured.originalPrice)}</del><strong>${money(featured.price)}</strong></div><a class="btn btn-primary" href="/cardapio">Ver combo <span>↗</span></a></div>`:'';}
}
function renderMenu(){
  if(!state.bootstrap)return;
  adaptPage();
  if(!$('#menu-grid'))return;
  periodCopy();
  const closed=state.bootstrap.period==='closed',products=activeProducts(),tabs=$('#period-tabs');
  if(closed){
    tabs.classList.remove('hidden');
    tabs.innerHTML=[['all','Todos os itens'],['breakfast','Café regional'],['dinner','Sushi e jantar']].map(([id,label])=>`<button data-period-filter="${id}" role="tab" aria-selected="${state.periodFilter===id}" class="${state.periodFilter===id?'active':''}">${label}</button>`).join('');
  }else{state.periodFilter='all';tabs.classList.add('hidden');}
  const preferred=menuCategoryOrder(),categoryRank=name=>{const index=preferred.indexOf(name);return index<0?preferred.length:index;};
  const scoped=products.filter(p=>!closed||state.periodFilter==='all'||p.period===state.periodFilter||p.period==='both').sort((a,b)=>categoryRank(a.category)-categoryRank(b.category));
  const categories=['Todos',...[...new Set(scoped.map(p=>p.category))].sort((a,b)=>categoryRank(a)-categoryRank(b))];
  if(!categories.includes(state.category))state.category='Todos';
  if(!categories.includes(state.sectionActiveCategory))state.sectionActiveCategory='Todos';
  const spotlight=$('#combo-spotlight'),featured=scoped.find(p=>p.isCombo&&p.popular);
  if(spotlight){const visible=!!featured&&state.category==='Todos'&&!state.query;spotlight.classList.toggle('hidden',!visible);spotlight.innerHTML=visible?`<img src="${esc(featured.image)}" alt="${esc(featured.name)}"><div><span class="eyebrow dark-eyebrow">COMBO EM DESTAQUE · ${featured.period==='breakfast'?'CAFÉ REGIONAL':'SUSHI E JANTAR'}</span><h2>${esc(featured.name)}</h2><p>${esc(featured.description)}</p><div class="combo-parts">${featured.comboComponents.map(part=>`<span>${part.qty}× ${esc(part.name)}</span>`).join('')}</div><div class="combo-prices"><del>${money(featured.originalPrice)}</del><strong>${money(featured.price)}</strong><small>Economize ${money(featured.originalPrice-featured.price)}</small></div><button class="btn btn-primary" data-combo-open="${featured.id}">${closed?'Ver detalhes':'Adicionar ao carrinho'} <span>↗</span></button></div>`:'';}
  const sectionNavigation=menuUsesSections();
  const categoryTabs=$('#category-tabs'),categoryScroll=categoryTabs.scrollLeft;
  categoryTabs.innerHTML=categories.map(c=>`<button class="${c===(sectionNavigation?state.sectionActiveCategory:state.category)?'active':''}" data-category="${esc(c)}" role="tab" aria-selected="${c===(sectionNavigation?state.sectionActiveCategory:state.category)}">${esc(c)}</button>`).join('');
  categoryTabs.scrollLeft=categoryScroll;
  requestAnimationFrame(updateCategoryArrows);
  const filtered=scoped.filter(p=>(state.category==='Todos'||p.category===state.category)&&`${p.name} ${p.description}`.toLowerCase().includes(state.query));
  const grouped=closed&&state.periodFilter==='all'&&state.category==='Todos'&&!state.query;
  const shown=grouped?[...filtered].sort((a,b)=>({dinner:0,both:1,breakfast:2}[a.period]-{dinner:0,both:1,breakfast:2}[b.period])||categoryRank(a.category)-categoryRank(b.category)):filtered;
  let lastGroup='',lastCategory='';
  $('#menu-grid').innerHTML=shown.map(p=>{
    const group=p.period==='breakfast'?'Café da manhã regional':p.period==='dinner'?'Sushi e jantar':'Todos os turnos';
    const divider=grouped&&group!==lastGroup?`<div class="period-divider"><span>${group}</span><small>Cardápio para consulta</small></div>`:'';
    if(group!==lastGroup)lastCategory='';
    lastGroup=group;
    const categoryHeading=sectionNavigation&&p.category!==lastCategory?`<div class="menu-category-heading" data-category-heading="${esc(p.category)}"><strong>${esc(p.category)}</strong></div>`:'';
    lastCategory=p.category;
    return `${divider}${categoryHeading}<article class="product-card ${p.isCombo?'combo-card':''}" data-product="${p.id}" tabindex="0" aria-label="Ver ${esc(p.name)}"><div class="product-image"><img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy">${p.badge?`<span class="product-badge">${esc(p.badge)}</span>`:''}</div><div class="product-body"><span class="product-category">${esc(p.category)}</span><h3>${esc(p.name)}</h3><p>${esc(p.description)}</p>${p.isCombo?`<div class="combo-card-parts">${p.comboComponents.map(part=>`${part.qty}× ${esc(part.name)}`).join(' · ')}</div>`:''}<div class="product-bottom"><strong>${p.isCombo?`<del>${money(p.originalPrice)}</del> ${money(p.price)}`:p.quoteOnly?'Sob consulta':money(p.price)}</strong><button class="add-btn" data-product="${p.id}" aria-label="${closed?'Consultar horário de ': 'Ver detalhes e adicionar '}${esc(p.name)}"><span class="add-btn-symbol">+</span><span class="add-btn-label">Adicionar ao carrinho</span></button></div></div></article>`;
  }).join('');
  $('#menu-empty').classList.toggle('hidden',filtered.length>0);
  $('#menu-empty').innerHTML=products.length?'<strong>Nada por aqui.</strong>Experimente buscar outro sabor.':`<strong>Voltamos em breve.</strong>${esc(state.bootstrap.nextOpening)}`;
  if(window.gsap&&filtered.length)gsap.fromTo('.product-card',{opacity:0,y:18},{opacity:1,y:0,duration:.42,stagger:closed?.006:.02,ease:'power2.out'});
  if(sectionNavigation)requestAnimationFrame(syncMenuCategoryOnScroll);
}
function updateCategoryArrows(){const tabs=$('#category-tabs'),nav=$('.category-nav');if(!tabs||!nav)return;const overflow=tabs.scrollWidth>tabs.clientWidth+2;nav.classList.toggle('has-overflow',overflow);nav.querySelector('[data-category-scroll="-1"]').disabled=!overflow||tabs.scrollLeft<=2;nav.querySelector('[data-category-scroll="1"]').disabled=!overflow||tabs.scrollLeft+tabs.clientWidth>=tabs.scrollWidth-2;}
function highlightMenuCategory(category){const tabs=$('#category-tabs');if(!tabs||state.sectionActiveCategory===category)return;state.sectionActiveCategory=category;tabs.querySelectorAll('[data-category]').forEach(button=>{const selected=button.dataset.category===category;button.classList.toggle('active',selected);button.setAttribute('aria-selected',String(selected));if(selected)tabs.scrollTo({left:button.offsetLeft-tabs.clientWidth/2+button.clientWidth/2,behavior:'smooth'});});}
function menuStickyOffset(){return Math.round(($('.site-header')?.getBoundingClientRect().height||0)+($('.menu-toolbar')?.getBoundingClientRect().height||0)+14);}
function syncMenuCategoryOnScroll(){if(!menuUsesSections()||state.query||Date.now()<state.sectionLockUntil)return;const boundary=menuStickyOffset()+8;let current='Todos';for(const heading of document.querySelectorAll('#menu-grid [data-category-heading]')){if(heading.getBoundingClientRect().top>boundary)break;current=heading.dataset.categoryHeading;}highlightMenuCategory(current);}
function scrollToMenuCategory(category){const needsRender=state.category!=='Todos'||!!state.query;state.category='Todos';state.sectionLockUntil=Date.now()+1200;if(state.query){state.query='';document.querySelectorAll('#menu-search,#menu-two-mobile-search').forEach(input=>input.value='');}if(needsRender)renderMenu();highlightMenuCategory(category);const heading=category==='Todos'?$('#menu-grid'):[...document.querySelectorAll('#menu-grid [data-category-heading]')].find(el=>el.dataset.categoryHeading===category);if(heading)window.scrollTo({top:window.scrollY+heading.getBoundingClientRect().top-menuStickyOffset(),behavior:'smooth'});setTimeout(syncMenuCategoryOnScroll,1300);}
function showProduct(id){
  const p=activeProducts().find(x=>x.id===Number(id));if(!p)return;
  const requiredGroups=[...new Set(p.extras.map(extra=>extra.requiredGroup).filter(Boolean))];
  const requiredChoices=requiredGroups.map((group,index)=>`<fieldset class="required-choice" data-required-group="${esc(group)}"><legend>${esc(group)} <span>Obrigatório · escolha 1</span></legend>${p.extras.filter(extra=>extra.requiredGroup===group).map(extra=>`<label class="extra-line"><span><input type="radio" name="required-choice-${index}" data-extra="${esc(extra.id)}">${esc(extra.name)}</span><strong>${extra.price?`+ ${money(extra.price)}`:'Incluso'}</strong></label>`).join('')}</fieldset>`).join('');
  const optionalExtras=p.extras.filter(extra=>!extra.requiredGroup);
  const closed=!canOrderNow()||p.quoteOnly,photos=p.images?.length?p.images:[p.image],el=$('#product-modal');
  const opening=state.bootstrap.nextOpeningByPeriod?.[p.period]||state.bootstrap.nextOpening?.toLowerCase()||'no próximo horário';
  const unavailableReason=tableMode&&state.tableError?'Leia novamente o QR Code da mesa ou peça ajuda à equipe.':tableMode&&state.table?.session?.status==='billing'?'A conta desta mesa já foi fechada. Fale com a equipe.':state.bootstrap.period==='closed'?`Este prato pode ser pedido ${opening}.`:'Pedidos pausados pelo restaurante.';
  const notice=p.quoteOnly?'Consulte o valor e a disponibilidade com a equipe.':unavailableReason;
  const quantity=`<div class="detail-qty"><button type="button" data-detail-qty-change="-1" aria-label="Diminuir quantidade">−</button><strong data-detail-qty>1</strong><button type="button" data-detail-qty-change="1" aria-label="Aumentar quantidade">+</button></div>`;
  const addButton=`<button type="button" class="btn btn-primary" data-add-product ${closed?'disabled':''}>${closed?'Indisponível agora':`Adicionar <span data-detail-total>${money(p.price)}</span>`}</button>`;
  el.innerHTML=`<div class="product-panel ${closed?'is-unavailable':''}">
    <div class="product-main">
      <div class="product-gallery"><img id="gallery-main" src="${esc(photos[0])}" alt="${esc(p.name)}">${photos.length>1?`<div class="gallery-thumbs">${photos.map((src,i)=>`<button class="gallery-thumb ${i===0?'selected':''}" data-gallery="${i}" aria-label="${i>0&&src===photos[0]?'Detalhe ampliado da mesma foto':`Foto ${i+1} de ${esc(p.name)}`}"><img src="${esc(src)}" alt=""></button>`).join('')}</div>`:''}</div>
      <div class="product-detail"><button class="icon-close" data-close aria-label="Fechar">×</button><span class="eyebrow dark-eyebrow">${esc(p.category)}</span><h3>${esc(p.name)}</h3><p>${esc(p.description)}</p><div class="detail-price">${p.quoteOnly?'Preço sob consulta':p.isCombo?`<del>${money(p.originalPrice)}</del> ${money(p.price)}`:money(p.price)}</div>${p.isCombo?`<div class="combo-detail-parts"><strong>ESTE COMBO INCLUI</strong>${p.comboComponents.map(part=>`<span>${part.qty}× ${esc(part.name)}</span>`).join('')}</div>`:''}${p.badge==='Valor provisório'?'<small class="provisional-note">Preço demonstrativo; pode ser alterado no painel.</small>':''}${closed?`<div class="checkout-note">${esc(notice)}</div>`:''}${requiredChoices}${optionalExtras.length?`<div class="extras-head">DEIXE DO SEU JEITO <small style="font-weight:400;color:#92978e">· opcionais</small></div>${optionalExtras.map(x=>`<div class="extra-line"><label><input type="checkbox" data-extra="${esc(x.id)}">${esc(x.name)}</label><strong>+ ${money(x.price)}</strong></div>`).join('')}`:''}<label class="detail-note">Algum recado para a cozinha?<textarea id="product-note" maxlength="120" placeholder="Ex.: sem cebola, molho à parte..."></textarea></label><div class="detail-actions">${quantity}${addButton}</div></div>
    </div>
    <div class="product-mobile-bar">${closed?`<p class="product-mobile-reason">${esc(notice)}</p>`:''}<div class="product-mobile-controls">${closed?'':quantity}${addButton}</div></div>
  </div>`;
  openPanel('#product-modal');
  el.querySelectorAll('[data-gallery]').forEach(button=>button.onclick=()=>{const i=Number(button.dataset.gallery);const main=el.querySelector('#gallery-main');main.src=photos[i];main.classList.toggle('detail-crop',i>0&&photos[i]===photos[0]);el.querySelectorAll('[data-gallery]').forEach(x=>x.classList.toggle('selected',x===button));});
  let qty=1;
  function updateTotal(){
    el.querySelectorAll('[data-detail-qty]').forEach(node=>node.textContent=qty);
    if(closed)return;
    const extra=[...el.querySelectorAll('[data-extra]:checked')].reduce((n,e)=>n+(p.extras.find(x=>x.id===e.dataset.extra)?.price||0),0);
    el.querySelectorAll('[data-detail-total]').forEach(node=>node.textContent=money((p.price+extra)*qty));
  }
  el.querySelectorAll('[data-detail-qty-change]').forEach(button=>button.onclick=()=>{qty=Math.min(30,Math.max(1,qty+Number(button.dataset.detailQtyChange)));updateTotal();});
  el.querySelectorAll('[data-extra]').forEach(input=>input.onchange=()=>{input.closest('.required-choice')?.classList.remove('needs-choice');updateTotal();});
  el.querySelectorAll('[data-add-product]').forEach(button=>button.onclick=()=>{
    if(closed)return;
    const missing=[...el.querySelectorAll('[data-required-group]')].find(group=>!group.querySelector('[data-extra]:checked'));
    if(missing){missing.classList.add('needs-choice');missing.scrollIntoView({behavior:'smooth',block:'center'});toast(`Escolha uma opção de ${missing.dataset.requiredGroup}.`);return;}
    const extras=[...el.querySelectorAll('[data-extra]:checked')].map(input=>input.dataset.extra),note=$('#product-note').value.trim();
    const key=JSON.stringify([p.id,extras.sort(),note]),old=state.cart.find(item=>item.key===key);
    if(old)old.qty+=qty;else state.cart.push({key,productId:p.id,extras,note,qty});
    persist();closePanels();toast(`${p.name} adicionado ao pedido`);
  });
}
function changeQty(key,diff){const i=state.cart.find(x=>x.key===key);if(!i)return;i.qty+=diff;if(i.qty<1)state.cart=state.cart.filter(x=>x.key!==key);persist();renderCart();}
function removeCartItem(key){state.cart=state.cart.filter(item=>item.key!==key);persist();renderCart();toast('Item removido do carrinho.');}
function cartLines(){return state.cart.map(i=>{const p=activeProducts().find(x=>x.id===i.productId);if(!p)return '';const extra=(p.extras||[]).filter(x=>i.extras.includes(x.id));return `<div class="cart-line"><img src="${esc(p.image)}" alt=""><div><strong>${esc(p.name)}</strong><small>${p.isCombo?p.comboComponents.map(part=>`${part.qty}× ${esc(part.name)}`).join(' · '):extra.map(x=>esc(x.name)).join(', ')}${i.note?` · ${esc(i.note)}`:''}</small><div class="qty-row"><button data-qty="-1" data-key="${encodeURIComponent(i.key)}" aria-label="Diminuir ${esc(p.name)}">−</button><span>${i.qty}</span><button data-qty="1" data-key="${encodeURIComponent(i.key)}" aria-label="Aumentar ${esc(p.name)}">+</button></div></div><div class="cart-line-side"><span class="cart-line-price">${money(cartItemTotal(i))}</span><button type="button" class="cart-remove" data-remove-item="${encodeURIComponent(i.key)}" aria-label="Remover ${esc(p.name)} do carrinho">Excluir</button></div></div>`;}).join('');}
function summary(){return `<div class="cart-summary"><div class="summary-line"><span>Subtotal</span><strong>${money(cartSubtotal())}</strong></div>${state.coupon?`<div class="summary-line"><span>Cupom ${esc(state.coupon.code)}</span><strong>− ${money(cartDiscount())}</strong></div>`:''}<div class="summary-line"><span>Entrega</span><strong>${state.fulfillment==='pickup'?'Retirada sem taxa':!state.neighborhood?'Escolha o bairro':money(deliveryFee())}</strong></div><div class="summary-line total"><span>Total</span><strong>${state.fulfillment==='delivery'&&!state.neighborhood?'A calcular':money(cartTotal())}</strong></div></div>`;}
function renderCart(){const el=$('#cart-content');if(!state.cart.length){state.checkout=false;el.innerHTML=`<div class="cart-empty"><div class="empty-symbol">夢</div><h4>Seu pedido começa aqui.</h4><p>Escolha seus favoritos no cardápio e vamos preparar algo especial para você.</p><button class="btn btn-primary" data-close>Explorar cardápio →</button></div>`;return;}if(!state.checkout){el.innerHTML=`${cartLines()}<div class="coupon-row"><input id="coupon-input" placeholder="TEM UM CUPOM?" value="${esc(state.coupon?.code||'')}"><button id="apply-coupon">APLICAR</button></div>${summary()}<button id="go-checkout" class="btn btn-primary drawer-checkout" ${!state.bootstrap.acceptingOrders?'disabled':''}>${state.bootstrap.acceptingOrders?'Finalizar pedido':'Pedidos indisponíveis'} <span>→</span></button><p class="track-note">${state.bootstrap.acceptingOrders?state.bootstrap.infinitePayConfigured?'Pague online com Pix ou cartão, ou escolha dinheiro na entrega ou retirada.':'Pagamento em dinheiro na entrega ou retirada.':`O cardápio está aberto para consulta. Pedidos reabrem ${esc(state.bootstrap.nextOpening?.replace(/^Hoje/,'hoje').replace(/^Amanhã/,'amanhã').replace(/^Na /,'na ')||'no próximo horário')}.`}</p>`;$('#apply-coupon').onclick=applyCoupon;$('#go-checkout').onclick=()=>{state.checkout=true;renderCart();};return;}el.innerHTML=`<form id="checkout-form" class="checkout-form"><button type="button" id="checkout-back" class="checkout-back">← Voltar ao carrinho</button><h4>Quase lá!</h4><div class="segmented"><button type="button" data-fulfillment="delivery" class="${state.fulfillment==='delivery'?'active':''}">Entrega</button><button type="button" data-fulfillment="pickup" class="${state.fulfillment==='pickup'?'active':''}">Retirada</button></div><div class="form-grid"><label>Seu nome<input name="customer" required minlength="2" autocomplete="name" placeholder="Como podemos chamar você?"></label><label>Celular com DDD<input name="phone" required inputmode="tel" autocomplete="tel" placeholder="(00) 9 0000-0000"></label></div><div id="address-fields" class="${state.fulfillment==='pickup'?'hidden':''}"><label>Endereço completo<input name="address" ${state.fulfillment==='delivery'?'required':''} placeholder="Rua, número e complemento"></label><label style="margin-top:12px">Referência (opcional)<input name="reference" placeholder="Perto de..."></label></div><label>Forma de pagamento<select name="payment"><option>Pix na entrega</option><option>Cartão na entrega</option><option>Dinheiro na entrega</option>${state.bootstrap.infinitePayConfigured?'<option value="InfinitePay">InfinitePay · Pix ou cartão online</option>':'<option value="InfinitePay Demo">InfinitePay · simular pagamento</option>'}</select></label><label>Observações gerais<textarea name="notes" maxlength="350" placeholder="Quer nos contar mais alguma coisa?"></textarea></label><div class="checkout-note">Acompanhe o andamento pelo link salvo neste celular após concluir o pedido.</div>${summary()}<div id="checkout-error" class="form-error"></div><button class="btn btn-primary checkout-confirm" type="submit">Confirmar pedido <span>${state.fulfillment==='delivery'&&!state.neighborhood?'A calcular':money(cartTotal())} →</span></button></form>`;$('#checkout-back').onclick=()=>{state.checkout=false;renderCart()};el.querySelectorAll('[data-fulfillment]').forEach(b=>b.onclick=()=>{const f=new FormData($('#checkout-form'));const old=Object.fromEntries(f.entries());state.fulfillment=b.dataset.fulfillment;renderCart();for(const [k,v] of Object.entries(old)){const input=$(`#checkout-form [name="${k}"]`);if(input)input.value=v;}});$('#checkout-form').onsubmit=submitOrder;}
function syncCashFields(){
  const form=$('#checkout-form');if(!form)return;
  const cash=form.elements.payment?.value==='Dinheiro na entrega';
  const fields=$('#cash-change-fields');if(!fields)return;
  fields.classList.toggle('hidden',!cash);
  const amount=form.elements.cashChangeFor;
  amount.required=cash&&form.elements.needsChange.value==='yes';
  amount.min=(cartTotal()/100).toFixed(2);
  amount.closest('label').classList.toggle('hidden',!amount.required);
}
function setupPaymentFields(){
  const form=$('#checkout-form');if(!form)return;
  const addressFields=form.querySelector('#address-fields');
  if(addressFields){
    const zones=state.bootstrap?.deliveryNeighborhoods||[];
    const label=document.createElement('label');
    label.innerHTML=`Bairro da entrega<select name="neighborhood" ${state.fulfillment==='delivery'?'required':''}><option value="">Selecione seu bairro</option>${zones.map(zone=>`<option value="${esc(zone.id)}" ${zone.id===state.neighborhood?'selected':''}>${esc(zone.name)} · ${money(zone.fee)}</option>`).join('')}</select>`;
    addressFields.prepend(label);
    const customLabel=document.createElement('label');
    customLabel.className='hidden';
    customLabel.innerHTML=`Qual é o seu bairro?<input name="neighborhoodName" maxlength="80" autocomplete="address-level3" placeholder="Digite o nome do bairro" value="${esc(state.neighborhoodName)}">`;
    label.after(customLabel);
    const toggleCustom=()=>{
      const selected=state.fulfillment==='delivery'&&label.querySelector('select').value==='other';
      customLabel.classList.toggle('hidden',!selected);
      customLabel.querySelector('input').required=selected;
    };
    customLabel.querySelector('input').addEventListener('input',event=>{state.neighborhoodName=event.target.value;});
    label.querySelector('select').addEventListener('change',event=>{
      state.neighborhood=event.target.value;
      toggleCustom();
      form.querySelector('.cart-summary').outerHTML=summary();
      form.querySelector('.checkout-confirm span').textContent=`${state.neighborhood?money(cartTotal()):'A calcular'} →`;
      syncCashFields();
    });
    toggleCustom();
  }
  const phone=form.elements.phone;
  if(phone){
    phone.type='tel';
    phone.maxLength=16;
    phone.pattern=String.raw`\([1-9]\d\) 9 \d{4}-\d{4}`;
    phone.title='Informe o DDD e o celular com 11 dígitos.';
    const formatPhone=()=>{
      const raw=phone.value.replace(/\D/g,'');
      const digits=(raw.length===13&&raw.startsWith('55')?raw.slice(2):raw).slice(0,11);
      phone.value=digits.length>7?`(${digits.slice(0,2)}) ${digits.slice(2,3)} ${digits.slice(3,7)}-${digits.slice(7)}`:digits.length>3?`(${digits.slice(0,2)}) ${digits.slice(2,3)} ${digits.slice(3)}`:digits.length>2?`(${digits.slice(0,2)}) ${digits.slice(2)}`:digits?`(${digits}`:'';
    };
    phone.addEventListener('input',formatPhone);
    phone.addEventListener('change',formatPhone);
    formatPhone();
  }
  const select=form.elements.payment;
  select.innerHTML=state.bootstrap.infinitePayConfigured?'<option value="InfinitePay">Pix ou cartão · pagar online</option><option value="Dinheiro na entrega">Dinheiro na entrega ou retirada</option>':'<option value="Dinheiro na entrega">Dinheiro na entrega ou retirada</option>';
  const fields=document.createElement('div');fields.id='cash-change-fields';fields.className='cash-change-fields hidden';
  fields.innerHTML='<label>Vai precisar de troco?<select name="needsChange"><option value="no">Não preciso</option><option value="yes">Sim, preciso de troco</option></select></label><label class="hidden">Troco para quanto? (R$)<input name="cashChangeFor" type="number" min="0" step="0.01" inputmode="decimal" placeholder="Ex.: 100,00"></label>';
  select.closest('label').after(fields);
  select.addEventListener('change',syncCashFields);
  form.elements.needsChange.addEventListener('change',syncCashFields);
  syncCashFields();
  setTimeout(syncCashFields,0);
}
const originalRenderCart=renderCart;
function renderTableCart(){
  if(!state.cart.length){originalRenderCart();return;}
  const el=$('#cart-content'),summary=`<div class="cart-summary"><div class="summary-line"><span>Novos itens · mesa ${String(tableNumber).padStart(2,'0')}</span><strong>${money(cartSubtotal())}</strong></div><div class="summary-line total"><span>Este pedido</span><strong>${money(cartSubtotal())}</strong></div></div>`;
  if(!state.checkout){
    el.innerHTML=`${cartLines()}${summary}<button id="go-checkout" class="btn btn-primary drawer-checkout" ${canOrderNow()?'':'disabled'}>${canOrderNow()?'Enviar pedido à cozinha':'Pedidos indisponíveis'} <span>→</span></button><p class="track-note">Sem cobrança agora. O consumo será somado à conta da mesa e pago ao final.</p>`;
    $('#go-checkout').onclick=()=>{state.checkout=true;renderCart();};return;
  }
  el.innerHTML=`<form id="checkout-form" class="checkout-form"><button type="button" id="checkout-back" class="checkout-back">← Voltar ao pedido</button><div class="eyebrow dark-eyebrow">PEDIDO NA MESA ${String(tableNumber).padStart(2,'0')}</div><h4>Enviar para a cozinha</h4><label>Seu nome<input name="customer" required minlength="2" maxlength="80" autocomplete="given-name" placeholder="Como podemos chamar você?"></label><label>Observações para a cozinha<textarea name="notes" maxlength="350" placeholder="Ex.: sem cebola, ponto da carne..."></textarea></label><div class="checkout-note">Cada novo pedido gera uma comanda na cozinha. O pagamento de todos os itens será feito ao fechar a conta com a equipe.</div>${summary}<div id="checkout-error" class="form-error"></div><button class="btn btn-primary checkout-confirm" type="submit" ${canOrderNow()?'':'disabled'}>Confirmar pedido <span>${money(cartSubtotal())} →</span></button></form>`;
  $('#checkout-back').onclick=()=>{state.checkout=false;renderCart();};
  $('#checkout-form').onsubmit=submitOrder;
}
renderCart=function(){if(tableMode){renderTableCart();return;}originalRenderCart();if(menuTwo&&!state.cart.length&&matchMedia('(min-width: 981px)').matches){$('#cart-content').innerHTML=`<div class="menu-two-cart-empty"><svg viewBox="0 0 48 48" fill="none" aria-hidden="true"><path d="M11 17h26l-2 24H13l-2-24Z" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/><path d="M18 19v-7a6 6 0 0 1 12 0v7" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg><span>Sacola vazia</span></div><div class="menu-two-cart-summary"><div><span>Subtotal</span><b>R$ 0,00</b></div><div><span>Taxa de entrega</span><b>R$ 0,00</b></div><div class="total"><span>Total</span><b>R$ 0,00</b></div></div><div class="menu-two-cart-coupon"><span>⌑</span><div><strong>Tem um cupom?</strong><small>Você poderá aplicá-lo após escolher um item.</small></div></div><button class="menu-two-cart-disabled" type="button" disabled>Sacola vazia</button>`;}setupPaymentFields();};
async function applyCoupon(){const code=$('#coupon-input').value.trim();if(!code){state.coupon=null;renderCart();return;}try{state.coupon=await api('/api/coupon',{method:'POST',body:JSON.stringify({code})});renderCart();toast('Cupom aplicado!');}catch(e){toast(e.message);}}
function confirmInfinitePayGuidance(){
  const dialog=document.createElement('dialog');
  dialog.className='payment-guidance';
  dialog.setAttribute('aria-labelledby','payment-guidance-title');
  dialog.innerHTML=`<div class="payment-guidance-content"><span class="eyebrow dark-eyebrow">ANTES DE PAGAR</span><h3 id="payment-guidance-title">Confirme pelo seu celular</h3><p><strong>Esta é uma medida de segurança da InfinitePay, intermediadora do pagamento.</strong> Ela pode pedir um código enviado por WhatsApp para o número informado no pedido.</p><p>Se ele não chegar, escolha <strong>“Enviar via SMS”</strong> na tela de pagamento. Confira se o celular cadastrado está correto e digite o código somente na página da InfinitePay.</p><div class="payment-guidance-actions"><button type="button" class="btn btn-outline" data-guidance-back>Voltar e conferir</button><button type="button" class="btn btn-primary" data-guidance-continue>Entendi, ir para pagamento →</button></div></div>`;
  document.body.append(dialog);
  return new Promise(resolve=>{
    let settled=false;
    const finish=proceed=>{if(settled)return;settled=true;dialog.close();dialog.remove();resolve(proceed);};
    dialog.querySelector('[data-guidance-back]').onclick=()=>finish(false);
    dialog.querySelector('[data-guidance-continue]').onclick=()=>finish(true);
    dialog.addEventListener('cancel',event=>{event.preventDefault();finish(false);});
    dialog.addEventListener('click',event=>{if(event.target===dialog)finish(false);});
    dialog.showModal();
  });
}
async function submitOrder(e){
  e.preventDefault();const form=e.currentTarget,submit=form.querySelector('[type=submit]');submit.disabled=true;
  const data=Object.fromEntries(new FormData(form).entries());
  if(data.needsChange!=='yes')data.cashChangeFor='0';
  data.fulfillment=state.fulfillment;data.coupon=tableMode?'':state.coupon?.code||'';
  if(tableMode){data.tableNumber=tableNumber;data.tableCode=tableCode;data.payment='Pagamento na mesa';data.phone='';}
  data.items=state.cart.map(i=>({productId:i.productId,qty:i.qty,extras:i.extras,note:i.note}));
  if(data.payment==='InfinitePay'&&!await confirmInfinitePayGuidance()){submit.disabled=false;return;}
  try{
    const result=await api('/api/orders',{method:'POST',body:JSON.stringify(data)});
    const saved=JSON.parse(localStorage.getItem('yume_orders')||'[]');saved.unshift({id:result.id,token:result.token,code:result.code});localStorage.setItem('yume_orders',JSON.stringify(saved.slice(0,12)));
    if(data.payment==='InfinitePay')localStorage.setItem('yume_pending_payment',JSON.stringify({id:result.id,token:result.token,code:result.code}));
    state.cart=[];state.coupon=null;state.neighborhood='';state.neighborhoodName='';state.checkout=false;persist();closePanels();
    const next=new URLSearchParams(tableMode?{mesa:String(tableNumber),codigo:tableCode}:{});next.set('pedido',result.id);next.set('chave',result.token);
    history.replaceState(null,'',`${menuReturnPath}?${next}`);
    if(result.paymentUrl){location.href=result.paymentUrl;return;}
    if(tableMode)await refreshTable();
    await loadOrder(result.id,result.token);openPanel('#track-modal');toast(tableMode?`Pedido ${result.code} enviado à cozinha!`:`Pedido ${result.code} recebido!`);
  }catch(err){$('#checkout-error').textContent=err.message;submit.disabled=false;}
}
function recentOrders(){try{return JSON.parse(localStorage.getItem('yume_orders')||'[]');}catch{return []}}
let pendingPayment=null,pendingPaymentCheck=false,pendingDismissedId=null,pendingPaymentPromptBusy=false;
function pendingPaymentCandidate(){try{return JSON.parse(localStorage.getItem('yume_pending_payment')||'null')||recentOrders()[0]||null;}catch{return recentOrders()[0]||null;}}
function removePendingPaymentDialog(){
  const dialog=document.querySelector('#pending-payment-dialog');
  if(dialog?.open)dialog.close();
  dialog?.remove();
}
function syncPendingPayment(order,token){
  if(order.payment!=='InfinitePay')return;
  const stored=pendingPaymentCandidate();
  if(order.payment_status==='pending'&&order.status==='awaiting_payment')localStorage.setItem('yume_pending_payment',JSON.stringify({id:order.id,token,code:order.code}));
  else if(stored&&Number(stored.id)===Number(order.id)){localStorage.removeItem('yume_pending_payment');pendingPayment=null;removePendingPaymentDialog();}
}
function renderPendingPayment(){
  const existing=document.querySelector('#pending-payment-dialog');
  if(!pendingPayment||pendingDismissedId===pendingPayment.id){removePendingPaymentDialog();return;}
  if(pendingPaymentPromptBusy)return;
  if(existing?.dataset.orderId===String(pendingPayment.id))return;
  removePendingPaymentDialog();
  const dialog=document.createElement('dialog');dialog.id='pending-payment-dialog';dialog.className='payment-guidance pending-payment-dialog';dialog.setAttribute('aria-labelledby','pending-payment-title');
  const orderId=pendingPayment.id;
  dialog.dataset.orderId=String(orderId);
  dialog.innerHTML=`<div class="payment-guidance-content"><button type="button" class="pending-payment-close" aria-label="Fechar aviso">×</button><span class="eyebrow dark-eyebrow">PAGAMENTO PENDENTE</span><h3 id="pending-payment-title">Seu pedido ${esc(pendingPayment.code)} está esperando você.</h3><p>O pagamento ainda não foi concluído. Retome seu pedido antes de o prazo de 10 minutos terminar.</p><div class="payment-guidance-actions"><button type="button" class="btn btn-primary pending-payment-action">Retomar último pedido pendente →</button><button type="button" class="btn btn-outline pending-payment-later">Continuar no cardápio</button></div></div>`;
  const dismiss=()=>{pendingDismissedId=orderId;removePendingPaymentDialog();};
  dialog.querySelector('.pending-payment-close').onclick=dismiss;
  dialog.querySelector('.pending-payment-later').onclick=dismiss;
  dialog.querySelector('.pending-payment-action').onclick=()=>{removePendingPaymentDialog();resumePendingPayment();};
  dialog.addEventListener('cancel',event=>{event.preventDefault();dismiss();});
  dialog.addEventListener('click',event=>{if(event.target===dialog)dismiss();});
  document.body.append(dialog);
  dialog.showModal();
}
async function refreshPendingPayment(){
  if(tableMode||pendingPaymentCheck||new URLSearchParams(location.search).has('pedido'))return;
  const candidate=pendingPaymentCandidate();if(!candidate?.id||!candidate?.token)return;
  pendingPaymentCheck=true;
  try{
    const data=await api(`/api/orders/${encodeURIComponent(candidate.id)}?token=${encodeURIComponent(candidate.token)}`);
    syncPendingPayment(data.order,candidate.token);
    pendingPayment=data.order.payment==='InfinitePay'&&data.order.payment_status==='pending'&&data.order.status==='awaiting_payment'?{id:data.order.id,token:candidate.token,code:data.order.code}:null;
    renderPendingPayment();
  }catch{pendingPayment=null;removePendingPaymentDialog();}
  finally{pendingPaymentCheck=false;}
}
async function resumePendingPayment(){
  const pending=pendingPayment;if(!pending)return;
  pendingPaymentPromptBusy=true;
  let redirecting=false;
  try{
    if(!await confirmInfinitePayGuidance())return;
    const result=await api(`/api/orders/${pending.id}/pay`,{method:'POST',body:JSON.stringify({token:pending.token})});
    if(result.paymentUrl){redirecting=true;location.href=result.paymentUrl;return;}
    await refreshPendingPayment();toast('Pagamento já confirmado.');
  }catch(error){toast(error.message);await refreshPendingPayment();}
  finally{pendingPaymentPromptBusy=false;if(!redirecting&&pendingPayment)renderPendingPayment();}
}
async function resumeTrackedPayment(){
  const tracked=state.track;if(!tracked||!await confirmInfinitePayGuidance())return;
  try{
    const result=await api(`/api/orders/${tracked.id}/pay`,{method:'POST',body:JSON.stringify({token:tracked.token})});
    if(result.paymentUrl){location.href=result.paymentUrl;return;}
    await refreshTracking();toast('Pagamento já confirmado.');
  }catch(error){toast(error.message);await refreshTracking();}
}
function showTrackStart(){state.track=null;$('#track-inner').innerHTML=`<div class="track-form"><p>Pedidos feitos neste celular ficam disponíveis aqui.</p>${recentOrders().map(o=>`<button class="recent-order" data-track="${o.id}" data-token="${esc(o.token)}"><strong>${esc(o.code)}</strong><span>Ver andamento →</span></button>`).join('')}<p>Tem o link do pedido? Abra-o neste aparelho para acompanhar.</p></div>`;openPanel('#track-modal');}
async function loadOrder(id,token){try{const d=await api(`/api/orders/${id}?token=${encodeURIComponent(token)}`);syncPendingPayment(d.order,token);state.track={id,token,data:d};renderTracking();clearInterval(state.trackTimer);state.trackTimer=setInterval(()=>{if(!document.hidden&&state.bootstrap?.period!=='closed')refreshTracking();},15000);}catch(e){toast(e.message);}}
async function refreshTracking(){if(!state.track)return;try{const d=await api(`/api/orders/${state.track.id}?token=${encodeURIComponent(state.track.token)}`);syncPendingPayment(d.order,state.track.token);const oldStatus=state.track.data.order.status;if(d.order.status!==state.track.data.order.status||d.order.kitchen?.status!==state.track.data.order.kitchen?.status){state.track.data=d;renderTracking();if(d.order.status!==oldStatus)toast(`Pedido ${d.order.code}: ${statusText[d.order.status]}`);}else state.track.data=d;}catch{}}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state.track&&state.bootstrap?.period!=='closed')refreshTracking();});
function renderTracking(){if(!state.track)return;const o=state.track.data.order;const stages=(['InfinitePay','InfinitePay Demo'].includes(o.payment)?['awaiting_payment']:[]).concat(o.fulfillment==='delivery'?['received','preparing','on_the_way','delivered']:['received','preparing','ready','delivered']);const index=stages.indexOf(o.status);const desc={awaiting_payment:'Conclua o pagamento para enviarmos o pedido à cozinha.',received:o.kitchen?.status==='awaiting_printer'?'Recebemos seu pedido. A comanda aguarda a conexão da impressora da cozinha.':'Recebemos seu pedido e já avisamos a cozinha.',preparing:'Nossa equipe está preparando cada detalhe.',ready:o.fulfillment==='pickup'?'Pode vir buscar seu pedido!':'Seu pedido está pronto para sair.',on_the_way:'Seu pedido está indo até você.',delivered:'Bom apetite! Esperamos que você ame.',cancelled:'Este pedido foi cancelado.'};$('#track-inner').innerHTML=`<div class="tracking-status"><small>PEDIDO ${esc(o.code)} · ${o.period==='breakfast'?'CAFÉ DA MANHÃ':'SUSHI & JANTAR'}</small><h4>${statusText[o.status]}</h4><p>${desc[o.status]}</p></div>${o.status==='awaiting_payment'?`<div class="checkout-note">Pagamento online pendente. A cozinha receberá o pedido após a confirmação.</div><button class="btn btn-primary" style="width:100%;margin:12px 0" data-pay-again="${o.id}">Ir para pagamento →</button>`:''}<div class="timeline">${stages.map((s,i)=>`<div class="timeline-step ${i<=index?'done':''}"><strong>${statusText[s]}</strong><small>${i<=index?'Etapa concluída':'Aguardando'}</small></div>`).join('')}</div><div class="tracking-kitchen"><strong>Comanda da cozinha</strong><span>${({not_queued:'Aguardando liberação do pedido',pending:'Na fila de impressão',awaiting_printer:'Aguardando impressora',printing:'Enviando à impressora',printed:'Enviada à fila da cozinha',simulated:'Modo de teste · sem impressão física',error:'Equipe verificando a impressão'})[o.kitchen?.status]||'Aguardando'}</span></div><div class="tracking-items"><strong>Seu pedido</strong>${o.items.map(i=>`<div><span>${i.qty}× ${esc(i.name)}</span><b>${money(i.lineTotal)}</b></div>`).join('')}</div><div class="track-bottom"><span>${o.items.reduce((n,i)=>n+i.qty,0)} ${o.items.reduce((n,i)=>n+i.qty,0)===1?'item':'itens'} · ${o.fulfillment==='delivery'?'Entrega':'Retirada'}</span><strong>${money(o.total)}</strong></div><p class="track-note">Durante o expediente, atualizamos o andamento automaticamente. Salve o link para consultar seu pedido.</p>`;}
const renderTrackingBase=renderTracking;
renderTracking=function(){
  renderTrackingBase();
  const order=state.track?.data?.order;if(!order)return;
  const head=$('#track-inner .tracking-status h4');
  if(head&&order.status==='delivered'&&order.fulfillment==='pickup')head.textContent='Retirado';
  if(order.fulfillment==='table'){
    if(head&&order.status==='ready')head.textContent='Pronto para servir';
    if(head&&order.status==='delivered')head.textContent='Servido à mesa';
    const description=$('#track-inner .tracking-status p');
    if(description&&order.status==='ready')description.textContent='A cozinha finalizou. Nossa equipe levará o prato à sua mesa.';
    if(description&&order.status==='delivered')description.textContent='Bom apetite! O consumo continua na conta da sua mesa.';
    const bottom=$('#track-inner .track-bottom span');if(bottom)bottom.textContent=`Mesa ${String(order.table_number).padStart(2,'0')} · ${order.items.reduce((sum,item)=>sum+item.qty,0)} item(ns)`;
    const last=$('#track-inner .timeline-step:last-child strong');if(last)last.textContent='Servido';
  }
  const last=$('#track-inner .timeline-step:last-child strong');
  if(last&&order.fulfillment==='pickup')last.textContent='Retirado';
  if(order.status==='on_the_way'&&order.dispatched_at){
    const line=document.createElement('p');line.className='delivery-countdown';line.innerHTML='Conclusão automática em <strong id="delivery-clock">03:00</strong>';
    $('#track-inner .tracking-status').append(line);
    updateDeliveryCountdown();
  }
};
function updateDeliveryCountdown(){
  const order=state.track?.data?.order,clock=$('#delivery-clock');
  if(!clock||order?.status!=='on_the_way')return;
  const remaining=Math.max(0,Math.ceil((Date.parse(order.dispatched_at)+180000-Date.now())/1000));
  clock.textContent=`${String(Math.floor(remaining/60)).padStart(2,'0')}:${String(remaining%60).padStart(2,'0')}`;
  if(!remaining)clock.parentElement.firstChild.textContent='Confirmando entrega automaticamente em ';
}
setInterval(updateDeliveryCountdown,1000);
function schedulePeriodTransition(){clearTimeout(state.periodTimer);const delay=Number(state.bootstrap?.nextTransitionMs);if(Number.isFinite(delay)&&delay>0)state.periodTimer=setTimeout(()=>{state.periodTimer=null;state.bootstrap.period=state.bootstrap.period==='closed'?'opening':'closed';refreshMenu();},delay);}
async function refreshMenu(){try{const fresh=await api('/api/bootstrap'),previous=state.bootstrap;const pageChanged=!previous||fresh.period!==previous.period||fresh.browsePeriod!==previous.browsePeriod||fresh.acceptingOrders!==previous.acceptingOrders||fresh.nextOpening!==previous.nextOpening||JSON.stringify(fresh.settings)!==JSON.stringify(previous.settings);const productsChanged=!previous||JSON.stringify(fresh.products)!==JSON.stringify(previous.products);state.bootstrap=fresh;const byId=new Map(fresh.products.map(p=>[p.id,p]));const before=state.cart.length;state.cart=state.cart.filter(i=>cartOptionsValid(i,byId.get(i.productId)));if(before!==state.cart.length){persist();toast('O cardápio ou as opções mudaram; confira os itens do pedido.');}if(pageChanged||productsChanged)renderMenu();else periodCopy();renderCartBadge();if((pageChanged||productsChanged||before!==state.cart.length)&&$('#cart-drawer').classList.contains('open'))renderCart();schedulePeriodTransition();if(previous?.period==='opening'&&!tableMode)refreshPendingPayment();}catch{if(state.bootstrap?.period!=='closed')state.periodTimer=setTimeout(refreshMenu,60000);}}
document.addEventListener('click',e=>{if(e.target.closest('[data-close]')||e.target===$('#overlay')){closePanels();return;}const spotlight=e.target.closest('[data-combo-open]');if(spotlight)showProduct(spotlight.dataset.comboOpen);const card=e.target.closest('[data-product]');if(card&&card.closest('#menu-grid'))showProduct(card.dataset.product);const cat=e.target.closest('[data-category]');if(cat){if(menuUsesSections())scrollToMenuCategory(cat.dataset.category);else{state.category=cat.dataset.category;renderMenu();}}const periodButton=e.target.closest('[data-period-filter]');if(periodButton){state.periodFilter=periodButton.dataset.periodFilter;state.category='Todos';state.sectionActiveCategory='Todos';renderMenu();}const remove=e.target.closest('[data-remove-item]');if(remove){removeCartItem(decodeURIComponent(remove.dataset.removeItem));return;}const qty=e.target.closest('[data-qty]');if(qty){changeQty(decodeURIComponent(qty.dataset.key),Number(qty.dataset.qty));}const recent=e.target.closest('[data-track]');if(recent)loadOrder(recent.dataset.track,recent.dataset.token);const pay=e.target.closest('[data-pay-again]');if(pay&&state.track){api(`/api/orders/${state.track.id}/pay`,{method:'POST',body:JSON.stringify({token:state.track.token})}).then(d=>{if(d.paymentUrl)location.href=d.paymentUrl;else toast('Pagamento já confirmado.');}).catch(err=>toast(err.message));}});
document.addEventListener('click',event=>{if(event.target.closest('[data-pay-again]')&&state.track?.data?.order?.payment==='InfinitePay'){event.stopImmediatePropagation();resumeTrackedPayment();}},true);
document.addEventListener('keydown',e=>{if(e.key==='Escape')closePanels();if(e.key==='Enter'&&e.target.matches('.product-card'))showProduct(e.target.dataset.product);});
$('#cart-nav').onclick=()=>openPanel('#cart-drawer');$('#mobile-cart').onclick=()=>openPanel('#cart-drawer');$('#track-nav').onclick=showTrackStart;if(document.querySelector('#hero-track'))$('#hero-track').onclick=showTrackStart;$('#footer-track').onclick=showTrackStart;$('#menu-toggle').onclick=()=>$('.site-nav').classList.toggle('open');document.querySelectorAll('#menu-search,#menu-two-mobile-search').forEach(input=>input.oninput=e=>{state.query=e.target.value.trim().toLowerCase();document.querySelectorAll('#menu-search,#menu-two-mobile-search').forEach(other=>{if(other!==e.target)other.value=e.target.value});renderMenu()});
$('#category-tabs')?.addEventListener('scroll',updateCategoryArrows,{passive:true});
document.addEventListener('click',e=>{const arrow=e.target.closest('[data-category-scroll]');if(!arrow)return;const tabs=$('#category-tabs');if(tabs)tabs.scrollBy({left:Number(arrow.dataset.categoryScroll)*Math.max(240,tabs.clientWidth*.7),behavior:'smooth'});});
window.addEventListener('resize',()=>requestAnimationFrame(updateCategoryArrows));
$('#year').textContent=new Date().getFullYear();window.addEventListener('scroll',()=>$('.site-header').classList.toggle('scrolled',window.scrollY>45),{passive:true});
let sectionFrame=0;window.addEventListener('scroll',()=>{if(!sectionFrame)sectionFrame=requestAnimationFrame(()=>{sectionFrame=0;syncMenuCategoryOnScroll();});},{passive:true});let sectionsAtLastSize=menuUsesSections();window.addEventListener('resize',()=>{const current=menuUsesSections();if(current!==sectionsAtLastSize){sectionsAtLastSize=current;state.category='Todos';state.sectionActiveCategory='Todos';renderMenu();}else syncMenuCategoryOnScroll();});
if(!tableMode){setInterval(()=>{if(!document.hidden&&pendingPayment&&state.bootstrap&&state.bootstrap.period!=='closed')refreshPendingPayment();},30000);document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state.bootstrap&&state.bootstrap.period!=='closed')refreshPendingPayment();});}
if('serviceWorker'in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
if(menuTwo){
  $('#cart-nav').onclick=()=>{if(matchMedia('(min-width: 981px)').matches){renderCart();$('#cart-drawer').scrollIntoView({behavior:'smooth',block:'nearest'});}else openPanel('#cart-drawer');};
  $('#menu-two-bottom-orders').onclick=showTrackStart;
  $('#menu-two-bottom-cart').onclick=()=>openPanel('#cart-drawer');
  window.addEventListener('resize',()=>{syncMenuTwoCart();if(!state.cart.length)renderCart();});
}
(async()=>{try{state.bootstrap=await api('/api/bootstrap');const byId=new Map(state.bootstrap.products.map(p=>[p.id,p]));const before=state.cart.length;state.cart=state.cart.filter(i=>cartOptionsValid(i,byId.get(i.productId)));if(before!==state.cart.length)persist();if(tableMode)await refreshTable();renderMenu();renderCartBadge();schedulePeriodTransition();if(!tableMode&&state.bootstrap.period!=='closed')refreshPendingPayment();const params=new URLSearchParams(location.search);if(params.has('pedido')&&params.has('chave')){if(params.has('transaction_nsu')&&params.has('slug')){try{await api('/api/payments/verify',{method:'POST',body:JSON.stringify({id:params.get('pedido'),token:params.get('chave'),transaction_nsu:params.get('transaction_nsu'),slug:params.get('slug'),receipt_url:params.get('receipt_url')})});}catch(e){toast(e.message);}}await loadOrder(params.get('pedido'),params.get('chave'));openPanel('#track-modal');}setInterval(()=>{if(!document.hidden&&state.bootstrap?.period!=='closed')refreshMenu()},60000);if(tableMode)setInterval(()=>{if(!document.hidden&&state.bootstrap?.period!=='closed')refreshTable()},10000);document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state.bootstrap?.period!=='closed'){refreshMenu();if(tableMode)refreshTable();}});if(window.gsap){if(document.querySelector('.hero-title'))gsap.fromTo('.hero-intro,.hero-title,.hero-description,.hero-actions,.hero-proof',{opacity:0,y:24},{opacity:1,y:0,duration:.8,stagger:.12,ease:'power3.out'});if(document.querySelector('.hero-image'))gsap.fromTo('.hero-image',{scale:1.09},{scale:1.03,duration:2,ease:'power2.out'});}}catch(e){document.body.classList.add('theme-ready');if(document.querySelector('#menu-empty')){$('#menu-empty').classList.remove('hidden');$('#menu-empty').textContent='Não foi possível carregar o cardápio. Atualize a página.';}toast(e.message);}})();

