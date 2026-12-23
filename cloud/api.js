import { randomBytes,createHmac,timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import QRCode from 'qrcode';
import { query,ensureDatabase } from './db.js';
import { serviceAt,calendarDays,localStamp } from '../schedule.js';
import { addTimeBlock,removeTimeBlock } from '../time-blocks.js';
import { orderWindowStart,splitOrdersByLocalDay } from '../order-history.js';
import { revenueWindow,buildRevenueReport } from '../revenue.js';
import { buildReceipt,buildTableBill,buildPersonBill,receiptText,sampleOrder } from '../receipt.js';
import { infinitePayReady,createInfinitePayLink,verifyInfinitePay,ONLINE_PAYMENT_EXPIRY_MS } from '../payments.js';
import { parseProductImage,productImagePath,validateProductPhotos } from '../product-images.js';
import { comboItemsOf,comboDetails,validateComboInput } from '../combos.js';
import { prepareTableItem,removeTableItem,tableRemovalHistory,tableProductPeriod } from '../table-operations.js';
import { personKey,tableAccountSummary } from '../table-account.js';
import { TABLE_COUNT } from '../table-config.js';
import { validCategoryOrder } from '../menu-order.js';
import { deliveryNeighborhood,deliveryNeighborhoods,deliveryNeighborhoodName } from '../delivery-zones.js';
import {queueOnlinePaymentEmail,queueInfinitePayReceiptEmail,queueTablePaymentEmail,queueTestOwnerEmail,sendOwnerEmail,retryOwnerEmails,validInfinitePayReceiptUrl} from './owner-email.js';
import { billingReady,createBillingLink,verifyBillingPayment,overdueInvoiceSql } from '../monthly-billing.js';

const adminPage=readFileSync(new URL('../public/admin.html',import.meta.url),'utf8');
const adminLoginPage=readFileSync(new URL('../public/admin-login.html',import.meta.url),'utf8');

const now=()=>new Date().toISOString();
const clean=value=>String(value??'').trim();
const fail=(res,status,error)=>res.status(status).json({error});
const send=(res,status,data)=>res.status(status).json(data);
const loggedIn=req=>{
  const secret=process.env.YUME_SESSION_SECRET;
  if(!secret)return false;
  const cookie=req.headers.cookie?.match(/(?:^|;\s*)yume_admin=([^;]+)/)?.[1];
  if(!cookie)return false;
  const [expiry,mac]=cookie.split('.');
  if(!expiry||!mac||Number(expiry)<=Date.now())return false;
  const expected=createHmac('sha256',secret).update(expiry).digest('hex');
  return mac.length===expected.length&&timingSafeEqual(Buffer.from(mac),Buffer.from(expected));
};
async function body(req){
  if(req.body!==undefined&&req.body!==null){
    if(Buffer.isBuffer(req.body))return JSON.parse(req.body.toString('utf8'));
    return typeof req.body==='string'?JSON.parse(req.body):req.body;
  }
  let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>1_000_000)throw new Error('Solicitação muito grande.');}
  return raw?JSON.parse(raw):{};
}
const productOut=p=>({...p,popular:!!p.popular,active:!!p.active,quoteOnly:!!p.quote_only,extras:JSON.parse(p.extras||'[]'),images:JSON.parse(p.images||'[]'),comboItems:comboItemsOf(p)});
function catalogOut(rows,period=null){
  const lookup=new Map(rows.map(row=>[row.id,row]));
  return rows.flatMap(row=>{
    const isCombo=comboItemsOf(row).length>0,details=isCombo?comboDetails(row,lookup,period==='browse'?row.period:period):null;
    if(period&&isCombo&&(!details||details.originalPrice<=row.price))return [];
    return [{...productOut(row),isCombo,originalPrice:details?.originalPrice||0,comboComponents:details?.components||[]}];
  });
}
const orderOut=(o,priv=false)=>{
  if(!o)return null;
  const result={...o,items:typeof o.items==='string'?JSON.parse(o.items):o.items,code:'#'+String(o.id).padStart(4,'0')};
  if(!priv){delete result.token;delete result.phone;delete result.address;delete result.neighborhood;delete result.reference;}
  return result;
};
const settings=async()=>Object.fromEntries((await query('SELECT key,value FROM settings')).map(row=>[row.key,row.value]));
const dates=()=>query('SELECT date,name,kind FROM special_dates ORDER BY date');
async function service(currentSettings){return serviceAt(new Date(),currentSettings||await settings(),await dates());}
async function event(orderId,name,detail=''){await query('INSERT INTO events(order_id,event,detail,created_at) VALUES($1,$2,$3,$4)',[orderId,name,detail,now()]);}
async function enqueuePrint(orderId,kind='pedido'){
  const rows=await query("INSERT INTO print_jobs(order_id,kind,status,created_at) VALUES($1,$2,'awaiting_printer',$3) RETURNING id",[orderId,kind,now()]);
  await event(orderId,'print_queued',kind);
  return rows[0].id;
}
async function kitchenStatus(orderId){
  const rows=await query("SELECT status,printed_at FROM print_jobs WHERE order_id=$1 AND kind='pedido' ORDER BY id DESC LIMIT 1",[orderId]);
  return rows.length?{status:rows[0].status,sentAt:rows[0].printed_at||''}:{status:'not_queued',sentAt:''};
}
const tableLink=(req,number,token)=>{
  const origin=(process.env.PUBLIC_BASE_URL||process.env.PUBLIC_SITE_URL||'https://www.yumeculinariaoriental.com.br').trim().replace(/\/$/,'');
  return `${origin}/cardapio?mesa=${number}&codigo=${encodeURIComponent(token)}`;
};
async function validTableCode(number,token){
  const rows=await query(`SELECT 1 FROM table_codes WHERE table_number=$1 AND token=$2
    UNION ALL SELECT 1 FROM table_code_aliases WHERE table_number=$1 AND token=$2 LIMIT 1`,[number,token]);
  return rows.length>0;
}
async function sessionOrders(id){
  return (await query('SELECT * FROM orders WHERE table_session_id=$1 ORDER BY id',[id])).map(orderOutForTable);
}
const orderOutForTable=order=>orderOut(order,true);
async function tableBill(session,width){const orders=await sessionOrders(session.id);return buildTableBill(session,orders,width,'Conta da mesa',tableAccountSummary(orders,session.status==='paid'&&!orders.some(order=>order.table_payment_id)));}
async function tableDashboard(req){
  const [codes,sessions,orders]=await Promise.all([
    query('SELECT table_number,token FROM table_codes ORDER BY table_number'),
    query("SELECT * FROM table_sessions WHERE status IN ('open','billing') ORDER BY id"),
    query("SELECT table_session_id,id,total,status,customer,table_payment_id FROM orders WHERE table_session_id IN (SELECT id FROM table_sessions WHERE status IN ('open','billing')) ORDER BY id")
  ]);
  const active=new Map(sessions.map(session=>[session.table_number,session]));
  return codes.map(code=>{
    const session=active.get(code.table_number)||null;
    const consumed=session?orders.filter(order=>order.table_session_id===session.id&&order.status!=='cancelled'):[];
    return {number:code.table_number,url:tableLink(req,code.table_number,code.token),session,orderCount:consumed.length,...tableAccountSummary(consumed)};
  });
}
async function tableHistory(){
  return query(`SELECT s.*,COUNT(o.id)::integer AS order_count,
    COALESCE(SUM(CASE WHEN o.status<>'cancelled' THEN o.total ELSE 0 END),0)::integer AS total
    FROM table_sessions s LEFT JOIN orders o ON o.table_session_id=s.id
    WHERE s.status='paid' GROUP BY s.id ORDER BY s.id DESC LIMIT 30`);
}
async function dashboardOrderGroups(today){
  const [latest,window]=await Promise.all([
    query('SELECT * FROM orders ORDER BY id DESC LIMIT 100'),
    query('SELECT * FROM orders WHERE created_at >= $1 ORDER BY id DESC',[orderWindowStart(today)])
  ]);
  const ids=[...new Set([...latest,...window].map(order=>order.id))];
  const jobs=ids.length?await query("SELECT DISTINCT ON(order_id) order_id,status,printed_at FROM print_jobs WHERE kind='pedido' AND order_id=ANY($1::int[]) ORDER BY order_id,id DESC",[ids]):[];
  const byOrder=new Map(jobs.map(job=>[job.order_id,{status:job.status,sentAt:job.printed_at||''}]));
  const present=row=>({...orderOut(row,true),kitchen:byOrder.get(row.id)||{status:'not_queued',sentAt:''}});
  const groups=splitOrdersByLocalDay(window.map(present),today);
  return {orders:latest.map(present),todayFinancialOrders:groups.todayOrders,todayOrders:groups.todayOrders.filter(order=>!order.panel_hidden_at),archiveOrders:groups.archiveOrders.filter(order=>!order.panel_hidden_at)};
}
async function liveOrderGroups(today,includeArchive){
  // A atualização periódica consulta apenas o dia em operação; o arquivo só é lido na sua aba.
  const start=includeArchive?orderWindowStart(today):`${today}T00:00:00.000Z`;
  const rows=await query('SELECT * FROM orders WHERE created_at >= $1 ORDER BY id DESC',[start]);
  const ids=rows.map(row=>row.id);
  const jobs=ids.length?await query("SELECT DISTINCT ON(order_id) order_id,status,printed_at FROM print_jobs WHERE kind='pedido' AND order_id=ANY($1::int[]) ORDER BY order_id,id DESC",[ids]):[];
  const byOrder=new Map(jobs.map(job=>[job.order_id,{status:job.status,sentAt:job.printed_at||''}]));
  const groups=splitOrdersByLocalDay(rows.map(row=>({...orderOut(row,true),kitchen:byOrder.get(row.id)||{status:'not_queued',sentAt:''}})),today);
  return {todayFinancialOrders:groups.todayOrders,todayOrders:groups.todayOrders.filter(order=>!order.panel_hidden_at),...(includeArchive?{archiveOrders:groups.archiveOrders.filter(order=>!order.panel_hidden_at)}:{})};
}
async function finalizeDueDeliveries(){
  const stamp=now();
  const rows=await query("UPDATE orders SET status='delivered',updated_at=$1 WHERE status='on_the_way' AND fulfillment='delivery' AND dispatched_at<>'' AND dispatched_at<=$2 RETURNING id",[stamp,new Date(Date.now()-180000).toISOString()]);
  for(const row of rows)await event(row.id,'auto_delivered','Entrega concluída automaticamente após 3 minutos.');
}
async function expirePendingPayments(){
  const stamp=now(),cutoff=new Date(Date.now()-ONLINE_PAYMENT_EXPIRY_MS).toISOString();
  await query(`WITH expired AS (
    UPDATE orders SET status='cancelled',payment_status='expired',panel_hidden_at=$1,updated_at=$1
    WHERE payment='InfinitePay' AND payment_status='pending' AND created_at<=$2 RETURNING id
  ), history AS (
    INSERT INTO events(order_id,event,detail,created_at)
    SELECT id,'payment_expired','Pagamento online não confirmado em 10 minutos.',$1 FROM expired RETURNING id
  ) SELECT id FROM expired`,[stamp,cutoff]);
}
async function markPaymentPaid(order,transactionNsu,slug,receiptUrl=''){
  const stamp=now();
  const rows=await query(`WITH updated AS (
    UPDATE orders SET payment_status='paid',status='preparing',panel_hidden_at='',transaction_nsu=$1,payment_slug=$2,updated_at=$3
    WHERE id=$4 AND payment_status IN ('pending','expired') RETURNING id
  ), print AS (
    INSERT INTO print_jobs(order_id,kind,status,created_at)
    SELECT id,'pedido','awaiting_printer',$3 FROM updated RETURNING id
  ), history AS (
    INSERT INTO events(order_id,event,detail,created_at)
    SELECT id,'payment_paid','Pagamento InfinitePay confirmado.',$3 FROM updated RETURNING id
  ) SELECT id FROM updated`,[transactionNsu,slug,stamp,order.id]);
  try{
    const paid=(await query('SELECT * FROM orders WHERE id=$1 AND payment_status=$2',[order.id,'paid']))[0];
    if(paid){
      await queueOnlinePaymentEmail(paid);
      await sendOwnerEmail(`online-paid-${paid.id}`);
      const safeReceipt=validInfinitePayReceiptUrl(receiptUrl);
      if(safeReceipt){
        await query("UPDATE orders SET payment_receipt_url=$1 WHERE id=$2 AND payment_receipt_url=''",[safeReceipt,paid.id]);
        await queueInfinitePayReceiptEmail(paid,safeReceipt);
        await sendOwnerEmail(`online-receipt-${paid.id}`);
      }
    }
  }catch(error){console.error('Yume notification queue:',error);}
  return rows.length>0;
}
function exportCsv(orders){
  const fields=['id','created_at','customer','phone','fulfillment','neighborhood','status','payment','subtotal','discount','delivery_fee','total','coupon'];
  return '\ufeff'+fields.join(';')+'\r\n'+orders.map(order=>fields.map(key=>'"'+String(order[key]??'').replaceAll('"','""')+'"').join(';')).join('\r\n');
}
async function publicRoutes(req,res,path,url){
  const imagePath=path.match(/^\/api\/images\/([a-f0-9]{32})$/);
  if(req.method==='GET'&&imagePath){
    const image=(await query('SELECT mime,data FROM product_images WHERE id=$1',[imagePath[1]]))[0];
    if(!image)return fail(res,404,'Imagem não encontrada.');
    res.setHeader('Content-Type',image.mime);
    res.setHeader('Cache-Control','public, max-age=31536000, immutable');
    res.setHeader('Vercel-CDN-Cache-Control','public, s-maxage=31536000, immutable');
    return res.status(200).send(Buffer.from(image.data,'base64'));
  }
  const tablePath=path.match(/^\/api\/tables\/(\d+)$/);
  if(req.method==='GET'&&tablePath){
    const number=Number(tablePath[1]),token=clean(url.searchParams.get('codigo'));
    if(number<1||number>TABLE_COUNT||!token)return fail(res,404,'QR Code da mesa não encontrado.');
    if(!await validTableCode(number,token))return fail(res,404,'QR Code da mesa não encontrado.');
    const session=(await query("SELECT * FROM table_sessions WHERE table_number=$1 AND status IN ('open','billing') ORDER BY id DESC LIMIT 1",[number]))[0]||null;
    const orders=session?await sessionOrders(session.id):[];
    return send(res,200,{number,session:session?{id:session.id,status:session.status,responsible:session.responsible,openedAt:session.opened_at}:null,orders:orders.filter(order=>order.status!=='cancelled').map(order=>({code:order.code,customer:order.customer,status:order.status,items:order.items,total:order.total})),total:orders.filter(order=>order.status!=='cancelled').reduce((sum,order)=>sum+Number(order.total),0)});
  }
  if(req.method==='GET'&&path==='/api/bootstrap'){
    const current=await settings(),shift=await service(current);
    const products=shift.period==='closed'?
      await query("SELECT * FROM products WHERE active=1 ORDER BY CASE period WHEN 'breakfast' THEN 0 WHEN 'both' THEN 1 ELSE 2 END,popular DESC,id"):
      await query("SELECT * FROM products WHERE active=1 AND period IN ($1,'both') ORDER BY popular DESC,id",[shift.period]);
    res.setHeader('Cache-Control','public, max-age=0, must-revalidate');
    res.setHeader('Vercel-CDN-Cache-Control','public, s-maxage=30');
    return send(res,200,{period:shift.period,browsePeriod:shift.browsePeriod,localTime:shift.localTime,localDate:shift.localDate,plan:shift.plan,nextOpening:shift.nextOpening,nextOpeningByPeriod:shift.nextOpeningByPeriod,nextTransitionMs:shift.nextTransitionMs,acceptingOrders:shift.acceptingOrders,infinitePayConfigured:infinitePayReady(current.infinitePayHandle),
      settings:{breakfastStart:current.breakfastStart,breakfastEnd:current.breakfastEnd,holidayBreakfastStart:current.holidayBreakfastStart,holidayBreakfastEnd:current.holidayBreakfastEnd,dinnerStart:current.dinnerStart,dinnerEnd:current.dinnerEnd,estimatedMinutes:Number(current.estimatedMinutes),openOrders:current.openOrders==='true',banner:current.banner,demoOverride:current.periodOverride!=='auto',menuCategoryOrder:current.menuCategoryOrder},deliveryNeighborhoods:deliveryNeighborhoods(current),products:catalogOut(products,shift.period==='closed'?'browse':shift.period)});
  }
  if(req.method==='POST'&&path==='/api/coupon'){
    const input=await body(req),rows=await query('SELECT * FROM coupons WHERE code=$1 AND active=1',[clean(input.code).toUpperCase()]);
    return rows.length?send(res,200,{code:rows[0].code,percent:rows[0].percent}):fail(res,404,'Cupom inválido ou inativo.');
  }
  if(req.method==='POST'&&path==='/api/orders'){
    const input=await body(req),current=await settings(),shift=await service(current),period=shift.period;
    if(!shift.acceptingOrders)return fail(res,409,shift.plan.monday&&shift.period==='closed'?'Às segundas não recebemos pedidos. Consulte o cardápio e volte na próxima abertura.':'Pedidos indisponíveis neste horário. Consulte a próxima abertura no cardápio.');
    const customer=clean(input.customer).slice(0,80),phone=clean(input.phone).replace(/\D/g,''),fulfillment=clean(input.fulfillment),address=clean(input.address).slice(0,180),reference=clean(input.reference).slice(0,100),payment=fulfillment==='table'?'Pagamento na mesa':clean(input.payment).slice(0,40),notes=clean(input.notes).slice(0,350);
    const tableMode=fulfillment==='table',tableNumber=Number(input.tableNumber),tableCode=clean(input.tableCode);
    if(customer.length<2||!['delivery','pickup','table'].includes(fulfillment)||!tableMode&&(phone.length<10||!['Dinheiro na entrega','InfinitePay','InfinitePay Demo'].includes(payment)||payment==='InfinitePay Demo'&&process.env.NODE_ENV!=='test'))return fail(res,400,'Preencha os dados necessários para o pedido.');
    if(tableMode){
      if(!Number.isInteger(tableNumber)||tableNumber<1||tableNumber>TABLE_COUNT||!tableCode)return fail(res,400,'Mesa inválida. Leia o QR Code novamente.');
      if(!await validTableCode(tableNumber,tableCode))return fail(res,403,'QR Code da mesa inválido.');
    }
    if(payment==='InfinitePay'&&!infinitePayReady(current.infinitePayHandle))return fail(res,409,'InfinitePay aguarda a chave da API no servidor para ser ativada.');
    if(fulfillment==='delivery'&&address.length<8)return fail(res,400,'Informe o endereço completo para entrega.');
    const neighborhood=fulfillment==='delivery'?deliveryNeighborhood(current,clean(input.neighborhood)):null;
    if(fulfillment==='delivery'&&!neighborhood)return fail(res,400,'Selecione um bairro atendido para calcular a entrega.');
    const neighborhoodName=deliveryNeighborhoodName(neighborhood,input.neighborhoodName);
    if(neighborhood?.id==='other'&&!neighborhoodName)return fail(res,400,'Informe o nome do bairro para entrega.');
    if(!Array.isArray(input.items)||!input.items.length||input.items.length>40)return fail(res,400,'Carrinho inválido.');
    const ids=[...new Set(input.items.map(item=>Number(item.productId)))];
    const available=await query("SELECT * FROM products WHERE active=1 AND quote_only=0 AND period IN ($1,'both') AND id=ANY($2::int[])",[period,ids]);
    const byId=new Map(available.map(item=>[item.id,item]));
    const componentIds=[...new Set(available.flatMap(item=>comboItemsOf(item).map(part=>Number(part.productId))))];
    if(componentIds.length){
      const components=await query("SELECT * FROM products WHERE active=1 AND quote_only=0 AND period IN ($1,'both') AND id=ANY($2::int[])",[period,componentIds]);
      for(const component of components)byId.set(component.id,component);
    }
    let subtotal=0;const items=[];
    for(const entry of input.items){
      const product=byId.get(Number(entry.productId)),qty=Number(entry.qty);
      if(!product||!Number.isInteger(qty)||qty<1||qty>30)return fail(res,409,'Um item do carrinho não está disponível agora.');
      const combo=comboItemsOf(product).length?comboDetails(product,byId,period):null;
      if(comboItemsOf(product).length&&(!combo||combo.originalPrice<=product.price))return fail(res,409,'Este combo mudou. Atualize o cardápio para continuar.');
      const allowed=JSON.parse(product.extras||'[]');
      const selectedIds=Array.isArray(entry.extras)?entry.extras:[];
      if(selectedIds.length>allowed.length||new Set(selectedIds).size!==selectedIds.length||selectedIds.some(id=>!allowed.some(extra=>extra.id===id)))return fail(res,409,'As opções deste produto mudaram. Escolha novamente antes de continuar.');
      const selected=selectedIds.map(id=>allowed.find(extra=>extra.id===id));
      const requiredGroups=[...new Set(allowed.map(extra=>extra.requiredGroup).filter(Boolean))];
      for(const group of requiredGroups){
        if(selected.filter(extra=>extra.requiredGroup===group).length!==1)return fail(res,409,`Escolha uma opção de ${group} para ${product.name}.`);
      }
      const unit=product.price+selected.reduce((sum,extra)=>sum+extra.price,0),lineTotal=unit*qty;
      subtotal+=lineTotal;
      items.push({productId:product.id,name:product.name,qty,unitPrice:unit,lineTotal,extras:selected,components:combo?.components||[],note:clean(entry.note).slice(0,120),image:product.image});
    }
    const couponCode=tableMode?'':clean(input.coupon).toUpperCase();
    const coupons=couponCode?await query('SELECT * FROM coupons WHERE code=$1 AND active=1',[couponCode]):[];
    if(couponCode&&!coupons.length)return fail(res,400,'Cupom inválido.');
    const coupon=coupons[0],discount=coupon?Math.round(subtotal*coupon.percent/100):0;
    const fee=neighborhood?.fee||0;
    const total=subtotal-discount+fee,token=randomBytes(18).toString('hex'),stamp=now();
    const cashChangeFor=payment==='Dinheiro na entrega'?Math.round(Number(input.cashChangeFor||0)*100):0;
    if(payment==='Dinheiro na entrega'&&(!Number.isSafeInteger(cashChangeFor)||cashChangeFor<0||cashChangeFor>10000000||cashChangeFor>0&&cashChangeFor<total))return fail(res,400,'Informe um valor para troco igual ou maior que o total.');
    const online=payment==='InfinitePay'||payment==='InfinitePay Demo',status=online?'awaiting_payment':'preparing';
    const paymentStatus=tableMode?'pay_at_table':payment==='InfinitePay'?'pending':payment==='InfinitePay Demo'?'demo_pending':'pay_on_delivery';
    let tableSessionId=null;
    if(tableMode){
      await query("INSERT INTO table_sessions(table_number,status,responsible,opened_at) VALUES($1,'open',$2,$3) ON CONFLICT(table_number) WHERE status IN ('open','billing') DO NOTHING",[tableNumber,customer,stamp]);
      const session=(await query("SELECT id,status FROM table_sessions WHERE table_number=$1 AND status IN ('open','billing')",[tableNumber]))[0];
      if(!session||session.status!=='open')return fail(res,409,'A conta desta mesa está sendo fechada. Fale com a equipe.');
      tableSessionId=session.id;
    }
    const rows=await query(`WITH new_order AS (
      INSERT INTO orders(token,customer,phone,fulfillment,address,reference,payment,notes,period,status,items,subtotal,discount,delivery_fee,total,coupon,created_at,updated_at,payment_status,cash_change_for,cash_change_due,table_number,table_session_id,neighborhood)
      SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$17,$18,$21,$22,$24,$23,$25
      WHERE $23::integer IS NULL OR (EXISTS(SELECT 1 FROM table_sessions WHERE id=$23 AND status='open' FOR UPDATE)
      AND NOT EXISTS(SELECT 1 FROM table_person_closures WHERE session_id=$23 AND customer_key=lower(btrim($2))))
      RETURNING id
    ), print AS (
      INSERT INTO print_jobs(order_id,kind,status,created_at)
      SELECT id,'pedido','awaiting_printer',$17 FROM new_order WHERE $19::boolean=false RETURNING id
    ), history AS (
      INSERT INTO events(order_id,event,detail,created_at)
      SELECT id,'created',$20,$17 FROM new_order RETURNING id
    ) SELECT id FROM new_order`,
      [token,customer,phone,fulfillment,address,reference,payment,notes,period,status,JSON.stringify(items),subtotal,discount,fee,total,coupon?.code||'',stamp,paymentStatus,online,online?'Aguardando pagamento online.':tableMode?`Pedido da mesa ${tableNumber} recebido e enviado à cozinha.`:'Pedido recebido e preparo iniciado.',cashChangeFor,Math.max(0,cashChangeFor-total),tableSessionId,tableMode?tableNumber:null,neighborhoodName]);
    if(!rows.length)return fail(res,409,'A conta desta mesa foi fechada. Atualize o cardápio.');
    const id=rows[0].id,code='#'+String(id).padStart(4,'0');
    if(payment==='InfinitePay Demo')return send(res,201,{id,token,code,paymentUrl:`/pagamento-demo?pedido=${id}&chave=${token}`});
    if(payment==='InfinitePay'){
      const paymentNsu=`YUME-${id}-${token.slice(0,8)}`;
      await query('UPDATE orders SET payment_nsu=$1 WHERE id=$2',[paymentNsu,id]);
      try{
        const order=(await query('SELECT * FROM orders WHERE id=$1',[id]))[0];
        const link=await createInfinitePayLink(orderOut(order,true),current.infinitePayHandle);
        await query('UPDATE orders SET payment_url=$1 WHERE id=$2',[link.url,id]);
        await event(id,'payment_link','Link InfinitePay criado.');
        return send(res,201,{id,token,code,paymentUrl:link.url});
      }catch(error){await event(id,'payment_error',error.message.slice(0,200));return send(res,201,{id,token,code,paymentError:'Não foi possível abrir o checkout agora. Consulte o pedido e tente novamente.'});}
    }
    return send(res,201,{id,token,code});
  }
  const publicOrder=path.match(/^\/api\/orders\/(\d+)$/);
  if(req.method==='GET'&&publicOrder){
    const rows=await query('SELECT * FROM orders WHERE id=$1',[Number(publicOrder[1])]);
    const order=rows[0];if(!order||order.token!==url.searchParams.get('token'))return fail(res,404,'Pedido não encontrado.');
    return send(res,200,{order:{...orderOut(order),kitchen:await kitchenStatus(order.id)},events:await query('SELECT event,created_at FROM events WHERE order_id=$1 ORDER BY id',[order.id])});
  }
  const payAgain=path.match(/^\/api\/orders\/(\d+)\/pay$/);
  if(req.method==='POST'&&payAgain){
    const input=await body(req),order=(await query('SELECT * FROM orders WHERE id=$1',[Number(payAgain[1])]))[0];
    if(!order||order.token!==input.token||!['InfinitePay','InfinitePay Demo'].includes(order.payment))return fail(res,404,'Pedido não encontrado.');
    if(['paid','demo_paid'].includes(order.payment_status))return send(res,200,{paid:true});
    if(order.payment==='InfinitePay Demo')return send(res,200,{paymentUrl:`/pagamento-demo?pedido=${order.id}&chave=${order.token}`});
    if(order.payment_status==='expired')return fail(res,409,'O prazo de 10 minutos deste pedido terminou. Faça um novo pedido.');
    if(order.payment_url)return send(res,200,{paymentUrl:order.payment_url});
    try{const link=await createInfinitePayLink(orderOut(order,true),(await settings()).infinitePayHandle);await query('UPDATE orders SET payment_url=$1 WHERE id=$2',[link.url,order.id]);await event(order.id,'payment_link','Link InfinitePay criado.');return send(res,200,{paymentUrl:link.url});}
    catch(error){await event(order.id,'payment_error',String(error?.message||error).slice(0,200));return fail(res,502,'Não foi possível abrir o checkout da InfinitePay.');}
  }
  if(req.method==='POST'&&path==='/api/payments/demo/confirm'){
    const input=await body(req),order=(await query('SELECT * FROM orders WHERE id=$1',[Number(input.id)]))[0];
    if(!order||order.token!==input.token||order.payment!=='InfinitePay Demo')return fail(res,404,'Pedido não encontrado.');
    await query(`WITH updated AS (
      UPDATE orders SET payment_status='demo_paid',status='preparing',updated_at=$1
      WHERE id=$2 AND payment_status='demo_pending' RETURNING id
    ), print AS (
      INSERT INTO print_jobs(order_id,kind,status,created_at)
      SELECT id,'pedido','awaiting_printer',$1 FROM updated RETURNING id
    ), history AS (
      INSERT INTO events(order_id,event,detail,created_at)
      SELECT id,'payment_demo_paid','Pagamento simulado aprovado. Sem cobrança real.',$1 FROM updated RETURNING id
    ) SELECT id FROM updated`,[now(),order.id]);
    return send(res,200,{ok:true});
  }
  if(req.method==='POST'&&path==='/api/payments/verify'){
    const input=await body(req),order=(await query('SELECT * FROM orders WHERE id=$1',[Number(input.id)]))[0];
    if(!order||order.token!==input.token||order.payment!=='InfinitePay')return fail(res,404,'Pedido não encontrado.');
    try{const result=await verifyInfinitePay(order,clean(input.transaction_nsu),clean(input.slug),(await settings()).infinitePayHandle);if(result.paid)await markPaymentPaid(order,clean(input.transaction_nsu),clean(input.slug),clean(input.receipt_url));return send(res,200,{paid:result.paid});}
    catch{return fail(res,502,'Não foi possível verificar o pagamento agora.');}
  }
  if(req.method==='POST'&&path==='/api/payments/infinitepay/webhook'){
    const input=await body(req),nsu=clean(input.order_nsu||input.data?.order_nsu),transaction=clean(input.transaction_nsu||input.data?.transaction_nsu),slug=clean(input.slug||input.invoice_slug||input.data?.slug||input.data?.invoice_slug);
    const order=(await query('SELECT * FROM orders WHERE payment_nsu=$1',[nsu]))[0];
    if(!order||order.payment!=='InfinitePay')return fail(res,404,'Pedido não encontrado.');
    try{const result=await verifyInfinitePay(order,transaction,slug,(await settings()).infinitePayHandle);if(result.paid)await markPaymentPaid(order,transaction,slug,clean(input.receipt_url||input.data?.receipt_url));return send(res,200,{ok:true});}
    catch{return fail(res,400,'Pagamento não verificado.');}
  }
  if(req.method==='POST'&&path==='/api/billing/infinitepay/webhook'){
    const input=await body(req),nsu=clean(input.order_nsu||input.data?.order_nsu),transaction=clean(input.transaction_nsu||input.data?.transaction_nsu),slug=clean(input.slug||input.invoice_slug||input.data?.slug||input.data?.invoice_slug);
    const invoice=(await query('SELECT * FROM monthly_invoices WHERE payment_nsu=$1',[nsu]))[0];
    if(!invoice)return fail(res,404,'Mensalidade não encontrada.');
    try{const paid=await verifyBillingPayment(invoice,transaction,slug);if(paid)await query("UPDATE monthly_invoices SET status='paid_online',paid_at=$1,transaction_nsu=$2,slug=$3 WHERE month=$4 AND status='pending'",[now(),transaction,slug,invoice.month]);return send(res,200,{ok:true,paid});}
    catch{return fail(res,400,'Pagamento não verificado.');}
  }
  return null;
}

