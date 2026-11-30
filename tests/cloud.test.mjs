import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { previousDay } from '../order-history.js';

process.env.NODE_ENV='test';
process.env.YUME_ADMIN_PASSWORD='senha-de-teste';
process.env.YUME_SESSION_SECRET='segredo-longo-apenas-para-este-teste';
process.env.PUBLIC_BASE_URL='https://www.yumeculinariaoriental.com.br';
const {setTestClient,query,ensureDatabase}=await import('../cloud/db.js');
const {default:handle}=await import('../cloud/api.js');
const pg=new PGlite();
const observedQueries=[];
setTestClient({query:async(sql,params=[])=>{observedQueries.push(sql);return (await pg.query(sql,params)).rows;}});
const preservedTableCode='f'.repeat(48);
await pg.query('CREATE TABLE table_codes (table_number INTEGER PRIMARY KEY, token TEXT NOT NULL UNIQUE)');
await pg.query('INSERT INTO table_codes(table_number,token) VALUES(1,$1)',[preservedTableCode]);

async function request(method,path,payload,cookie=''){
  const headers={cookie};
  let status=200,result,head={};
  const res={
    setHeader(name,value){head[name.toLowerCase()]=value;},
    status(code){status=code;return this;},
    json(value){result=value;return this;},
    send(value){result=value;return this;},
    writeHead(code,values){status=code;head={...head,...values};return this;},
    end(){return this;}
  };
  await handle({method,url:path,headers,body:payload},res);
  return {status,result,head};
}

let response=await request('GET','/api/bootstrap');
assert.equal(response.status,200,JSON.stringify(response.result));
assert.equal(response.head['cache-control'],'public, max-age=0, must-revalidate');
assert.equal(response.head['vercel-cdn-cache-control'],'public, s-maxage=30');
assert.ok(response.result.products.length>0);
assert.equal(response.result.deliveryNeighborhoods.length,13);
assert.equal(response.result.deliveryNeighborhoods.find(zone=>zone.id==='centro').fee,700);
assert.equal(response.result.deliveryNeighborhoods.find(zone=>zone.id==='nova-palmares').fee,1000);
assert.equal(response.result.deliveryNeighborhoods.find(zone=>zone.id==='quilombo-3').fee,1200);
assert.equal(response.result.deliveryNeighborhoods.find(zone=>zone.id==='other').fee,1000);
setTestClient({query:async(sql,params=[])=>{observedQueries.push(sql);return (await pg.query(sql,params)).rows;}});
observedQueries.length=0;
await ensureDatabase();
assert.deepEqual(observedQueries,['SELECT value FROM settings WHERE key=$1'],'Nova instância deve validar a versão do banco sem repetir migrações');

response=await request('POST','/api/admin/login',{password:'senha-de-teste'});
assert.equal(response.status,200);
const cookie=response.head['set-cookie'].split(';')[0];
assert.ok(cookie.startsWith('yume_admin='));
assert.equal((await request('GET','/api/admin/monthly')).status,401);
response=await request('GET','/api/admin/monthly',undefined,cookie);
assert.equal(response.status,200);
assert.equal(response.result.invoices.length,12);
assert.equal(response.result.invoices[0].month,'2026-11');
assert.equal(response.result.invoices[0].status,'paid_external');
assert.equal(response.result.invoices[1].amount,13000);
assert.equal(response.result.configured,false);
const todayForBilling=response.result.localDate;
await pg.query("UPDATE monthly_invoices SET due_on='2099-01-01' WHERE status='pending'");
await pg.query("UPDATE monthly_invoices SET due_on=$1 WHERE month='2026-12'",[todayForBilling]);
assert.equal((await request('GET','/api/admin/dashboard',undefined,cookie)).status,200);
await pg.query("UPDATE monthly_invoices SET due_on=$1 WHERE month='2026-12'",[previousDay(todayForBilling)]);
assert.equal((await request('GET','/api/admin/dashboard',undefined,cookie)).status,402);
assert.equal((await request('GET','/api/admin/monthly',undefined,cookie)).status,200);
assert.equal((await request('POST','/api/admin/monthly/2026-12/checkout',{},cookie)).status,502);
process.env.YUME_BILLING_INFINITEPAY_API_KEY='test-billing-key';
const originalFetch=globalThis.fetch,providerCalls=[];
let providerAmount=13000;
globalThis.fetch=async(_url,options)=>{providerCalls.push({url:String(_url),options});return {ok:true,json:async()=>String(_url).endsWith('/links')?{url:'https://checkout.infinitepay.io/test-billing'}:{paid:true,amount:providerAmount}};};
try{
  response=await request('POST','/api/admin/monthly/2026-12/checkout',{},cookie);
  assert.equal(response.status,200,JSON.stringify(response.result));
  assert.equal(response.result.url,'https://checkout.infinitepay.io/test-billing');
  assert.equal(providerCalls[0].options.headers['X-Api-Key'],'test-billing-key');
  assert.equal(JSON.parse(providerCalls[0].options.body).items[0].price,13000);
  response=await request('POST','/api/billing/infinitepay/webhook',{order_nsu:'yume-mensalidade-2026-12',transaction_nsu:'test-transaction',invoice_slug:'test-invoice'});
  assert.equal(response.status,200,JSON.stringify(response.result));
  assert.equal(response.result.paid,true);
  assert.equal((await request('GET','/api/admin/monthly',undefined,cookie)).result.invoices[1].status,'paid_online');
  assert.equal((await request('GET','/api/admin/dashboard',undefined,cookie)).status,200);
  providerAmount=12999;
  response=await request('POST','/api/billing/infinitepay/webhook',{order_nsu:'yume-mensalidade-2027-01',transaction_nsu:'wrong-value',invoice_slug:'test-invoice'});
  assert.equal(response.status,200);
  assert.equal(response.result.paid,false);
  assert.equal((await request('GET','/api/admin/monthly',undefined,cookie)).result.invoices[2].status,'pending');
}finally{globalThis.fetch=originalFetch;delete process.env.YUME_BILLING_INFINITEPAY_API_KEY;}
const stationId='77c7e9d3-adec-4f4e-b29a-94a4398f9fdd';
assert.equal((await request('POST','/api/admin/printers/heartbeat',{stationId,host:'COZINHA',printers:['Elgin i7 Plus']})).status,401);
response=await request('POST','/api/admin/printers/heartbeat',{stationId,host:'COZINHA',printers:['Elgin i7 Plus','Microsoft Print to PDF']},cookie);
assert.equal(response.status,200);
assert.equal(response.result.available,false);
response=await request('GET','/api/admin/printers',undefined,cookie);
assert.equal(response.status,200);
assert.deepEqual(response.result.printers,['Elgin i7 Plus','Microsoft Print to PDF']);
assert.equal(response.result.stations[0].online,true);
assert.equal(response.result.stations[0].host,'COZINHA');
assert.equal((await request('PUT','/api/admin/settings',{printMode:'windows',printerName:'Elgin i7 Plus',receiptWidth:'80'},cookie)).status,200);
response=await request('POST','/api/admin/printers/heartbeat',{stationId,host:'COZINHA',printers:['Elgin i7 Plus']},cookie);
assert.equal(response.result.available,true);
assert.equal(response.result.printerName,'Elgin i7 Plus');

