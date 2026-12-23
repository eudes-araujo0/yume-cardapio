import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';

process.env.NODE_ENV='test';
process.env.INFINITEPAY_API_KEY='test-key';
process.env.INFINITEPAY_HANDLE='test-handle';
process.env.PUBLIC_BASE_URL='https://www.yumeculinariaoriental.com.br';
process.env.YUME_ADMIN_PASSWORD='test-password';
process.env.YUME_SESSION_SECRET='test-session-secret';

const calls=[];
globalThis.fetch=async(url,options)=>{
  calls.push({url:String(url),payload:JSON.parse(options.body)});
  if(String(url).endsWith('/links'))return Response.json({url:'https://pay.infinitepay.io/test'});
  if(String(url).endsWith('/payment_check'))return Response.json({paid:true,amount:1000});
  throw new Error(`Unexpected request: ${url}`);
};

const {setTestClient,query}=await import('../cloud/db.js');
const {default:handle}=await import('../cloud/api.js');
const {createInfinitePayLink,ONLINE_PAYMENT_EXPIRY_MS}=await import('../payments.js');
const pg=new PGlite();
setTestClient({query:async(sql,params=[])=> (await pg.query(sql,params)).rows});

async function request(method,path,payload,headers={}){
  let status=200,result;
  const responseHeaders={};
  const res={setHeader(key,value){responseHeaders[key.toLowerCase()]=value;},status(code){status=code;return this;},json(value){result=value;return this;},send(value){result=value;return this;},writeHead(code){status=code;return this;},end(){return this;}};
  await handle({method,url:path,headers,body:payload},res);
  return {status,result,headers:responseHeaders};
}

assert.equal((await request('GET','/api/bootstrap')).status,200);
const createdAt=new Date(Date.now()-ONLINE_PAYMENT_EXPIRY_MS-1000).toISOString();
const rows=await query(`INSERT INTO orders(token,customer,phone,fulfillment,address,reference,payment,notes,period,status,items,subtotal,discount,delivery_fee,total,coupon,created_at,updated_at,payment_status,payment_nsu)
  VALUES($1,'Cliente Teste','81999999999','pickup','','','InfinitePay','','dinner','awaiting_payment','[]',1000,0,0,1000,'',$2,$2,'pending',$3) RETURNING id`,['payment-expiry-token',createdAt,'TEST-EXPIRED-NSU']);
const id=rows[0].id;
const detail=await request('GET',`/api/orders/${id}?token=payment-expiry-token`);
assert.equal(detail.status,200);
assert.equal(detail.result.order.payment_status,'expired');
assert.equal(detail.result.order.status,'cancelled');
assert.ok((await query('SELECT panel_hidden_at FROM orders WHERE id=$1',[id]))[0].panel_hidden_at);
assert.equal((await request('POST',`/api/orders/${id}/pay`,{token:'payment-expiry-token'})).status,409);
assert.equal((await query("SELECT id FROM events WHERE order_id=$1 AND event='payment_expired'",[id])).length,1);

const confirmation={order_nsu:'TEST-EXPIRED-NSU',transaction_nsu:'TEST-TRANSACTION',invoice_slug:'TEST-SLUG'};
assert.equal((await request('POST','/api/payments/infinitepay/webhook',confirmation)).status,200);
const paid=(await query('SELECT payment_status,status,panel_hidden_at FROM orders WHERE id=$1',[id]))[0];
assert.equal(paid.payment_status,'paid');
assert.equal(paid.status,'preparing');
assert.equal(paid.panel_hidden_at,'');
assert.equal((await query("SELECT id FROM print_jobs WHERE order_id=$1 AND kind='pedido'",[id])).length,1);
assert.equal((await request('POST','/api/payments/infinitepay/webhook',confirmation)).status,200);
assert.equal((await query("SELECT id FROM print_jobs WHERE order_id=$1 AND kind='pedido'",[id])).length,1);

const hiddenRows=await query(`INSERT INTO orders(token,customer,phone,fulfillment,address,reference,payment,notes,period,status,items,subtotal,discount,delivery_fee,total,coupon,created_at,updated_at,payment_status,payment_nsu)
  VALUES($1,'Cliente Oculto','81999999999','pickup','','','InfinitePay','','dinner','awaiting_payment','[]',1000,0,0,1000,'',$2,$2,'pending',$3) RETURNING id`,['payment-hidden-token',new Date().toISOString(),'TEST-HIDDEN-NSU']);
const hiddenId=hiddenRows[0].id;
const login=await request('POST','/api/admin/login',{password:'test-password'});
assert.equal(login.status,200);
const cookie=login.headers['set-cookie'].split(';')[0];
assert.equal((await request('DELETE',`/api/admin/orders/${hiddenId}`,undefined,{cookie})).status,200);
assert.ok((await query('SELECT panel_hidden_at FROM orders WHERE id=$1',[hiddenId]))[0].panel_hidden_at);
assert.equal((await request('POST','/api/payments/infinitepay/webhook',{order_nsu:'TEST-HIDDEN-NSU',transaction_nsu:'TEST-HIDDEN-TRANSACTION',invoice_slug:'TEST-HIDDEN-SLUG'})).status,200);
const restored=(await query('SELECT payment_status,status,panel_hidden_at FROM orders WHERE id=$1',[hiddenId]))[0];
assert.equal(restored.payment_status,'paid');
assert.equal(restored.status,'preparing');
assert.equal(restored.panel_hidden_at,'');
assert.equal((await query("SELECT id FROM print_jobs WHERE order_id=$1 AND kind='pedido'",[hiddenId])).length,1);
assert.equal(calls.filter(call=>call.url.endsWith('/payment_check')).length,3);

const linkCreatedAt=new Date(Date.now()-2*60_000).toISOString();
await createInfinitePayLink({created_at:linkCreatedAt,payment_nsu:'LINK-TEST',total:1000,code:'#9999',customer:'Teste',phone:'81999999999',id:9999,token:'link-token'});
const validUntil=Date.parse(calls.find(call=>call.url.endsWith('/links')).payload.options.valid_until);
assert.equal(validUntil,Date.parse(linkCreatedAt)+ONLINE_PAYMENT_EXPIRY_MS);
assert.equal(calls.find(call=>call.url.endsWith('/links')).payload.handle,'test-handle');
await assert.rejects(createInfinitePayLink({created_at:createdAt,code:'#9999'}),/prazo de 10 minutos/);

await pg.close();
console.log('Pagamento online: expiração, restauração após exclusão do painel e impressão única OK.');