async function adminRoutes(req,res,path,url){
  if(req.method==='POST'&&path==='/api/admin/login'){
    if(!process.env.YUME_ADMIN_PASSWORD||!process.env.YUME_SESSION_SECRET)return fail(res,503,'Configure YUME_ADMIN_PASSWORD e YUME_SESSION_SECRET na Vercel.');
    const input=await body(req);
    if(clean(input.password)!==process.env.YUME_ADMIN_PASSWORD)return fail(res,401,'Senha incorreta.');
    const expiry=String(Date.now()+24*60*60*1000);
    const mac=createHmac('sha256',process.env.YUME_SESSION_SECRET).update(expiry).digest('hex');
    res.setHeader('Set-Cookie',`yume_admin=${expiry}.${mac}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=86400`);
    return send(res,200,{ok:true});
  }
  if(req.method==='POST'&&path==='/api/admin/logout'){
    res.setHeader('Set-Cookie','yume_admin=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0');
    return send(res,200,{ok:true});
  }
  if(!path.startsWith('/api/admin/'))return null;
  if(!loggedIn(req))return fail(res,401,'Acesso administrativo necessário.');
  if(req.method==='GET'&&path==='/api/admin/session')return send(res,200,{ok:true});
  if(req.method==='GET'&&path==='/api/admin/monthly')return send(res,200,{invoices:await query('SELECT * FROM monthly_invoices ORDER BY month'),localDate:localStamp().date,configured:billingReady(),handle:'eudes-junior12'});
  const monthlyCheckout=path.match(/^\/api\/admin\/monthly\/(\d{4}-\d{2})\/checkout$/);
  if(req.method==='POST'&&monthlyCheckout){
    const invoice=(await query('SELECT * FROM monthly_invoices WHERE month=$1',[monthlyCheckout[1]]))[0];
    if(!invoice)return fail(res,404,'Mensalidade não encontrada.');
    if(invoice.status!=='pending')return fail(res,409,'Esta mensalidade já está paga.');
    if(invoice.payment_url)return send(res,200,{url:invoice.payment_url});
    try{const link=await createBillingLink(invoice);await query("UPDATE monthly_invoices SET payment_url=$1 WHERE month=$2 AND status='pending'",[link,invoice.month]);return send(res,200,{url:link});}
    catch(error){return fail(res,502,error.message);}
  }
  const monthlyVerify=path.match(/^\/api\/admin\/monthly\/(\d{4}-\d{2})\/verify$/);
  if(req.method==='POST'&&monthlyVerify){
    const invoice=(await query('SELECT * FROM monthly_invoices WHERE month=$1',[monthlyVerify[1]]))[0];
    if(!invoice)return fail(res,404,'Mensalidade não encontrada.');
    if(invoice.status!=='pending')return send(res,200,{paid:true});
    const input=await body(req),transaction=clean(input.transaction_nsu),slug=clean(input.slug);
    try{const paid=await verifyBillingPayment(invoice,transaction,slug);if(paid)await query("UPDATE monthly_invoices SET status='paid_online',paid_at=$1,transaction_nsu=$2,slug=$3 WHERE month=$4 AND status='pending'",[now(),transaction,slug,invoice.month]);return send(res,200,{paid});}
    catch{return fail(res,502,'Não foi possível verificar a mensalidade agora.');}
  }
  if((await query(overdueInvoiceSql+'$1 ORDER BY due_on LIMIT 1',[localStamp().date])).length)return fail(res,402,'Mensalidade vencida. Regularize o pagamento para acessar o painel.');
  if(req.method==='GET'&&path==='/api/admin/revenue'){
    const date=url.searchParams.get('date')||localStamp().date;
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(Date.parse(`${date}T12:00:00Z`))||new Date(`${date}T12:00:00Z`).toISOString().slice(0,10)!==date||date>localStamp().date)return fail(res,400,'Escolha uma data válida até hoje.');
    const {fromUtc,toUtc}=revenueWindow(date);
    const [online,cash,tables]=await Promise.all([
      query(`SELECT o.id,o.customer,o.total AS amount,e.created_at AS occurred_at,'online' AS source,'InfinitePay' AS method
        FROM events e JOIN orders o ON o.id=e.order_id
        WHERE e.event='payment_paid' AND e.created_at>=$1 AND e.created_at<$2 AND o.payment_status='paid' AND o.fulfillment<>'table'`,[fromUtc,toUtc]),
      query(`SELECT id,customer,total AS amount,updated_at AS occurred_at,'dinheiro' AS source,'Dinheiro na entrega' AS method
        FROM orders WHERE payment='Dinheiro na entrega' AND status='delivered' AND updated_at>=$1 AND updated_at<$2`,[fromUtc,toUtc]),
      query(`SELECT s.id,s.responsible AS customer,s.table_number,s.payment_method AS method,s.paid_at AS occurred_at,'presencial' AS source,
        COALESCE(SUM(CASE WHEN o.status<>'cancelled' THEN o.total ELSE 0 END),0)::integer AS amount
        FROM table_sessions s LEFT JOIN orders o ON o.table_session_id=s.id
        WHERE s.status='paid' AND s.paid_at>=$1 AND s.paid_at<$2
        AND NOT EXISTS(SELECT 1 FROM table_person_payments p WHERE p.session_id=s.id) GROUP BY s.id
        UNION ALL SELECT p.id,p.customer,s.table_number,p.method,p.paid_at,'presencial',p.amount
        FROM table_person_payments p JOIN table_sessions s ON s.id=p.session_id
        WHERE p.paid_at>=$1 AND p.paid_at<$2`,[fromUtc,toUtc])
    ]);
    return send(res,200,buildRevenueReport([...online,...cash,...tables.map(row=>({...row,code:`Mesa ${String(row.table_number).padStart(2,'0')}`}))],date));
  }
  if(req.method==='POST'&&path==='/api/admin/email/test'){
    if(!process.env.RESEND_API_KEY)return fail(res,409,'Cadastre RESEND_API_KEY na Vercel antes de testar.');
    const key=await queueTestOwnerEmail();
    if(await sendOwnerEmail(key))return send(res,200,{ok:true});
    const [notice]=await query('UPDATE owner_notifications SET status=$2 WHERE event_key=$1 AND kind=$3 RETURNING error',[key,'failed','test']);
    if(notice?.error==='Resend HTTP 401')return fail(res,502,'A Resend recusou a API Key (HTTP 401). Substitua RESEND_API_KEY na Vercel e faça um novo deploy antes de testar novamente.');
    return fail(res,502,`A Resend recusou o teste${notice?.error?.startsWith('Resend HTTP ')?` (${notice.error})`:''}. Confira a chave, o domínio verificado e o remetente.`);
  }
  if(req.method==='POST'&&path==='/api/admin/images'){
    let photo;try{photo=parseProductImage((await body(req)).dataUrl);}catch(error){return fail(res,400,error.message);}
    const id=randomBytes(16).toString('hex');
    await query('INSERT INTO product_images(id,mime,data,created_at) VALUES($1,$2,$3,$4)',[id,photo.mime,photo.base64,now()]);
    return send(res,201,{url:productImagePath(id)});
  }
  if(req.method==='POST'&&path==='/api/admin/tables/aliases'){
    const input=await body(req),codes=input.codes;
    if(!Array.isArray(codes)||codes.length<1||codes.length>TABLE_COUNT||new Set(codes.map(code=>Number(code.number))).size!==codes.length||codes.some(code=>!Number.isInteger(Number(code.number))||Number(code.number)<1||Number(code.number)>TABLE_COUNT||!(/^[a-f0-9]{48}$/).test(code.token||'')))return fail(res,400,'Códigos de mesa inválidos.');
    let imported=0;
    for(const code of codes){
      const number=Number(code.number);
      const owner=(await query('SELECT table_number FROM table_codes WHERE token=$1 UNION ALL SELECT table_number FROM table_code_aliases WHERE token=$1 LIMIT 1',[code.token]))[0];
      if(owner&&owner.table_number!==number)return fail(res,409,'Um QR Code já pertence a outra mesa.');
      const rows=await query('INSERT INTO table_code_aliases(table_number,token,created_at) VALUES($1,$2,$3) ON CONFLICT(token) DO NOTHING RETURNING table_number',[number,code.token,now()]);
      imported+=rows.length;
    }
    return send(res,200,{ok:true,imported});
  }
  const tableQr=path.match(/^\/api\/admin\/tables\/(\d+)\/qr\.svg$/);
  if(req.method==='GET'&&tableQr){
    const number=Number(tableQr[1]);
    if(number<1||number>TABLE_COUNT)return fail(res,404,'Mesa não encontrada.');
    const code=(await query('SELECT token FROM table_codes WHERE table_number=$1',[number]))[0];
    if(!code)return fail(res,404,'Mesa não encontrada.');
    const svg=await QRCode.toString(tableLink(req,number,code.token),{type:'svg',errorCorrectionLevel:'M',margin:2,width:440,color:{dark:'#193428',light:'#FFFFFF'}});
    res.setHeader('Content-Type','image/svg+xml; charset=utf-8');
    return res.status(200).send(svg);
  }
  const tableBillPath=path.match(/^\/api\/admin\/tables\/sessions\/(\d+)\/bill$/);
  if(req.method==='GET'&&tableBillPath){
    const session=(await query('SELECT * FROM table_sessions WHERE id=$1',[Number(tableBillPath[1])]))[0];
    if(!session)return fail(res,404,'Conta da mesa não encontrada.');
    return send(res,200,await tableBill(session,url.searchParams.get('width')||(await settings()).receiptWidth));
  }
  const tablePeoplePath=path.match(/^\/api\/admin\/tables\/sessions\/(\d+)\/people$/);
  if(req.method==='GET'&&tablePeoplePath){
    const session=(await query('SELECT * FROM table_sessions WHERE id=$1',[Number(tablePeoplePath[1])]))[0];
    if(!session)return fail(res,404,'Conta da mesa não encontrada.');
    const orders=await sessionOrders(session.id);
    return send(res,200,{session,...tableAccountSummary(orders,session.status==='paid'&&!orders.some(order=>order.table_payment_id))});
  }
  const personBill=path.match(/^\/api\/admin\/tables\/sessions\/(\d+)\/people\/bill$/);
  if(req.method==='GET'&&personBill){
    const session=(await query('SELECT * FROM table_sessions WHERE id=$1',[Number(personBill[1])]))[0];
    if(!session)return fail(res,404,'Conta da mesa não encontrada.');
    const orders=await sessionOrders(session.id),legacyPaid=session.status==='paid'&&!orders.some(order=>order.table_payment_id),person=tableAccountSummary(orders,legacyPaid).people.find(p=>p.key===personKey(url.searchParams.get('name')));
    if(!person)return fail(res,404,'Cliente não encontrado nesta mesa.');
    const paid=url.searchParams.get('paid')==='1',selected=orders.filter(order=>(paid?(legacyPaid||!!order.table_payment_id):(!legacyPaid&&!order.table_payment_id))&&personKey(order.customer)===person.key&&order.status!=='cancelled');
    if(!selected.length)return fail(res,409,paid?'Nenhum item pago por este cliente.':'Este cliente não possui saldo pendente.');
    const payment=paid&&!legacyPaid?(await query('SELECT method FROM table_person_payments WHERE id=$1',[selected[0].table_payment_id]))[0]:null;
    return send(res,200,buildPersonBill(session,selected,url.searchParams.get('width')||(await settings()).receiptWidth,person.name,legacyPaid?session.payment_method:payment?.method||''));
  }
  const tableDetail=path.match(/^\/api\/admin\/tables\/(\d+)\/detail$/);
  if(req.method==='GET'&&tableDetail){
    const number=Number(tableDetail[1]);
    if(number<1||number>TABLE_COUNT)return fail(res,404,'Mesa não encontrada.');
    const session=(await query("SELECT * FROM table_sessions WHERE table_number=$1 AND status IN ('open','billing') ORDER BY id DESC LIMIT 1",[number]))[0]||null;
    const [sessionItems,removalEvents]=session?await Promise.all([
      sessionOrders(session.id),
      query("SELECT e.order_id,e.detail,e.created_at FROM events e JOIN orders o ON o.id=e.order_id WHERE o.table_session_id=$1 AND e.event='table_item_removed' ORDER BY e.id",[session.id])
    ]):[[],[]];
    const removed=tableRemovalHistory(removalEvents);
    const orders=sessionItems.filter(order=>order.status!=='cancelled'||removed.has(Number(order.id))).map(order=>({...order,removedItems:removed.get(Number(order.id))||[]}));
    const closures=session?await query('SELECT customer_key,closed_at FROM table_person_closures WHERE session_id=$1',[session.id]):[];
    return send(res,200,{number,session,orders,...tableAccountSummary(orders),closures});
  }
  const tableAdd=path.match(/^\/api\/admin\/tables\/(\d+)\/items$/);
  if(req.method==='POST'&&tableAdd){
    const number=Number(tableAdd[1]),input=await body(req),current=await settings(),shift=await service(current);
    if(number<1||number>TABLE_COUNT)return fail(res,404,'Mesa não encontrada.');
    if(typeof input.print!=='boolean')return fail(res,400,'Escolha se deseja imprimir este lançamento.');
    const productId=Number(input.productId);
    if(!Number.isInteger(productId)||productId<1)return fail(res,400,'Produto inválido.');
    const product=(await query('SELECT * FROM products WHERE id=$1',[productId]))[0];
    const components=product?await query('SELECT * FROM products WHERE id=ANY($1::int[])',[comboItemsOf(product).map(part=>Number(part.productId))]):[];
    const lookup=new Map([product,...components].filter(Boolean).map(row=>[row.id,row]));
    const itemPeriod=tableProductPeriod(product,shift.period);
    let item;try{item=prepareTableItem(product,input,lookup,itemPeriod);}catch(error){return fail(res,409,error.message);}
    const responsible=clean(input.responsible).slice(0,80),customer=clean(input.customer).slice(0,80)||'Administrador',stamp=now();
    const existing=(await query("SELECT * FROM table_sessions WHERE table_number=$1 AND status IN ('open','billing')",[number]))[0];
    if(!existing&&responsible.length<2)return fail(res,400,'Informe o nome do responsável pela mesa.');
    if(!existing)await query("INSERT INTO table_sessions(table_number,status,responsible,opened_at) VALUES($1,'open',$2,$3) ON CONFLICT(table_number) WHERE status IN ('open','billing') DO NOTHING",[number,responsible,stamp]);
    const session=(await query("SELECT * FROM table_sessions WHERE table_number=$1 AND status IN ('open','billing')",[number]))[0];
    if(!session||session.status!=='open')return fail(res,409,'A conta desta mesa já foi fechada.');
    const rows=await query(`WITH new_order AS (
      INSERT INTO orders(token,customer,phone,fulfillment,address,reference,payment,notes,period,status,items,subtotal,discount,delivery_fee,total,coupon,created_at,updated_at,payment_status,cash_change_for,cash_change_due,table_number,table_session_id)
      SELECT $1,$2,'','table','','','Pagamento na mesa','',$3,'preparing',$4,$5,0,0,$5,'',$6,$6,'pay_at_table',0,0,$7,$8
      WHERE EXISTS(SELECT 1 FROM table_sessions WHERE id=$8 AND status='open' FOR UPDATE)
      AND NOT EXISTS(SELECT 1 FROM table_person_closures WHERE session_id=$8 AND customer_key=lower(btrim($2))) RETURNING id
    ), print AS (
      INSERT INTO print_jobs(order_id,kind,status,created_at)
      SELECT id,'pedido','awaiting_printer',$6 FROM new_order WHERE $9::boolean RETURNING id
    ), history AS (
      INSERT INTO events(order_id,event,detail,created_at)
      SELECT id,'created',$10,$6 FROM new_order RETURNING id
    ) SELECT id FROM new_order`,[randomBytes(18).toString('hex'),customer,itemPeriod,JSON.stringify([item]),item.lineTotal,stamp,number,session.id,input.print,`Lançamento pelo painel da mesa ${number} para ${customer}; impressão ${input.print?'solicitada':'dispensada'}.`]);
    return rows.length?send(res,201,{id:rows[0].id,printed:input.print}):fail(res,409,'A mesa ou a conta deste cliente já foi finalizada.');
  }
  const tableAssign=path.match(/^\/api\/admin\/tables\/orders\/(\d+)\/customer$/);
  if(req.method==='PATCH'&&tableAssign){
    const input=await body(req),id=Number(tableAssign[1]),customer=clean(input.customer).slice(0,80);
    if(customer.length<2||personKey(customer)==='administrador')return fail(res,400,'Informe o nome do cliente.');
    const rows=await query(`UPDATE orders SET customer=$2,updated_at=$3 WHERE id=$1 AND fulfillment='table'
      AND lower(btrim(customer))='administrador' AND status<>'cancelled' AND table_payment_id IS NULL
      AND EXISTS(SELECT 1 FROM table_sessions WHERE id=orders.table_session_id AND status='open' FOR UPDATE)
      AND NOT EXISTS(SELECT 1 FROM table_person_closures WHERE session_id=orders.table_session_id AND customer_key=lower(btrim($2)))
      RETURNING id`,[id,customer,now()]);
    if(!rows.length)return fail(res,409,'Esse pedido já foi pago, a mesa foi fechada ou a conta do cliente foi finalizada.');
    await event(id,'table_customer_assigned',JSON.stringify({from:'Administrador',to:customer}));
    return send(res,200,{ok:true,customer});
  }
  const tableRemove=path.match(/^\/api\/admin\/tables\/orders\/(\d+)\/items\/(\d+)$/);
  if(req.method==='DELETE'&&tableRemove){
    const input=await body(req),id=Number(tableRemove[1]),index=Number(tableRemove[2]),qty=Number(input.qty);
    const order=(await query("SELECT o.* FROM orders o JOIN table_sessions s ON s.id=o.table_session_id WHERE o.id=$1 AND o.fulfillment='table' AND s.status='open' AND o.table_payment_id IS NULL",[id]))[0];
    if(!order||order.status==='cancelled')return fail(res,409,'Pedido não encontrado ou mesa já fechada.');
    let change;try{change=removeTableItem(order,index,qty);}catch(error){return fail(res,400,error.message);}
    const stamp=now();
    const updated=await query(`UPDATE orders SET items=$1,subtotal=$2,total=$3,status=$4,updated_at=$5
      WHERE id=$6 AND items=$7 AND EXISTS(SELECT 1 FROM table_sessions WHERE id=orders.table_session_id AND status='open' FOR UPDATE)
      AND NOT EXISTS(SELECT 1 FROM table_person_closures WHERE session_id=orders.table_session_id AND customer_key=lower(btrim(orders.customer))) RETURNING id`,
      [JSON.stringify(change.items),change.subtotal,change.total,change.status,stamp,id,order.items]);
    if(!updated.length)return fail(res,409,'A conta mudou. Atualize a mesa e tente novamente.');
    if(!change.items.length)await query("UPDATE print_jobs SET status='cancelled',error='Pedido removido da conta antes da impressão.' WHERE order_id=$1 AND status IN ('pending','awaiting_printer')",[id]);
    await event(id,'table_item_removed',JSON.stringify({name:change.removed.name,qty:change.removed.qty,lineTotal:change.removed.lineTotal}));
    return send(res,200,{ok:true,total:change.total,removed:change.removed});
  }
  const tablePrintLast=path.match(/^\/api\/admin\/tables\/sessions\/(\d+)\/print-last$/);
  if(req.method==='POST'&&tablePrintLast){
    const id=Number(tablePrintLast[1]);
    const session=(await query("SELECT id FROM table_sessions WHERE id=$1 AND status='open'",[id]))[0];
    if(!session)return fail(res,409,'A mesa não está em atendimento.');
    const order=(await query("SELECT id FROM orders WHERE table_session_id=$1 AND status<>'cancelled' ORDER BY id DESC LIMIT 1",[id]))[0];
    if(!order)return fail(res,404,'Nenhum pedido para imprimir nesta mesa.');
    const prior=(await query("SELECT kind,status FROM print_jobs WHERE order_id=$1 AND kind IN ('pedido','reimpressao') ORDER BY id DESC LIMIT 1",[order.id]))[0];
    if(prior&&['pending','awaiting_printer','printing'].includes(prior.status))return fail(res,409,'A última comanda já está na fila de impressão.');
    const kind=prior?'reimpressao':'pedido';
    return send(res,201,{orderId:order.id,jobId:await enqueuePrint(order.id,kind)});
  }
  const tableClose=path.match(/^\/api\/admin\/tables\/sessions\/(\d+)\/close$/);
  if(req.method==='POST'&&tableClose){
    const id=Number(tableClose[1]),stamp=now();
    const rows=await query(`WITH closed AS (
      UPDATE table_sessions SET status='billing',closed_at=$1 WHERE id=$2 AND status='open'
      AND EXISTS(SELECT 1 FROM orders WHERE table_session_id=$2 AND status<>'cancelled') RETURNING id
    ), bill AS (
      INSERT INTO print_jobs(order_id,table_session_id,kind,status,created_at)
      SELECT NULL,id,'conta_mesa','awaiting_printer',$1 FROM closed RETURNING id
    ) SELECT id FROM closed`,[stamp,id]);
    return rows.length?send(res,200,{ok:true,sessionId:id}):fail(res,409,'A mesa está vazia ou a conta já foi fechada.');
  }
  const tableReopen=path.match(/^\/api\/admin\/tables\/sessions\/(\d+)\/reopen$/);
  if(req.method==='POST'&&tableReopen){
    const id=Number(tableReopen[1]),stamp=now();
    const rows=await query("UPDATE table_sessions SET status='open',closed_at='' WHERE id=$1 AND status='billing' RETURNING id,table_number",[id]);
    if(!rows.length)return fail(res,409,'Somente contas fechadas e ainda não pagas podem ser reabertas.');
    await query("UPDATE print_jobs SET status='cancelled',error='Conta reaberta antes do pagamento; uma nova via será emitida no próximo fechamento.' WHERE table_session_id=$1 AND kind IN ('conta_mesa','reimpressao_conta') AND status IN ('pending','awaiting_printer')",[id]);
    return send(res,200,{ok:true,sessionId:id,tableNumber:rows[0].table_number,reopenedAt:stamp});
  }
  const tablePay=path.match(/^\/api\/admin\/tables\/sessions\/(\d+)\/pay$/);
  if(req.method==='POST'&&tablePay){
    const input=await body(req),method=clean(input.method);
    if(!['Dinheiro','Pix','Cartão'].includes(method))return fail(res,400,'Escolha Dinheiro, Pix ou Cartão.');
    const id=Number(tablePay[1]),stamp=now();
    const rows=await query(`WITH target AS (
      SELECT id,responsible FROM table_sessions WHERE id=$1 AND status='billing' FOR UPDATE
    ), due AS (
      SELECT o.id,o.total FROM orders o JOIN target t ON t.id=o.table_session_id
      WHERE o.status<>'cancelled' AND o.table_payment_id IS NULL FOR UPDATE OF o
    ), payment AS (
      INSERT INTO table_person_payments(session_id,customer,amount,method,paid_at)
      SELECT $1,COALESCE(MAX(t.responsible),'Mesa'),SUM(d.total)::integer,$2,$3 FROM due d CROSS JOIN target t HAVING COUNT(d.id)>0 RETURNING id
    ), linked AS (
      UPDATE orders SET table_payment_id=(SELECT id FROM payment) WHERE id IN (SELECT id FROM due) RETURNING id
    ), finished AS (
      UPDATE table_sessions SET status='paid',paid_at=$3,
      payment_method=CASE WHEN EXISTS(SELECT 1 FROM table_person_payments WHERE session_id=$1) THEN 'Dividido' ELSE $2 END
      WHERE id=$1 AND EXISTS(SELECT 1 FROM linked) RETURNING *
    ) SELECT * FROM finished`,[id,method,stamp]);
    if(!rows.length)return fail(res,409,'Feche a conta antes de registrar o pagamento.');
    try{await queueTablePaymentEmail(rows[0],await sessionOrders(rows[0].id));await sendOwnerEmail(`table-paid-${rows[0].id}`);}
    catch(error){console.error('Yume table email:',error);}
    return send(res,200,{ok:true});
  }
  const personPay=path.match(/^\/api\/admin\/tables\/sessions\/(\d+)\/people\/pay$/);
  const personClose=path.match(/^\/api\/admin\/tables\/sessions\/(\d+)\/people\/close$/);
  if(req.method==='POST'&&personClose){
    const input=await body(req),id=Number(personClose[1]),key=personKey(input.name),stamp=now();
    const rows=await query(`INSERT INTO table_person_closures(session_id,customer_key,customer,closed_at)
      SELECT s.id,$2,MIN(o.customer),$3 FROM table_sessions s JOIN orders o ON o.table_session_id=s.id
      WHERE s.id=$1 AND s.status='open' AND o.status<>'cancelled' AND o.table_payment_id IS NULL
      AND lower(btrim(o.customer))=$2 GROUP BY s.id
      ON CONFLICT(session_id,customer_key) DO NOTHING RETURNING session_id`,[id,key,stamp]);
    if(!rows.length)return fail(res,409,'A conta deste cliente já foi finalizada ou não tem consumo pendente.');
    return send(res,200,{ok:true});
  }
  const personReopen=path.match(/^\/api\/admin\/tables\/sessions\/(\d+)\/people\/reopen$/);
  if(req.method==='POST'&&personReopen){
    const input=await body(req),id=Number(personReopen[1]),key=personKey(input.name);
    const rows=await query(`DELETE FROM table_person_closures c WHERE c.session_id=$1 AND c.customer_key=$2
      AND EXISTS(SELECT 1 FROM table_sessions s WHERE s.id=c.session_id AND s.status='open')
      AND NOT EXISTS(SELECT 1 FROM table_person_payments p WHERE p.session_id=c.session_id AND lower(btrim(p.customer))=$2)
      RETURNING session_id`,[id,key]);
    return rows.length?send(res,200,{ok:true}):fail(res,409,'Esta conta já está aberta ou já foi paga.');
  }
  if(req.method==='POST'&&personPay){
    const input=await body(req),method=clean(input.method),key=personKey(input.name),id=Number(personPay[1]),stamp=now();
    if(!['Dinheiro','Pix','Cartão'].includes(method))return fail(res,400,'Escolha Dinheiro, Pix ou Cartão.');
    const rows=await query(`WITH target AS (
      SELECT id FROM table_sessions WHERE id=$1 AND (status='billing' OR status='open' AND EXISTS
        (SELECT 1 FROM table_person_closures WHERE session_id=$1 AND customer_key=$2)) FOR UPDATE
    ), due AS (
      SELECT o.id,o.total,o.customer FROM orders o JOIN target t ON t.id=o.table_session_id
      WHERE o.status<>'cancelled' AND o.table_payment_id IS NULL AND lower(btrim(o.customer))=$2 FOR UPDATE OF o
    ), payment AS (
      INSERT INTO table_person_payments(session_id,customer,amount,method,paid_at)
      SELECT $1,MIN(customer),SUM(total)::integer,$3,$4 FROM due HAVING COUNT(*)>0 RETURNING id,amount
    ), linked AS (
      UPDATE orders SET table_payment_id=(SELECT id FROM payment) WHERE id IN (SELECT id FROM due) RETURNING id
    ), finished AS (
      UPDATE table_sessions SET status='paid',paid_at=$4,
      payment_method=CASE WHEN EXISTS(SELECT 1 FROM table_person_payments WHERE session_id=$1) THEN 'Dividido' ELSE $3 END
      WHERE id=$1 AND EXISTS(SELECT 1 FROM linked)
      AND NOT EXISTS(SELECT 1 FROM orders WHERE table_session_id=$1 AND status<>'cancelled' AND table_payment_id IS NULL AND id NOT IN (SELECT id FROM linked)) RETURNING id
    ) SELECT payment.id,payment.amount,(SELECT COUNT(*) FROM finished)::integer AS finished FROM payment`,[id,key,method,stamp]);
    if(!rows.length)return fail(res,409,'Finalize a conta deste cliente antes de receber ou confira o saldo.');
    if(rows[0].finished){const session=(await query('SELECT * FROM table_sessions WHERE id=$1',[id]))[0];try{await queueTablePaymentEmail(session,await sessionOrders(id));await sendOwnerEmail(`table-paid-${id}`);}catch(error){console.error('Yume table email:',error);}}
    return send(res,200,{ok:true,amount:rows[0].amount,tablePaid:!!rows[0].finished});
  }
  const personPrint=path.match(/^\/api\/admin\/tables\/sessions\/(\d+)\/people\/print$/);
  if(req.method==='POST'&&personPrint){
    const input=await body(req),session=(await query('SELECT * FROM table_sessions WHERE id=$1',[Number(personPrint[1])]))[0];
    if(!session)return fail(res,404,'Conta da mesa não encontrada.');
    const orders=await sessionOrders(session.id),legacyPaid=session.status==='paid'&&!orders.some(order=>order.table_payment_id);
    const person=tableAccountSummary(orders,legacyPaid).people.find(p=>p.key===personKey(input.name));
    if(!person)return fail(res,404,'Cliente não encontrado nesta mesa.');
    const paid=input.paid===true,orderIds=paid?person.orderIds.filter(id=>!person.dueOrderIds.includes(id)):person.dueOrderIds;
    if(!orderIds.length)return fail(res,409,'Não há itens nesta conta individual para imprimir.');
    const payment=paid&&!legacyPaid?(await query('SELECT method FROM table_person_payments WHERE id=(SELECT table_payment_id FROM orders WHERE id=$1)',[orderIds[0]]))[0]:null;
    const snapshot=JSON.stringify({customer:person.name,orderIds,paidMethod:legacyPaid?session.payment_method:payment?.method||''});
    const rows=await query("INSERT INTO print_jobs(order_id,table_session_id,kind,status,created_at,bill_snapshot) VALUES(NULL,$1,'conta_individual','awaiting_printer',$2,$3) RETURNING id",[session.id,now(),snapshot]);
    return send(res,201,{jobId:rows[0].id});
  }
  const tableReprint=path.match(/^\/api\/admin\/tables\/sessions\/(\d+)\/reprint$/);
  if(req.method==='POST'&&tableReprint){
    const session=(await query('SELECT id,status FROM table_sessions WHERE id=$1',[Number(tableReprint[1])]))[0];
    if(!session||session.status==='open')return fail(res,409,'Feche a conta antes de reimprimir.');
    const rows=await query("INSERT INTO print_jobs(order_id,table_session_id,kind,status,created_at) VALUES(NULL,$1,'reimpressao_conta','awaiting_printer',$2) RETURNING id",[session.id,now()]);
    return send(res,201,{jobId:rows[0].id});
  }
  if(req.method==='GET'&&path==='/api/admin/dashboard/live'){
    const view=clean(url.searchParams.get('view'));
    if(!['overview','orders_online','orders_in_person','orders_archive','tables','printing','products','combos','schedule','revenue','coupons','reports','payments','fiscal'].includes(view))return fail(res,400,'Seção inválida.');
    await retryOwnerEmails(1);
    await query("UPDATE print_jobs SET status='error',error='Envio interrompido. Confira a impressora antes de reenviar.' WHERE status='printing' AND claimed_at<>'' AND ((printer LIKE 'Estação web%' AND claimed_at<$2) OR (printer NOT LIKE 'Estação web%' AND claimed_at<$1))",[new Date(Date.now()-3*60_000).toISOString(),new Date(Date.now()-15*60_000).toISOString()]);
    const today=localStamp().date,includeArchive=view==='orders_archive';
    const [groups,current,specialDates,occupiedRows]=await Promise.all([liveOrderGroups(today,includeArchive),settings(),dates(),query("SELECT COUNT(*) AS occupied, COALESCE(SUM(CASE WHEN status='billing' THEN 1 ELSE 0 END),0) AS billing FROM table_sessions WHERE status IN ('open','billing')")]);
    const accepted=groups.todayFinancialOrders.filter(order=>!['cancelled','awaiting_payment'].includes(order.status));
    const revenue=accepted.reduce((sum,order)=>sum+order.total,0);
    const live={todayOrders:groups.todayOrders,occupiedTableCount:Number(occupiedRows[0]?.occupied||0),billingTableCount:Number(occupiedRows[0]?.billing||0),metrics:{todayOrders:accepted.length,revenue,average:accepted.length?Math.round(revenue/accepted.length):0,active:groups.todayOrders.filter(order=>!['delivered','cancelled'].includes(order.status)).length},localDate:today};
    if(includeArchive)live.archiveOrders=groups.archiveOrders;
    if(['orders_in_person','tables'].includes(view))live.tables=await tableDashboard(req);
    if(['printing','tables'].includes(view))live.jobs=await query('SELECT j.*,o.customer,ts.table_number FROM print_jobs j LEFT JOIN orders o ON o.id=j.order_id LEFT JOIN table_sessions ts ON ts.id=j.table_session_id ORDER BY j.id DESC LIMIT 80');
    if(view==='tables')live.tableHistory=await tableHistory();
    if(['reports','payments'].includes(view)){
      const rows=await query('SELECT * FROM orders ORDER BY id DESC LIMIT 100');
      live.orders=rows.map(orderOutForTable);
    }
    if(view==='payments'){
      const [emailSummary,checkoutErrors]=await Promise.all([
        query('SELECT status,COUNT(*)::integer AS count FROM owner_notifications GROUP BY status'),
        query("SELECT e.order_id,e.detail,e.created_at FROM events e JOIN orders o ON o.id=e.order_id WHERE e.event='payment_error' AND o.payment_status='pending' AND COALESCE(o.payment_url,'')='' ORDER BY e.id DESC LIMIT 1")
      ]);
      live.payment={infinitePayConfigured:infinitePayReady(current.infinitePayHandle),lastCheckoutError:checkoutErrors[0]||null,ownerEmailConfigured:!!process.env.RESEND_API_KEY,ownerEmailRecipient:process.env.YUME_OWNER_EMAIL||'controledevendasyume@gmail.com',ownerEmailSummary:Object.fromEntries(emailSummary.map(row=>[row.status,row.count]))};
      live.tableHistory=await tableHistory();
    }
    if(view==='overview'||view==='printing'||view==='tables'){
      const errors=live.jobs||await query('SELECT status FROM print_jobs ORDER BY id DESC LIMIT 80');
      live.metrics.printErrors=errors.filter(job=>job.status==='error').length;
    }
    const shift=serviceAt(new Date(),current,specialDates);
    live.period=shift.period;live.localTime=shift.localTime;live.nextTransitionMs=shift.nextTransitionMs;live.nextOpeningMs=shift.nextOpeningMs;
    return send(res,200,live);
  }
  if(req.method==='GET'&&path==='/api/admin/dashboard'){
    await retryOwnerEmails(1);
    await query("UPDATE print_jobs SET status='error',error='Envio interrompido. Confira a impressora antes de reenviar.' WHERE status='printing' AND claimed_at<>'' AND ((printer LIKE 'Estação web%' AND claimed_at<$2) OR (printer NOT LIKE 'Estação web%' AND claimed_at<$1))",[new Date(Date.now()-3*60_000).toISOString(),new Date(Date.now()-15*60_000).toISOString()]);
    const today=localStamp().date;
    const [orderGroups,products,current,specialDates,coupons,jobs,tables,tableHistoryRows,emailSummary,checkoutErrors]=await Promise.all([
      dashboardOrderGroups(today),query('SELECT * FROM products ORDER BY active DESC,period,category,id'),settings(),dates(),
      query('SELECT * FROM coupons ORDER BY code'),query('SELECT j.*,o.customer,ts.table_number FROM print_jobs j LEFT JOIN orders o ON o.id=j.order_id LEFT JOIN table_sessions ts ON ts.id=j.table_session_id ORDER BY j.id DESC LIMIT 80'),tableDashboard(req),tableHistory(),
      query("SELECT status,COUNT(*)::integer AS count FROM owner_notifications GROUP BY status"),
      query("SELECT e.order_id,e.detail,e.created_at FROM events e JOIN orders o ON o.id=e.order_id WHERE e.event='payment_error' AND o.payment_status='pending' AND COALESCE(o.payment_url,'')='' ORDER BY e.id DESC LIMIT 1")
    ]);
    const {orders,todayOrders,archiveOrders,todayFinancialOrders}=orderGroups;
    const accepted=todayFinancialOrders.filter(order=>!['cancelled','awaiting_payment'].includes(order.status));
    const revenue=accepted.reduce((sum,order)=>sum+order.total,0),shift=serviceAt(new Date(),current,specialDates);
    return send(res,200,{orders,todayOrders,archiveOrders,products:catalogOut(products),settings:current,specialDates,
      calendar:calendarDays(Number(today.slice(0,4)),Number(today.slice(5,7)),current,specialDates),
      payment:{infinitePayConfigured:infinitePayReady(current.infinitePayHandle),lastCheckoutError:checkoutErrors[0]||null,ownerEmailConfigured:!!process.env.RESEND_API_KEY,ownerEmailRecipient:process.env.YUME_OWNER_EMAIL||'controledevendasyume@gmail.com',ownerEmailSummary:Object.fromEntries(emailSummary.map(row=>[row.status,row.count]))},appDownloadAvailable:true,cloudMode:true,coupons,jobs,tables,tableHistory:tableHistoryRows,
      metrics:{todayOrders:accepted.length,revenue,average:accepted.length?Math.round(revenue/accepted.length):0,active:todayOrders.filter(order=>!['delivered','cancelled'].includes(order.status)).length,printErrors:jobs.filter(job=>job.status==='error').length},
      period:shift.period,localTime:shift.localTime,localDate:shift.localDate,nextTransitionMs:shift.nextTransitionMs,nextOpeningMs:shift.nextOpeningMs});
  }
  if(req.method==='GET'&&path==='/api/admin/calendar'){
    const month=url.searchParams.get('month')||localStamp().date.slice(0,7);
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return fail(res,400,'Mês inválido.');
    const [current,specialDates]=await Promise.all([settings(),dates()]);
    return send(res,200,{month,days:calendarDays(Number(month.slice(0,4)),Number(month.slice(5,7)),current,specialDates),specialDates});
  }
  if(req.method==='PUT'&&path==='/api/admin/calendar'){
    const input=await body(req),date=clean(input.date),name=clean(input.name),kind=clean(input.kind);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(Date.parse(date+'T12:00:00Z'))||new Date(date+'T12:00:00Z').toISOString().slice(0,10)!==date||!['holiday','regular','open','breakfast','dinner','closed'].includes(kind)||name.length<2)return fail(res,400,'Data, nome ou tipo inválido.');
    await query('INSERT INTO special_dates(date,name,kind) VALUES($1,$2,$3) ON CONFLICT(date) DO UPDATE SET name=excluded.name,kind=excluded.kind',[date,name.slice(0,90),kind]);
    return send(res,200,{ok:true});
  }
  if(req.method==='DELETE'&&path==='/api/admin/calendar'){
    const date=url.searchParams.get('date');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date||''))return fail(res,400,'Data inválida.');
    await query('DELETE FROM special_dates WHERE date=$1',[date]);return send(res,200,{ok:true});
  }
  if(req.method==='PUT'&&path==='/api/admin/time-blocks'){
    const input=await body(req),current=await settings();
    let blocks;try{blocks=addTimeBlock(current.timeBlocks,input,randomBytes(8).toString('hex'));}catch(error){return fail(res,400,error.message);}
    await query("INSERT INTO settings(key,value) VALUES('timeBlocks',$1) ON CONFLICT(key) DO UPDATE SET value=excluded.value",[blocks]);
    return send(res,200,{timeBlocks:JSON.parse(blocks)});
  }
  if(req.method==='DELETE'&&path==='/api/admin/time-blocks'){
    const id=clean(url.searchParams.get('id')),current=await settings();
    let blocks;try{blocks=removeTimeBlock(current.timeBlocks,id);}catch(error){return fail(res,404,error.message);}
    await query("INSERT INTO settings(key,value) VALUES('timeBlocks',$1) ON CONFLICT(key) DO UPDATE SET value=excluded.value",[blocks]);
    return send(res,200,{timeBlocks:JSON.parse(blocks)});
  }
  const hideOrderPath=path.match(/^\/api\/admin\/orders\/(\d+)$/);
  if(req.method==='DELETE'&&hideOrderPath){
    const id=Number(hideOrderPath[1]),stamp=now();
    const hidden=await query("UPDATE orders SET panel_hidden_at=$1 WHERE id=$2 AND COALESCE(panel_hidden_at,'')='' RETURNING id",[stamp,id]);
    if(!hidden.length)return fail(res,404,'Pedido não encontrado nas listas.');
    await event(id,'panel_hidden','Pedido removido das listas administrativas; registro financeiro preservado.');
    return send(res,200,{ok:true,id});
  }
  const statusPath=path.match(/^\/api\/admin\/orders\/(\d+)\/status$/);
  if(req.method==='PATCH'&&statusPath){
    const input=await body(req),status=clean(input.status),id=Number(statusPath[1]);
    if(!['preparing','ready','on_the_way','delivered','cancelled'].includes(status))return fail(res,400,'Status inválido.');
    const order=(await query('SELECT * FROM orders WHERE id=$1',[id]))[0];
    if(!order)return fail(res,404,'Pedido não encontrado.');
    if(['InfinitePay','InfinitePay Demo'].includes(order.payment)&&!['paid','demo_paid'].includes(order.payment_status)&&status!=='cancelled')return fail(res,409,'Aguarde a confirmação do pagamento.');
    if(status===order.status)return send(res,200,{ok:true});
    const next={received:['preparing'],preparing:[order.fulfillment==='delivery'?'on_the_way':'ready'],ready:['delivered']};
    if(status!=='cancelled'&&!next[order.status]?.includes(status))return fail(res,409,'Conclua a etapa atual antes de avançar o pedido.');
    if(status==='cancelled'&&['delivered','cancelled'].includes(order.status))return fail(res,409,'Este pedido já foi finalizado.');
    const stamp=now();
    const updated=await query('UPDATE orders SET status=$1,dispatched_at=$2,updated_at=$3 WHERE id=$4 AND status=$5 RETURNING id',[status,status==='on_the_way'?stamp:order.dispatched_at||'',stamp,id,order.status]);
    if(!updated.length)return fail(res,409,'O pedido mudou. Atualize a página.');
    await event(id,'status',status);return send(res,200,{ok:true});
  }
  const reprint=path.match(/^\/api\/admin\/orders\/(\d+)\/reprint$/);
  if(req.method==='POST'&&reprint){
    const id=Number(reprint[1]),order=(await query('SELECT payment,payment_status FROM orders WHERE id=$1',[id]))[0];
    if(!order)return fail(res,404,'Pedido não encontrado.');
    if(['InfinitePay','InfinitePay Demo'].includes(order.payment)&&!['paid','demo_paid'].includes(order.payment_status))return fail(res,409,'Aguarde a confirmação do pagamento antes de imprimir.');
    return send(res,201,{jobId:await enqueuePrint(id,'reimpressao')});
  }
  const receipt=path.match(/^\/api\/admin\/orders\/(\d+)\/receipt$/);
  if(req.method==='GET'&&receipt){
    const order=orderOut((await query('SELECT * FROM orders WHERE id=$1',[Number(receipt[1])]))[0],true);
    if(!order)return fail(res,404,'Pedido não encontrado.');
    const width=url.searchParams.get('width')||(await settings()).receiptWidth;
    const content=buildReceipt(order,width,'Visualização');
    if(url.searchParams.get('format')==='json')return send(res,200,content);
    res.setHeader('Content-Type','text/plain; charset=utf-8');
    return res.status(200).send(receiptText(content));
  }
  if(req.method==='GET'&&path==='/api/admin/receipt/sample'){
    const order=sampleOrder(),receipt=buildReceipt(order,url.searchParams.get('width')||(await settings()).receiptWidth,'Exemplo de impressão');
    return send(res,200,{...receipt,sampleAt:order.created_at});
  }
  if(req.method==='POST'&&path==='/api/admin/prints/test'){
    const input=await body(req),width=clean(input.width),sampleAt=clean(input.sampleAt),stamp=Date.parse(sampleAt);
    if(!['58','80'].includes(width)||!Number.isFinite(stamp)||Math.abs(Date.now()-stamp)>86_400_000)return fail(res,400,'Atualize a prévia da comanda e escolha uma largura válida.');
    const jobs=await query("INSERT INTO print_jobs(order_id,kind,status,receipt_width,sample_at,created_at) VALUES(NULL,'teste','awaiting_printer',$1,$2,$3) RETURNING id",[width,new Date(stamp).toISOString(),now()]);
    return send(res,201,{jobId:jobs[0].id,status:'awaiting_printer'});
  }
  if(req.method==='GET'&&path==='/api/admin/export'){
    const orders=await query('SELECT * FROM orders ORDER BY id DESC');
    res.setHeader('Content-Type','text/csv; charset=utf-8');
    res.setHeader('Content-Disposition','attachment; filename="yume-pedidos.csv"');
    return res.status(200).send(exportCsv(orders));
  }
  if(req.method==='GET'&&path==='/api/admin/printers'){
    const current=await settings(),rows=await query('SELECT station_id,host,printers,last_seen FROM printer_agents ORDER BY last_seen DESC LIMIT 10');
    const stations=rows.map(row=>({id:row.station_id,host:row.host,lastSeen:row.last_seen,online:Date.now()-Date.parse(row.last_seen)<75_000,printers:JSON.parse(row.printers||'[]')}));
    const printers=[...new Set(stations.filter(station=>station.online).flatMap(station=>station.printers))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
    return send(res,200,{printers,stations,selected:current.printerName,error:stations.some(station=>station.online)?'':'Abra o aplicativo Yume Estação no Windows para detectar as impressoras.'});
  }
  if(req.method==='POST'&&path==='/api/admin/printers/heartbeat'){
    const input=await body(req),stationId=clean(input.stationId),host=clean(input.host).slice(0,80);
    if(!/^[a-f0-9-]{32,36}$/i.test(stationId)||!host||!Array.isArray(input.printers)||input.printers.length>50)return fail(res,400,'Dados da estação inválidos.');
    const printers=[...new Set(input.printers.map(name=>clean(name).slice(0,140)).filter(Boolean))];
    await query('INSERT INTO printer_agents(station_id,host,printers,last_seen) VALUES($1,$2,$3,$4) ON CONFLICT(station_id) DO UPDATE SET host=excluded.host,printers=excluded.printers,last_seen=excluded.last_seen',[stationId,host,JSON.stringify(printers),now()]);
    const current=await settings();
    return send(res,200,{printerName:current.printerName,receiptWidth:current.receiptWidth,available:printers.includes(current.printerName)});
  }
  if(req.method==='PUT'&&path==='/api/admin/settings'){
    const input=await body(req),allowed=['breakfastStart','breakfastEnd','holidayBreakfastStart','holidayBreakfastEnd','dinnerStart','dinnerEnd','periodOverride','deliveryFeeNear','deliveryFeeMiddle','deliveryFeeFar','estimatedMinutes','openOrders','banner','printMode','printerName','receiptWidth','infinitePayHandle','menuCategoryOrder','whatsappPickupTemplate','whatsappDeliveryTemplate'];
    const proposed={...await settings()},entries=[];
    for(const key of allowed){
      if(!(key in input))continue;
      const value=clean(input[key]);
      if((key.endsWith('Start')||key.endsWith('End'))&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(value))return fail(res,400,'Horário inválido.');
      if(key==='periodOverride'&&!['auto','breakfast','dinner','closed'].includes(value))return fail(res,400,'Período inválido.');
      if(key==='printMode'&&!['simulation','windows'].includes(value))return fail(res,400,'Modo de impressão inválido.');
      if(key==='receiptWidth'&&!['58','80'].includes(value))return fail(res,400,'Largura inválida.');
      if(key==='infinitePayHandle'&&!/^[a-z0-9][a-z0-9._-]{2,79}$/i.test(value.replace(/^\$/,'')))return fail(res,400,'InfiniteTag inválida.');
      if(key==='menuCategoryOrder'&&!validCategoryOrder(value,(await query('SELECT DISTINCT category FROM products')).map(row=>row.category)))return fail(res,400,'Atualize o painel e confira as categorias antes de salvar a ordem.');
      if(key.startsWith('whatsapp')&&(!value||value.length>800))return fail(res,400,'A mensagem do WhatsApp deve ter entre 1 e 800 caracteres.');
      if(['deliveryFeeNear','deliveryFeeMiddle','deliveryFeeFar','estimatedMinutes'].includes(key)&&(!/^\d+$/.test(value)||Number(value)>100000))return fail(res,400,'Valor inválido.');
      proposed[key]=key==='infinitePayHandle'?value.replace(/^\$/,''):value;entries.push([key,proposed[key]]);
    }
    if(!(proposed.breakfastStart<proposed.breakfastEnd&&proposed.holidayBreakfastStart<proposed.holidayBreakfastEnd&&proposed.dinnerStart<proposed.dinnerEnd&&proposed.breakfastEnd<=proposed.dinnerStart&&proposed.holidayBreakfastEnd<=proposed.dinnerStart))return fail(res,400,'Os horários devem estar em ordem, sem sobreposição.');
    if(entries.length){
      const placeholders=entries.map((_,i)=>`($${i*2+1},$${i*2+2})`).join(',');
      await query(`INSERT INTO settings(key,value) VALUES ${placeholders} ON CONFLICT(key) DO UPDATE SET value=excluded.value`,entries.flat());
    }
    return send(res,200,{settings:await settings()});
  }
  if(req.method==='PUT'&&path==='/api/admin/combos'){
    const input=await body(req),id=Number(input.id)||0;
    const ingredients=await query("SELECT * FROM products WHERE combo_items='[]'");
    let combo;try{combo=validateComboInput(input,ingredients);}catch(error){return fail(res,400,error.message);}
    const values=[combo.name,combo.description,combo.price,'Combos promocionais',combo.period,combo.image,'Oferta da casa',input.popular?1:0,input.active?1:0,'[]',combo.images,0,JSON.stringify(combo.items)];
    if(id){
      const rows=await query("UPDATE products SET name=$1,description=$2,price=$3,category=$4,period=$5,image=$6,badge=$7,popular=$8,active=$9,extras=$10,images=$11,quote_only=$12,combo_items=$13 WHERE id=$14 AND combo_items<>'[]' RETURNING id",[...values,id]);
      return rows.length?send(res,200,{id,originalPrice:combo.originalPrice}):fail(res,404,'Combo não encontrado.');
    }
    const rows=await query('INSERT INTO products(name,description,price,category,period,image,badge,popular,active,extras,images,quote_only,combo_items) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id',values);
    return send(res,201,{id:rows[0].id,originalPrice:combo.originalPrice});
  }
  if(req.method==='PUT'&&path==='/api/admin/products'){
    const input=await body(req),id=Number(input.id),price=Number(input.price);
    if(!clean(input.name)||!Number.isInteger(price)||price<0||!['breakfast','dinner','both'].includes(input.period))return fail(res,400,'Produto inválido.');
    if(input.extras!==undefined&&!Array.isArray(input.extras))return fail(res,400,'Opções do produto inválidas.');
    const rawExtras=input.extras||[];
    if(rawExtras.length>30||rawExtras.some(extra=>!extra||!clean(extra.id)||!clean(extra.name)||!Number.isInteger(Number(extra.price))||Number(extra.price)<0||Number(extra.price)>100000))return fail(res,400,'Opções do produto inválidas.');
    const extras=rawExtras.map(extra=>({id:clean(extra.id).slice(0,50),name:clean(extra.name).slice(0,80),price:Number(extra.price),...(clean(extra.requiredGroup)?{requiredGroup:clean(extra.requiredGroup).slice(0,60)}:{})}));
    if(new Set(extras.map(extra=>extra.id)).size!==extras.length)return fail(res,400,'Cada opção precisa ter um código diferente.');
    const groups=[...new Set(extras.map(extra=>extra.requiredGroup).filter(Boolean))];
    if(groups.some(group=>extras.filter(extra=>extra.requiredGroup===group).length<2))return fail(res,400,'Cada escolha obrigatória precisa de pelo menos duas opções.');
    let image,images;try{({image,images}=validateProductPhotos(input));}catch(error){return fail(res,400,error.message);}
    const values=[clean(input.name).slice(0,100),clean(input.description).slice(0,350),price,clean(input.category).slice(0,60),input.period,image,clean(input.badge).slice(0,50),input.popular?1:0,input.active?1:0,JSON.stringify(extras),JSON.stringify(images.length?images:[image]),input.quoteOnly?1:0];
    if(id){
      const updated=await query("UPDATE products SET name=$1,description=$2,price=$3,category=$4,period=$5,image=$6,badge=$7,popular=$8,active=$9,extras=$10,images=$11,quote_only=$12 WHERE id=$13 AND combo_items='[]' RETURNING id",[...values,id]);
      return updated.length?send(res,200,{id}):fail(res,404,'Produto não encontrado.');
    }
    const created=await query('INSERT INTO products(name,description,price,category,period,image,badge,popular,active,extras,images,quote_only) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id',values);
    return send(res,201,{id:created[0].id});
  }
  const productPath=path.match(/^\/api\/admin\/products\/(\d+)$/);
  if(req.method==='PATCH'&&productPath){
    const input=await body(req);
    if(typeof input.active!=='boolean')return fail(res,400,'Informe se o produto está ativo.');
    const rows=await query('UPDATE products SET active=$1 WHERE id=$2 RETURNING id',[input.active?1:0,Number(productPath[1])]);
    return rows.length?send(res,200,{id:rows[0].id,active:input.active}):fail(res,404,'Produto não encontrado.');
  }
  if(req.method==='DELETE'&&productPath){
    const rows=await query('DELETE FROM products WHERE id=$1 RETURNING id',[Number(productPath[1])]);
    return rows.length?send(res,200,{deleted:true,id:rows[0].id}):fail(res,404,'Produto não encontrado.');
  }
  if(req.method==='PUT'&&path==='/api/admin/coupons'){
    const input=await body(req),code=clean(input.code).toUpperCase(),percent=Number(input.percent);
    if(!/^[A-Z0-9]{3,16}$/.test(code)||!Number.isInteger(percent)||percent<1||percent>50)return fail(res,400,'Cupom inválido.');
    await query('INSERT INTO coupons(code,percent,active) VALUES($1,$2,$3) ON CONFLICT(code) DO UPDATE SET percent=excluded.percent,active=excluded.active',[code,percent,input.active?1:0]);
    return send(res,200,{ok:true});
  }
  const claim=path==='/api/admin/prints/claim';
  if(req.method==='POST'&&claim){
    const input=await body(req),printerName=clean(input.printerName).slice(0,140),width=clean(input.width||'80');
    if(!printerName||/^(fax|microsoft print to pdf|microsoft xps document writer|onenote)/i.test(printerName)||!['58','80'].includes(width))return fail(res,400,'Selecione 58 ou 80 mm para a impressão térmica.');
    await query("UPDATE print_jobs SET status='error',error='Envio interrompido. Confira a impressora antes de reenviar.' WHERE status='printing' AND claimed_at<>'' AND ((printer LIKE 'Estação web%' AND claimed_at<$2) OR (printer NOT LIKE 'Estação web%' AND claimed_at<$1))",[new Date(Date.now()-3*60_000).toISOString(),new Date(Date.now()-15*60_000).toISOString()]);
    const jobs=await query(`WITH candidate AS (
      SELECT id FROM print_jobs WHERE status IN ('pending','awaiting_printer') ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1
    ) UPDATE print_jobs SET status='printing',attempts=attempts+1,printer=$1,claimed_at=$2,error=''
    WHERE id IN (SELECT id FROM candidate) RETURNING *`,[printerName,now()]);
    if(!jobs.length)return send(res,200,{job:null});
    const job=jobs[0],isTest=job.kind==='teste',isTableBill=['conta_mesa','reimpressao_conta'].includes(job.kind);
    if(job.kind==='conta_individual'){
      const session=(await query('SELECT * FROM table_sessions WHERE id=$1',[job.table_session_id]))[0];
      if(!session)return fail(res,404,'Conta da mesa não encontrada para impressão.');
      const snapshot=JSON.parse(job.bill_snapshot||'{}');
      const orders=(await sessionOrders(session.id)).filter(order=>snapshot.orderIds?.includes(Number(order.id)));
      return send(res,200,{job,receipt:buildPersonBill(session,orders,width,snapshot.customer,snapshot.paidMethod)});
    }
    if(isTableBill){
      const session=(await query('SELECT * FROM table_sessions WHERE id=$1',[job.table_session_id]))[0];
      if(!session)return fail(res,404,'Conta da mesa não encontrada para impressão.');
      if(session.status==='open'){
        await query("UPDATE print_jobs SET status='cancelled',error='Conta reaberta antes do pagamento.' WHERE id=$1 AND status='printing'",[job.id]);
        return send(res,200,{job:null});
      }
      return send(res,200,{job,receipt:await tableBill(session,width)});
    }
    const order=isTest?sampleOrder(job.sample_at):orderOut((await query('SELECT * FROM orders WHERE id=$1',[job.order_id]))[0],true);
    if(!order)return fail(res,404,'Pedido não encontrado para a comanda.');
    return send(res,200,{job,receipt:buildReceipt(order,isTest?job.receipt_width:width,isTest?'Exemplo de impressão':job.kind==='reimpressao'?'Reimpressão':'Primeira via')});
  }
  const finish=path.match(/^\/api\/admin\/prints\/(\d+)\/complete$/);
  if(req.method==='POST'&&finish){
    const input=await body(req),id=Number(finish[1]),status=input.success===true?'printed':input.printerUnavailable===true?'awaiting_printer':'error';
    const jobs=await query("UPDATE print_jobs SET status=$1,error=$2,printed_at=$3 WHERE id=$4 AND status='printing' RETURNING order_id,printer",[status,status==='printed'?'':clean(input.error).slice(0,500),status==='printed'?now():'',id]);
    if(!jobs.length)return fail(res,409,'Esta comanda não está em impressão. Confira a fila.');
    if(jobs[0].order_id!==null)await event(jobs[0].order_id,status==='printed'?'printed':status==='error'?'print_error':'printer_unavailable',status==='printed'?jobs[0].printer:clean(input.error).slice(0,200));
    return send(res,200,{ok:true,status});
  }
  const retry=path.match(/^\/api\/admin\/prints\/(\d+)\/retry$/);
  if(req.method==='POST'&&retry){
    const rows=await query("UPDATE print_jobs SET status='awaiting_printer',attempts=0,error='' WHERE id=$1 AND status IN ('error','awaiting_printer') RETURNING id",[Number(retry[1])]);
    return rows.length?send(res,200,{ok:true}):fail(res,409,'Esta comanda não pode ser reenviada agora.');
  }
  return fail(res,404,'Rota não encontrada.');
}