const tinyPng='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Y8r8AAAAASUVORK5CYII=';
assert.equal((await request('POST','/api/admin/images',{dataUrl:tinyPng})).status,401);
assert.equal((await request('POST','/api/admin/images',{dataUrl:'data:text/html;base64,PGgxPg=='},cookie)).status,400);
response=await request('POST','/api/admin/images',{dataUrl:tinyPng},cookie);
assert.equal(response.status,201,JSON.stringify(response.result));
const uploadedImage=response.result.url;
assert.match(uploadedImage,/^\/api\/images\/[a-f0-9]{32}$/);
response=await request('GET',uploadedImage);
assert.equal(response.status,200);
assert.ok(Buffer.isBuffer(response.result));
assert.equal(response.head['content-type'],'image/png');
assert.equal(response.head['vercel-cdn-cache-control'],'public, s-maxage=31536000, immutable');
response=await request('PUT','/api/admin/products',{name:'Produto com foto',description:'Foto enviada pelo painel',price:1200,category:'Teste',period:'breakfast',image:uploadedImage,images:[uploadedImage],active:true,extras:[]},cookie);
assert.equal(response.status,201,JSON.stringify(response.result));
const photoProductId=response.result.id;
assert.equal((await request('PATCH',`/api/admin/products/${photoProductId}`,{active:false})).status,401);
assert.equal((await request('PATCH',`/api/admin/products/${photoProductId}`,{active:false},cookie)).status,200);
assert.equal((await query('SELECT active FROM products WHERE id=$1',[photoProductId]))[0].active,0);
assert.equal((await request('PATCH',`/api/admin/products/${photoProductId}`,{active:true},cookie)).status,200);
assert.equal((await request('DELETE',`/api/admin/products/${photoProductId}`,undefined,cookie)).status,200);
assert.equal((await query('SELECT id FROM products WHERE id=$1',[photoProductId])).length,0);

const sample=(await request('GET','/api/admin/receipt/sample?width=58',undefined,cookie)).result;
assert.equal(sample.width,58);
assert.equal((await request('POST','/api/admin/prints/test',{width:58,sampleAt:sample.sampleAt})).status,401);
assert.equal((await request('POST','/api/admin/prints/test',{width:50,sampleAt:sample.sampleAt},cookie)).status,400);
response=await request('POST','/api/admin/prints/test',{width:58,sampleAt:sample.sampleAt},cookie);
assert.equal(response.status,201,JSON.stringify(response.result));
const testJobId=response.result.jobId;
response=await request('POST','/api/admin/prints/claim',{printerName:'Impressora teste 80 mm',width:'80'},cookie);
assert.equal(response.result.job.id,testJobId);
assert.equal(response.result.job.kind,'teste');
assert.deepEqual(response.result.receipt.lines,sample.lines);
assert.equal(response.result.receipt.width,58);
assert.equal((await request('POST',`/api/admin/prints/${testJobId}/complete`,{success:true},cookie)).status,200);
const testDashboard=(await request('GET','/api/admin/dashboard',undefined,cookie)).result;
assert.equal(testDashboard.orders.length,0);
assert.equal(testDashboard.jobs[0].status,'printed');
assert.equal(testDashboard.jobs[0].kind,'teste');
observedQueries.length=0;
response=await request('GET','/api/admin/dashboard/live?view=orders_online',undefined,cookie);
assert.equal(response.status,200,JSON.stringify(response.result));
assert.deepEqual(response.result.todayOrders,[]);
assert.equal(response.result.products,undefined);
assert.equal(response.result.calendar,undefined);
assert.equal(response.result.jobs,undefined);
assert.equal(response.result.metrics.todayOrders,0);
assert.equal(response.result.occupiedTableCount,0);
assert.equal(response.result.billingTableCount,0);
assert.ok(!observedQueries.some(sql=>/FROM products|FROM coupons|SELECT \* FROM table_sessions|FROM table_codes|FROM print_jobs j/i.test(sql)),'Atualização de pedidos não deve consultar catálogo, mesas completas nem histórico de impressão');
response=await request('GET','/api/admin/dashboard/live?view=printing',undefined,cookie);
assert.equal(response.status,200,JSON.stringify(response.result));
assert.equal(response.result.jobs[0].kind,'teste');
assert.equal(response.result.products,undefined);
assert.equal((await request('GET','/api/admin/dashboard/live?view=orders_online')).status,401);

for(const [period,expected] of [['breakfast','breakfast'],['dinner','dinner'],['closed','all']]){
  response=await request('PUT','/api/admin/settings',{periodOverride:period},cookie);
  assert.equal(response.status,200,JSON.stringify(response.result));
  response=await request('GET','/api/bootstrap');
  assert.equal(response.result.browsePeriod,expected);
  assert.equal(response.result.acceptingOrders,period!=='closed');
  if(period!=='closed')assert.ok(response.result.products.every(product=>product.period===period||product.period==='both'));
  else {
    assert.ok(response.result.products.length>=90);
    assert.ok(response.result.products.some(product=>product.period==='breakfast')&&response.result.products.some(product=>product.period==='dinner'));
  }
  if(period==='dinner'){
    const quoteOnly=response.result.products.filter(product=>product.quoteOnly);
    assert.equal(quoteOnly.length,2);
    assert.ok(quoteOnly.every(product=>product.price===0));
    const unavailable=await request('POST','/api/orders',{
      customer:'Cliente Teste',phone:'81999999999',fulfillment:'pickup',payment:'Dinheiro na entrega',
      items:[{productId:quoteOnly[0].id,qty:1,extras:[],note:''}]
    });
    assert.equal(unavailable.status,409);
  }
}
response=await request('POST','/api/orders',{customer:'Fora do horário',phone:'81999999999',fulfillment:'pickup',payment:'Dinheiro na entrega',items:[]});
assert.equal(response.status,409);