export default async function handleCloudApi(req,res){
  res.setHeader('Cache-Control','no-store');
  const url=new URL(req.url,'https://yume.local');
  const rewrite=url.searchParams.get('route');
  const path=rewrite?`/api/${rewrite.replace(/^\/+/, '')}`:url.pathname;
  try{
    if(path==='/api/admin-page'&&req.method==='GET'){
      res.setHeader('Content-Type','text/html; charset=utf-8');
      return res.status(200).send(loggedIn(req)?adminPage:adminLoginPage);
    }
    if(path==='/download-app'||path==='/api/download-app'){
      res.writeHead(302,{Location:'/downloads/Yume-Estacao-Instalador.exe','Cache-Control':'no-store'});return res.end();
    }
    if(!path.startsWith('/api/'))return fail(res,404,'Rota não encontrada.');
    await ensureDatabase();
    if(req.method==='GET'&&(/^\/api\/orders\/\d+$/.test(path)||path==='/api/admin/dashboard'||path==='/api/admin/dashboard/live'))await finalizeDueDeliveries();
    if((req.method==='GET'&&(/^\/api\/orders\/\d+$/.test(path)||path==='/api/admin/dashboard'||path==='/api/admin/dashboard/live'))||(req.method==='POST'&&/^\/api\/orders\/\d+\/pay$/.test(path)))await expirePendingPayments();
    const result=await publicRoutes(req,res,path,url);
    if(result!==null)return result;
    const admin=await adminRoutes(req,res,path,url);
    return admin!==null?admin:fail(res,404,'Rota não encontrada.');
  }catch(error){
    console.error('Yume cloud:',error);
    return fail(res,error instanceof SyntaxError?400:500,error instanceof SyntaxError?'JSON inválido.':'Erro interno.');
  }
}