await request('PUT','/api/admin/settings',{periodOverride:'breakfast'},cookie);
const breakfast=(await request('GET','/api/bootstrap')).result.products.find(product=>!product.quoteOnly);
assert.ok(breakfast);
response=await request('POST','/api/orders',{
  customer:'Cliente Teste',phone:'81999999999',fulfillment:'pickup',address:'',reference:'',
  payment:'Dinheiro na entrega',cashChangeFor:100,notes:'Sem pimenta',items:[{productId:breakfast.id,qty:1,extras:[],note:'Quentinho'}]
});
assert.equal(response.status,201,JSON.stringify(response.result));
const {id,token}=response.result;

response=await request('GET',`/api/orders/${id}?token=${token}`);
assert.equal(response.status,200);
assert.equal(response.result.order.kitchen.status,'awaiting_printer');
assert.equal(response.result.order.status,'preparing');
assert.equal(response.result.order.cash_change_for,10000);

response=await request('POST','/api/admin/prints/claim',{printerName:'Impressora teste 80 mm',width:'80'},cookie);
assert.equal(response.status,200,JSON.stringify(response.result));
assert.equal(response.result.job.order_id,id);
assert.ok(response.result.receipt.lines.filter(line=>line.style==='item').map(line=>line.text.replace(/\s*R\$.*$/,'').trim()).join(' ').includes(breakfast.name));
assert.ok(response.result.receipt.lines.some(line=>line.text.includes('Troco para')));
const jobId=response.result.job.id;
response=await request('POST',`/api/admin/prints/${jobId}/complete`,{success:true},cookie);
assert.equal(response.status,200);
assert.equal((await request('GET',`/api/orders/${id}?token=${token}`)).result.order.kitchen.status,'printed');

response=await request('PATCH',`/api/admin/orders/${id}/status`,{status:'ready'},cookie);
assert.equal(response.status,200);
assert.equal((await request('GET',`/api/orders/${id}?token=${token}`)).result.order.status,'ready');
response=await request('PATCH',`/api/admin/orders/${id}/status`,{status:'delivered'},cookie);
assert.equal(response.status,200);
assert.equal((await request('GET',`/api/orders/${id}?token=${token}`)).result.order.status,'delivered');

response=await request('POST',`/api/admin/orders/${id}/reprint`,{},cookie);
assert.equal(response.status,201);
const allJobs=await query('SELECT kind,status FROM print_jobs WHERE order_id=$1 ORDER BY id',[id]);
assert.deepEqual(allJobs.map(job=>job.kind),['pedido','reimpressao']);

response=await request('POST','/api/orders',{
  customer:'Pagamento Teste',phone:'81999999999',fulfillment:'pickup',address:'',reference:'',
  payment:'InfinitePay Demo',notes:'',items:[{productId:breakfast.id,qty:1,extras:[],note:''}]
});
assert.equal(response.status,201,JSON.stringify(response.result));
const demo=response.result;
assert.equal((await request('GET',`/api/orders/${demo.id}?token=${demo.token}`)).result.order.kitchen.status,'not_queued');
response=await request('POST','/api/payments/demo/confirm',{id:demo.id,token:demo.token});
assert.equal(response.status,200,JSON.stringify(response.result));
assert.equal((await request('GET',`/api/orders/${demo.id}?token=${demo.token}`)).result.order.kitchen.status,'awaiting_printer');
assert.equal((await request('GET',`/api/orders/${demo.id}?token=${demo.token}`)).result.order.status,'preparing');

const deliveryBase={
  customer:'Entrega Teste',phone:'81999999999',fulfillment:'delivery',address:'Rua da Paz, 100',reference:'',
  payment:'Dinheiro na entrega',cashChangeFor:0,notes:'',items:[{productId:breakfast.id,qty:1,extras:[],note:''}]
};
response=await request('POST','/api/orders',{...deliveryBase});
assert.equal(response.status,400);
response=await request('POST','/api/orders',{...deliveryBase,neighborhood:'centro'});
assert.equal(response.status,201,JSON.stringify(response.result));
const delivery=response.result;
const savedDelivery=(await query('SELECT * FROM orders WHERE id=$1',[delivery.id]))[0];
assert.equal(savedDelivery.neighborhood,'Centro');
assert.equal(savedDelivery.delivery_fee,700);
assert.equal(savedDelivery.total,savedDelivery.subtotal-savedDelivery.discount+700);
for(const [neighborhood,fee,name] of [['nova-palmares',1000,'Nova Palmares'],['quilombo-3',1200,'Quilombo 3']]){
  const created=await request('POST','/api/orders',{...deliveryBase,neighborhood});
  assert.equal(created.status,201,JSON.stringify(created.result));
  const saved=(await query('SELECT * FROM orders WHERE id=$1',[created.result.id]))[0];
  assert.equal(saved.delivery_fee,fee);
  assert.equal(saved.neighborhood,name);
}
assert.equal((await request('POST','/api/orders',{...deliveryBase,neighborhood:'other'})).status,400);
response=await request('POST','/api/orders',{...deliveryBase,neighborhood:'other',neighborhoodName:'Bairro Novo'});
assert.equal(response.status,201,JSON.stringify(response.result));
const otherDelivery=(await query('SELECT * FROM orders WHERE id=$1',[response.result.id]))[0];
assert.equal(otherDelivery.neighborhood,'Bairro Novo');
assert.equal(otherDelivery.delivery_fee,1000);
response=await request('PATCH',`/api/admin/orders/${delivery.id}/status`,{status:'on_the_way'},cookie);
assert.equal(response.status,200);
assert.ok((await request('GET',`/api/orders/${delivery.id}?token=${delivery.token}`)).result.order.dispatched_at);
await query('UPDATE orders SET dispatched_at=$1 WHERE id=$2',[new Date(Date.now()-181000).toISOString(),delivery.id]);
assert.equal((await request('GET',`/api/orders/${delivery.id}?token=${delivery.token}`)).result.order.status,'delivered');

response=await request('GET','/download-app');
assert.equal(response.status,302);
assert.equal(response.head.Location,'/downloads/Yume-Estacao-Instalador.exe');

// Cada QR Code identifica apenas a mesa correspondente e compartilha a conta ativa.
const tableDashboard=(await request('GET','/api/admin/dashboard',undefined,cookie)).result;
assert.equal(tableDashboard.tables.length,25);
assert.equal(new Set(tableDashboard.tables.map(table=>table.url)).size,25);
assert.ok(tableDashboard.tables.every(table=>table.url.includes(`/cardapio?mesa=${table.number}&codigo=`)));
assert.equal(new URL(tableDashboard.tables[0].url).searchParams.get('codigo'),preservedTableCode);
assert.deepEqual(tableDashboard.tables.map(table=>table.number),Array.from({length:25},(_,index)=>index+1));
const tableUrl=new URL(tableDashboard.tables[0].url);
assert.equal(tableUrl.origin,process.env.PUBLIC_BASE_URL);
const tableCode=tableUrl.searchParams.get('codigo');
assert.equal((await request('GET','/api/admin/tables/1/qr.svg')).status,401);
const qr=await request('GET','/api/admin/tables/1/qr.svg',undefined,cookie);
assert.equal(qr.status,200);
assert.ok(qr.result.includes('<svg'));
assert.equal((await request('GET','/api/admin/tables/25/qr.svg',undefined,cookie)).status,200);
const table25Code=new URL(tableDashboard.tables[24].url).searchParams.get('codigo');
assert.equal((await request('GET',`/api/tables/25?codigo=${table25Code}`)).status,200);
assert.equal((await request('GET','/api/tables/1?codigo=invalido')).status,404);
assert.equal((await request('GET',`/api/tables/1?codigo=${tableCode}`)).result.total,0);
const oldTableCode='a'.repeat(48);
assert.equal((await request('POST','/api/admin/tables/aliases',{codes:[{number:1,token:oldTableCode}]})).status,401);
assert.equal((await request('POST','/api/admin/tables/aliases',{codes:[{number:1,token:oldTableCode}]},cookie)).status,200);
assert.equal((await request('GET',`/api/tables/1?codigo=${oldTableCode}`)).status,200);
assert.equal((await request('GET',`/api/tables/2?codigo=${oldTableCode}`)).status,404);

const tableOrder={customer:'Ana na mesa',fulfillment:'table',tableNumber:1,tableCode:oldTableCode,items:[{productId:breakfast.id,qty:1,extras:[],note:'Sem cebola'}]};
response=await request('POST','/api/orders',tableOrder);
assert.equal(response.status,201,JSON.stringify(response.result));
const firstTableOrder=response.result;
response=await request('POST','/api/orders',{...tableOrder,customer:'Bruno na mesa',items:[{productId:breakfast.id,qty:2,extras:[],note:''}]});
assert.equal(response.status,201,JSON.stringify(response.result));
const secondTableOrder=response.result;
const tableState=(await request('GET',`/api/tables/1?codigo=${tableCode}`)).result;
assert.equal(tableState.orders.length,2);
assert.equal(tableState.total,breakfast.price*3);
assert.equal(tableState.session.status,'open');
assert.equal((await request('GET',`/api/orders/${firstTableOrder.id}?token=${firstTableOrder.token}`)).result.order.kitchen.status,'awaiting_printer');
assert.equal((await request('GET',`/api/orders/${secondTableOrder.id}?token=${secondTableOrder.token}`)).result.order.kitchen.status,'awaiting_printer');
const beforeClose=(await request('GET','/api/admin/dashboard',undefined,cookie)).result;
assert.equal(beforeClose.jobs.filter(job=>job.table_session_id===tableState.session.id&&job.kind==='conta_mesa').length,0);
assert.equal((await request('POST','/api/admin/prints/claim',{printerName:'Estação web',width:'50'},cookie)).status,400);

await query("UPDATE print_jobs SET status='printed' WHERE status='awaiting_printer' AND order_id NOT IN ($1,$2)",[firstTableOrder.id,secondTableOrder.id]);
for(const id of [firstTableOrder.id,secondTableOrder.id]){
  const printed=await request('POST','/api/admin/prints/claim',{printerName:'Estação web',width:'80'},cookie);
  assert.equal(printed.status,200,JSON.stringify(printed.result));
  assert.equal(printed.result.job.order_id,id);
  assert.ok(printed.result.receipt.lines.some(line=>line.text.includes('MESA 01')));
  assert.equal((await request('POST',`/api/admin/prints/${printed.result.job.id}/complete`,{success:true},cookie)).status,200);
}
const sessionId=tableState.session.id;
// O atendente lança e retira itens sem abrir o cardápio público.
assert.equal((await request('GET','/api/admin/tables/1/detail')).status,401);
response=await request('POST','/api/admin/tables/1/items',{productId:breakfast.id,qty:1,extras:[],note:'Sem açúcar',print:false},cookie);
assert.equal(response.status,201,JSON.stringify(response.result));
const manualNoPrint=response.result.id;
assert.equal((await query('SELECT id FROM print_jobs WHERE order_id=$1',[manualNoPrint])).length,0);
assert.equal((await request('GET','/api/admin/tables/1/detail',undefined,cookie)).result.orders.length,3);
response=await request('POST',`/api/admin/tables/sessions/${sessionId}/print-last`,{},cookie);
assert.equal(response.status,201,JSON.stringify(response.result));
assert.equal(response.result.orderId,manualNoPrint);
assert.equal((await request('POST',`/api/admin/tables/sessions/${sessionId}/print-last`,{},cookie)).status,409);
let manualPrint=await request('POST','/api/admin/prints/claim',{printerName:'Estação web',width:'80'},cookie);
assert.equal(manualPrint.result.job.order_id,manualNoPrint);
assert.equal((await request('POST',`/api/admin/prints/${manualPrint.result.job.id}/complete`,{success:true},cookie)).status,200);
response=await request('POST','/api/admin/tables/1/items',{productId:breakfast.id,qty:1,extras:[],note:'',print:true},cookie);
assert.equal(response.status,201,JSON.stringify(response.result));
const manualPrinted=response.result.id;
assert.equal((await query('SELECT kind FROM print_jobs WHERE order_id=$1',[manualPrinted]))[0].kind,'pedido');
response=await request('DELETE',`/api/admin/tables/orders/${secondTableOrder.id}/items/0`,{qty:1},cookie);
assert.equal(response.status,200,JSON.stringify(response.result));
let managedTable=(await request('GET','/api/admin/tables/1/detail',undefined,cookie)).result;
assert.equal(managedTable.total,breakfast.price*4);
assert.equal(managedTable.orders.find(order=>order.id===secondTableOrder.id).items[0].qty,1);
assert.deepEqual(managedTable.orders.find(order=>order.id===secondTableOrder.id).removedItems.map(item=>item.qty),[1]);
response=await request('DELETE',`/api/admin/tables/orders/${manualNoPrint}/items/0`,{qty:1},cookie);
assert.equal(response.status,200,JSON.stringify(response.result));
managedTable=(await request('GET','/api/admin/tables/1/detail',undefined,cookie)).result;
assert.equal(managedTable.total,breakfast.price*3);
assert.equal(managedTable.orders.find(order=>order.id===manualNoPrint).status,'cancelled');
assert.equal(managedTable.orders.find(order=>order.id===manualNoPrint).removedItems[0].name,breakfast.name);
assert.equal(managedTable.orders.find(order=>order.id===manualNoPrint).removedItems[0].lineTotal,breakfast.price);
assert.equal((await request('GET',`/api/tables/1?codigo=${tableCode}`)).result.orders.some(order=>order.id===manualNoPrint),false);
assert.equal((await query("SELECT status FROM orders WHERE id=$1",[manualNoPrint]))[0].status,'cancelled');
manualPrint=await request('POST','/api/admin/prints/claim',{printerName:'Estação web',width:'80'},cookie);
assert.equal(manualPrint.result.job.order_id,manualPrinted);
assert.equal((await request('POST',`/api/admin/prints/${manualPrint.result.job.id}/complete`,{success:true},cookie)).status,200);
response=await request('POST',`/api/admin/tables/sessions/${sessionId}/print-last`,{},cookie);
assert.equal(response.status,201,JSON.stringify(response.result));
assert.equal((await query('SELECT kind FROM print_jobs WHERE id=$1',[response.result.jobId]))[0].kind,'reimpressao');
manualPrint=await request('POST','/api/admin/prints/claim',{printerName:'Estação web',width:'80'},cookie);
assert.equal((await request('POST',`/api/admin/prints/${manualPrint.result.job.id}/complete`,{success:true},cookie)).status,200);
response=await request('POST',`/api/admin/tables/sessions/${sessionId}/close`,{},cookie);
assert.equal(response.status,200,JSON.stringify(response.result));
assert.equal((await request('POST',`/api/admin/tables/sessions/${sessionId}/close`,{},cookie)).status,409);
response=await request('POST',`/api/admin/tables/sessions/${sessionId}/reopen`,{},cookie);
assert.equal(response.status,200,JSON.stringify(response.result));
assert.equal((await request('GET',`/api/tables/1?codigo=${tableCode}`)).result.session.status,'open');
assert.equal((await query("SELECT status FROM print_jobs WHERE table_session_id=$1 AND kind='conta_mesa' ORDER BY id DESC LIMIT 1",[sessionId]))[0].status,'cancelled');
response=await request('POST','/api/admin/tables/1/items',{productId:breakfast.id,qty:1,extras:[],note:'Após reabertura',print:false},cookie);
assert.equal(response.status,201,JSON.stringify(response.result));
assert.equal((await request('GET','/api/admin/tables/1/detail',undefined,cookie)).result.total,breakfast.price*4);
assert.equal((await request('DELETE',`/api/admin/tables/orders/${response.result.id}/items/0`,{qty:1},cookie)).status,200);
assert.equal((await request('POST',`/api/admin/tables/sessions/${sessionId}/close`,{},cookie)).status,200);
const afterClose=(await request('GET','/api/admin/dashboard',undefined,cookie)).result;
assert.deepEqual(afterClose.jobs.filter(job=>job.table_session_id===sessionId&&job.kind==='conta_mesa').map(job=>job.status),['awaiting_printer','cancelled']);
const billingLive=(await request('GET','/api/admin/dashboard/live?view=orders_online',undefined,cookie)).result;
assert.equal(billingLive.occupiedTableCount,1);
assert.equal(billingLive.billingTableCount,1);
assert.equal((await request('GET',`/api/tables/1?codigo=${tableCode}`)).result.session.status,'billing');
assert.equal((await request('POST','/api/orders',tableOrder)).status,409);
assert.equal((await request('POST','/api/admin/tables/1/items',{productId:breakfast.id,qty:1,extras:[],print:true},cookie)).status,409);
assert.equal((await request('DELETE',`/api/admin/tables/orders/${firstTableOrder.id}/items/0`,{qty:1},cookie)).status,409);
const bill=await request('GET',`/api/admin/tables/sessions/${sessionId}/bill?width=80`,undefined,cookie);
assert.equal(bill.status,200);
assert.equal(bill.result.total,breakfast.price*3);
assert.ok(bill.result.lines.some(line=>line.text.includes('MESA 01')));
assert.ok(bill.result.lines.every(line=>line.text.length<=bill.result.columns));
const billJob=await request('POST','/api/admin/prints/claim',{printerName:'Estação web',width:'80'},cookie);
assert.equal(billJob.result.job.kind,'conta_mesa');
assert.equal(billJob.result.receipt.total,bill.result.total);
assert.deepEqual(billJob.result.receipt.lines,bill.result.lines);
assert.equal((await request('POST',`/api/admin/prints/${billJob.result.job.id}/complete`,{success:true},cookie)).status,200);
response=await request('POST',`/api/admin/tables/sessions/${sessionId}/pay`,{method:'Pix'},cookie);
assert.equal(response.status,200);
const paidLive=(await request('GET','/api/admin/dashboard/live?view=orders_online',undefined,cookie)).result;
assert.equal(paidLive.occupiedTableCount,0);
assert.equal(paidLive.billingTableCount,0);
assert.equal((await request('GET','/api/admin/revenue')).status,401);
assert.equal((await request('GET','/api/admin/revenue?date=2026-02-30',undefined,cookie)).status,400);
const revenueDate=(await request('GET','/api/admin/dashboard',undefined,cookie)).result.localDate;
const revenue=(await request('GET',`/api/admin/revenue?date=${revenueDate}`,undefined,cookie)).result;
assert.equal(revenue.day.entries.filter(entry=>entry.code==='Mesa 01').length,1);
assert.equal(revenue.day.entries.find(entry=>entry.code==='Mesa 01').amount,bill.result.total);
assert.equal(revenue.day.totals.presencial>=bill.result.total,true);
assert.equal(revenue.day.entries.some(entry=>entry.id===String(id)&&entry.source==='dinheiro'),true);
assert.equal(revenue.day.entries.some(entry=>entry.source==='online'&&entry.method==='InfinitePay Demo'),false);
assert.equal((await request('POST',`/api/admin/tables/sessions/${sessionId}/reopen`,{},cookie)).status,409);
assert.equal((await request('GET',`/api/tables/1?codigo=${tableCode}`)).result.session,null);
const openAdmin=await request('POST','/api/admin/tables/2/items',{productId:breakfast.id,qty:1,extras:[],note:'',responsible:'Mesa dois',print:false},cookie);
assert.equal(openAdmin.status,201,JSON.stringify(openAdmin.result));
const openAna=await request('POST','/api/admin/tables/2/items',{productId:breakfast.id,qty:1,extras:[],note:'',customer:'Ana dois',print:false},cookie);
assert.equal(openAna.status,201,JSON.stringify(openAna.result));
let openDetail=(await request('GET','/api/admin/tables/2/detail',undefined,cookie)).result;
const openSession=openDetail.session.id;
assert.equal((await request('PATCH',`/api/admin/tables/orders/${openAdmin.result.id}/customer`,{customer:'Bruno dois'},cookie)).status,200);
openDetail=(await request('GET','/api/admin/tables/2/detail',undefined,cookie)).result;
assert.equal(openDetail.total,breakfast.price*2);
assert.deepEqual(openDetail.people.map(person=>person.name),['Ana dois','Bruno dois']);
assert.equal((await request('POST',`/api/admin/tables/sessions/${openSession}/people/pay`,{name:'Bruno dois',method:'Pix'},cookie)).status,409);
assert.equal((await request('POST',`/api/admin/tables/sessions/${openSession}/people/close`,{name:'Bruno dois'},cookie)).status,200);
assert.equal((await request('POST','/api/admin/tables/2/items',{productId:breakfast.id,qty:1,extras:[],note:'',customer:'Bruno dois',print:false},cookie)).status,409);
assert.equal((await request('POST',`/api/admin/tables/sessions/${openSession}/people/reopen`,{name:'Bruno dois'},cookie)).status,200);
assert.equal((await request('POST',`/api/admin/tables/sessions/${openSession}/people/close`,{name:'Bruno dois'},cookie)).status,200);
response=await request('POST',`/api/admin/tables/sessions/${openSession}/people/pay`,{name:'Bruno dois',method:'Pix'},cookie);
assert.equal(response.status,200,JSON.stringify(response.result));
assert.equal(response.result.tablePaid,false);
openDetail=(await request('GET','/api/admin/tables/2/detail',undefined,cookie)).result;
assert.equal(openDetail.session.status,'open');
assert.equal(openDetail.paid,breakfast.price);
assert.equal(openDetail.due,breakfast.price);
const openBill=(await request('GET',`/api/admin/tables/sessions/${openSession}/bill`,undefined,cookie)).result;
assert.equal(openBill.due,breakfast.price);
assert.ok(openBill.lines.some(line=>line.style==='paid_item'&&line.text.includes('R$')));
assert.equal((await request('POST',`/api/admin/tables/sessions/${openSession}/people/reopen`,{name:'Bruno dois'},cookie)).status,409);
assert.equal((await request('POST','/api/admin/tables/2/items',{productId:breakfast.id,qty:1,extras:[],note:'',customer:'Ana dois',print:false},cookie)).status,201);
response=await request('POST','/api/orders',tableOrder);
assert.equal(response.status,201,JSON.stringify(response.result));
assert.notEqual((await request('GET',`/api/tables/1?codigo=${tableCode}`)).result.session.id,sessionId);
const splitSession=(await request('GET',`/api/tables/1?codigo=${tableCode}`)).result.session.id;
const splitAnaOrder=response.result.id;
response=await request('POST','/api/admin/tables/1/items',{productId:breakfast.id,qty:1,extras:[],note:'',customer:'Bruno na mesa',print:false},cookie);
assert.equal(response.status,201,JSON.stringify(response.result));
const splitBrunoOrder=response.result.id;
response=await request('POST','/api/admin/tables/1/items',{productId:breakfast.id,qty:1,extras:[],note:'',print:false},cookie);
assert.equal(response.status,201,JSON.stringify(response.result));
const splitAdminOrder=response.result.id;
let splitDetail=(await request('GET','/api/admin/tables/1/detail',undefined,cookie)).result;
assert.deepEqual(splitDetail.people.map(person=>person.name),['Administrador','Ana na mesa','Bruno na mesa']);
assert.equal(splitDetail.due,breakfast.price*3);
assert.equal((await request('GET',`/api/admin/tables/sessions/${splitSession}/people/bill?name=Bruno%20na%20mesa`,undefined,cookie)).result.total,breakfast.price);
assert.equal((await request('POST',`/api/admin/tables/sessions/${splitSession}/close`,{},cookie)).status,200);
await query("UPDATE print_jobs SET status='printed' WHERE status='awaiting_printer'");
response=await request('POST',`/api/admin/tables/sessions/${splitSession}/people/print`,{name:'Bruno na mesa'},cookie);
assert.equal(response.status,201,JSON.stringify(response.result));
const personalJob=await request('POST','/api/admin/prints/claim',{printerName:'Estação web',width:'80'},cookie);
assert.equal(personalJob.result.job.kind,'conta_individual');
assert.equal(personalJob.result.receipt.total,breakfast.price);
assert.ok(personalJob.result.receipt.lines.some(line=>line.text.includes('BRUNO')));
assert.equal((await request('POST',`/api/admin/prints/${personalJob.result.job.id}/complete`,{success:true},cookie)).status,200);
response=await request('POST',`/api/admin/tables/sessions/${splitSession}/people/pay`,{name:'Bruno na mesa',method:'Pix'},cookie);
assert.equal(response.status,200,JSON.stringify(response.result));
assert.equal(response.result.tablePaid,false);
assert.equal((await request('POST',`/api/admin/tables/sessions/${splitSession}/people/pay`,{name:'Bruno na mesa',method:'Pix'},cookie)).status,409);
splitDetail=(await request('GET','/api/admin/tables/1/detail',undefined,cookie)).result;
assert.equal(splitDetail.paid,breakfast.price);
assert.equal(splitDetail.due,breakfast.price*2);
assert.equal(splitDetail.people.find(person=>person.name==='Bruno na mesa').due,0);
assert.equal((await query('SELECT table_payment_id FROM orders WHERE id=$1',[splitBrunoOrder]))[0].table_payment_id>0,true);
assert.equal((await query('SELECT table_payment_id FROM orders WHERE id=$1',[splitAnaOrder]))[0].table_payment_id,null);
const splitGeneral=(await request('GET',`/api/admin/tables/sessions/${splitSession}/bill`,undefined,cookie)).result;
assert.equal(splitGeneral.total,breakfast.price*3);
assert.equal(splitGeneral.due,breakfast.price*2);
assert.equal((await request('POST',`/api/admin/tables/sessions/${splitSession}/pay`,{method:'Dinheiro'},cookie)).status,200);
assert.equal((await query('SELECT payment_method FROM table_sessions WHERE id=$1',[splitSession]))[0].payment_method,'Dividido');
assert.equal((await query('SELECT table_payment_id FROM orders WHERE id=$1',[splitAdminOrder]))[0].table_payment_id>0,true);
assert.equal((await request('POST',`/api/admin/tables/sessions/${splitSession}/pay`,{method:'Dinheiro'},cookie)).status,409);
const splitRevenue=(await request('GET',`/api/admin/revenue?date=${revenueDate}`,undefined,cookie)).result;
assert.equal(splitRevenue.day.entries.filter(entry=>entry.code==='Mesa 01').reduce((sum,entry)=>sum+entry.amount,0)>=bill.result.total+breakfast.price*3,true);
response=await request('POST','/api/orders',tableOrder);
assert.equal(response.status,201,JSON.stringify(response.result));
const soloSession=(await request('GET',`/api/tables/1?codigo=${tableCode}`)).result.session.id;
assert.equal((await request('POST',`/api/admin/tables/sessions/${soloSession}/close`,{},cookie)).status,200);
response=await request('POST',`/api/admin/tables/sessions/${soloSession}/people/pay`,{name:'Ana na mesa',method:'Cartão'},cookie);
assert.equal(response.status,200,JSON.stringify(response.result));
assert.equal(response.result.tablePaid,true);
assert.equal((await request('GET',`/api/tables/1?codigo=${tableCode}`)).result.session,null);
const [cuscuz]=await query("SELECT id,price FROM products WHERE name='Cuscuz recheado de carne de sol'");
const [coffee]=await query("SELECT id,price FROM products WHERE name='Café coado'");
const comboInput={name:'Combo Manhã Yume',description:'Cuscuz regional com café coado na hora.',period:'breakfast',price:1800,items:[{productId:cuscuz.id,qty:1},{productId:coffee.id,qty:1}],coverProductId:cuscuz.id,active:true,popular:true};
assert.equal((await request('PUT','/api/admin/combos',comboInput)).status,401);
assert.equal((await request('PUT','/api/admin/combos',{...comboInput,price:cuscuz.price+coffee.price},cookie)).status,400);
response=await request('PUT','/api/admin/combos',comboInput,cookie);
assert.equal(response.status,201,JSON.stringify(response.result));
const comboId=response.result.id;
assert.equal(response.result.originalPrice,cuscuz.price+coffee.price);
await request('PUT','/api/admin/settings',{periodOverride:'breakfast'},cookie);
const combo=(await request('GET','/api/bootstrap')).result.products.find(product=>product.id===comboId);
assert.equal(combo.isCombo,true);
assert.equal(combo.originalPrice,cuscuz.price+coffee.price);
response=await request('POST','/api/orders',{customer:'Cliente Combo',phone:'81999999999',fulfillment:'pickup',payment:'Dinheiro na entrega',items:[{productId:comboId,qty:2,extras:[],note:''}]});
assert.equal(response.status,201,JSON.stringify(response.result));
const comboOrder=(await request('GET',`/api/orders/${response.result.id}?token=${response.result.token}`)).result.order;
assert.equal(comboOrder.subtotal,3600);
assert.deepEqual(comboOrder.items[0].components.map(part=>part.name),['Cuscuz recheado de carne de sol','Café coado']);
const comboReceipt=(await request('GET',`/api/admin/orders/${response.result.id}/receipt?format=json`,undefined,cookie)).result;
assert.ok(comboReceipt.lines.some(line=>line.text.includes('INCLUI 2x Café coado')));
await request('PUT','/api/admin/settings',{periodOverride:'dinner'},cookie);
assert.equal((await request('GET','/api/bootstrap')).result.products.some(product=>product.id===comboId),false);
await request('PUT','/api/admin/settings',{periodOverride:'breakfast'},cookie);
await request('PATCH',`/api/admin/products/${coffee.id}`,{active:false},cookie);
assert.equal((await request('GET','/api/bootstrap')).result.products.some(product=>product.id===comboId),false);
assert.equal((await request('POST','/api/orders',{customer:'Cliente Combo',phone:'81999999999',fulfillment:'pickup',payment:'Dinheiro na entrega',items:[{productId:comboId,qty:1,extras:[],note:''}]})).status,409);
await request('PATCH',`/api/admin/products/${coffee.id}`,{active:true},cookie);
const juice=(await request('GET','/api/bootstrap')).result.products.find(product=>product.name==='Suco de polpa');
assert.equal(juice.extras.filter(extra=>extra.requiredGroup==='Sabor do suco').length,3);
const juiceOptions=[
  {id:'choice0',name:'Manga',price:0,requiredGroup:'Sabor do suco'},
  {id:'choice1',name:'Graviola',price:100,requiredGroup:'Sabor do suco'}
];
response=await request('PUT','/api/admin/products',{...juice,extras:juiceOptions},cookie);
assert.equal(response.status,200,JSON.stringify(response.result));
const juiceOrder={customer:'Cliente Suco',phone:'81999999999',fulfillment:'pickup',payment:'Dinheiro na entrega',items:[{productId:juice.id,qty:1,extras:[],note:''}]};
assert.equal((await request('POST','/api/orders',juiceOrder)).status,409);
assert.equal((await request('POST','/api/orders',{...juiceOrder,items:[{...juiceOrder.items[0],extras:['choice0','choice1']}]})).status,409);
response=await request('POST','/api/orders',{...juiceOrder,items:[{...juiceOrder.items[0],extras:['choice1']}]});
assert.equal(response.status,201,JSON.stringify(response.result));
const juiceCreated=(await request('GET',`/api/orders/${response.result.id}?token=${response.result.token}`)).result.order;
assert.equal(juiceCreated.items[0].extras[0].name,'Graviola');
assert.equal(juiceCreated.items[0].lineTotal,700);
await request('PUT','/api/admin/settings',{periodOverride:'closed'},cookie);
const brands=(await request('GET','/api/admin/dashboard',undefined,cookie)).result.products;
const heineken=brands.find(product=>product.name==='Heineken');
assert.ok(heineken?.active);
response=await request('POST','/api/admin/tables/11/items',{productId:heineken.id,qty:1,extras:[],note:'Fora do horário',print:false,responsible:'Cliente Mesa 11'},cookie);
assert.equal(response.status,201,JSON.stringify(response.result));
const archiveCandidateId=response.result.id;
const table11=(await request('GET','/api/admin/tables/11/detail',undefined,cookie)).result;
assert.equal(table11.orders[0].items[0].name,'Heineken');
assert.equal(table11.orders[0].period,'dinner');
assert.equal((await request('POST','/api/orders',{customer:'Cliente QR',fulfillment:'table',tableNumber:11,items:[{productId:heineken.id,qty:1,extras:[]}]})).status,409);
const today=(await request('GET','/api/admin/dashboard',undefined,cookie)).result.localDate;
await query('UPDATE orders SET created_at=$1 WHERE id=$2',[`${previousDay(today)}T15:00:00.000Z`,archiveCandidateId]);
let dashboard=(await request('GET','/api/admin/dashboard',undefined,cookie)).result;
assert.equal(dashboard.todayOrders.some(order=>order.id===archiveCandidateId),false);
assert.equal(dashboard.archiveOrders.some(order=>order.id===archiveCandidateId),true);
await query('UPDATE orders SET created_at=$1 WHERE id=$2',[`${previousDay(previousDay(today))}T15:00:00.000Z`,archiveCandidateId]);
dashboard=(await request('GET','/api/admin/dashboard',undefined,cookie)).result;
assert.equal(dashboard.archiveOrders.some(order=>order.id===archiveCandidateId),false);
assert.ok((await query('SELECT id FROM orders WHERE id=$1',[archiveCandidateId])).length);
const hideId=dashboard.todayOrders.find(order=>order.fulfillment==='table')?.id;
assert.ok(hideId);
assert.equal((await request('DELETE',`/api/admin/orders/${hideId}`)).status,401);
assert.equal((await request('DELETE',`/api/admin/orders/${hideId}`,undefined,cookie)).status,200);
dashboard=(await request('GET','/api/admin/dashboard',undefined,cookie)).result;
assert.equal(dashboard.todayOrders.some(order=>order.id===hideId),false);
assert.ok(dashboard.orders.some(order=>order.id===hideId));
assert.equal((await query('SELECT panel_hidden_at FROM orders WHERE id=$1',[hideId]))[0].panel_hidden_at.length>0,true);
assert.equal((await request('DELETE',`/api/admin/orders/${hideId}`,undefined,cookie)).status,404);
await query("UPDATE orders SET payment='InfinitePay',payment_status='paid' WHERE id=$1",[id]);
await query("INSERT INTO events(order_id,event,detail,created_at) VALUES($1,'payment_paid','Confirmação de teste',$2)",[id,new Date().toISOString()]);
const onlineRevenue=(await request('GET',`/api/admin/revenue?date=${revenueDate}`,undefined,cookie)).result;
assert.equal(onlineRevenue.day.entries.filter(entry=>entry.id===String(id)&&entry.source==='online').length,1);
assert.equal(onlineRevenue.day.entries.some(entry=>entry.id===String(id)&&entry.source==='dinheiro'),false);
const expiredAt=new Date(Date.now()-11*60_000).toISOString();
const expiredToken='expired-payment-test-token';
const expiredRows=await query(`INSERT INTO orders(token,customer,phone,fulfillment,address,reference,payment,notes,period,status,items,subtotal,discount,delivery_fee,total,coupon,created_at,updated_at,payment_status,payment_nsu)
  SELECT $1,customer,phone,fulfillment,address,reference,'InfinitePay',notes,period,'awaiting_payment',items,subtotal,discount,delivery_fee,total,coupon,$2,$2,'pending','EXPIRED-TEST'
  FROM orders WHERE id=$3 RETURNING id`,[expiredToken,expiredAt,id]);
const expiredId=expiredRows[0].id;
response=await request('GET',`/api/orders/${expiredId}?token=${expiredToken}`);
assert.equal(response.result.order.payment_status,'expired');
assert.equal(response.result.order.status,'cancelled');
assert.ok((await query('SELECT panel_hidden_at FROM orders WHERE id=$1',[expiredId]))[0].panel_hidden_at);
assert.equal((await request('POST',`/api/orders/${expiredId}/pay`,{token:expiredToken})).status,409);
dashboard=(await request('GET','/api/admin/dashboard/live?view=orders_online',undefined,cookie)).result;
assert.equal(dashboard.todayOrders.some(order=>order.id===expiredId),false);
assert.equal((await query("SELECT id FROM events WHERE order_id=$1 AND event='payment_expired'",[expiredId])).length,1);
await pg.close();
console.log('Cloud API: horários, combos, pedidos, 25 mesas, QR Codes, cozinha e conta final OK.');
