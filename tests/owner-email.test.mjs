import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {setTestClient} from '../cloud/db.js';
import {queueOnlinePaymentEmail,queueInfinitePayReceiptEmail,queueTablePaymentEmail,sendOwnerEmail,validInfinitePayReceiptUrl} from '../cloud/owner-email.js';

process.env.NODE_ENV='test';
process.env.RESEND_API_KEY='re_test_only';
const database=new PGlite();
setTestClient({query:async(statement,values=[])=>{
  const result=await database.query(statement,values);
  return result.rows;
}});
await database.exec(`CREATE TABLE owner_notifications (
  event_key TEXT PRIMARY KEY,kind TEXT NOT NULL,payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',attempts INTEGER NOT NULL DEFAULT 0,
  claimed_at TEXT NOT NULL DEFAULT '',next_attempt_at TEXT NOT NULL DEFAULT '',
  sent_at TEXT NOT NULL DEFAULT '',provider_id TEXT NOT NULL DEFAULT '',error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL)`);

const order={id:42,payment_status:'pending',payment:'InfinitePay',customer:'Cliente Teste',phone:'81999999999',
  fulfillment:'delivery',address:'Rua das Flores, 10',reference:'Portão azul',created_at:'2026-10-28T12:00:00.000Z',
  items:JSON.stringify([{name:'Cuscuz recheado',qty:2,lineTotal:3000,extras:[],note:''}]),
  subtotal:3000,discount:0,delivery_fee:700,total:3700,transaction_nsu:'transacao-teste',notes:''};
await queueOnlinePaymentEmail(order);
assert.equal((await database.query('SELECT count(*)::integer AS count FROM owner_notifications')).rows[0].count,0);

const sent=[];
const originalFetch=globalThis.fetch;
globalThis.fetch=async(_url,options)=>{
  sent.push({body:JSON.parse(options.body),key:options.headers['Idempotency-Key']});
  return {ok:true,json:async()=>({id:`email-${sent.length}`})};
};
try{
  order.payment_status='paid';
  await queueOnlinePaymentEmail(order);
  await queueOnlinePaymentEmail(order);
  assert.equal(await sendOwnerEmail('online-paid-42'),true);
  assert.equal(await sendOwnerEmail('online-paid-42'),false);
  assert.equal(sent.length,1);
  assert.equal(sent[0].body.to[0],'controledevendasyume@gmail.com');
  assert.match(sent[0].body.text,/Cuscuz recheado/);
  assert.match(sent[0].body.text,/R\$\s*37,00/);
  assert.match(sent[0].body.html,/Venda #0042 confirmada/);
  assert.match(sent[0].body.html,/PEDIDO ONLINE · PAGAMENTO CONFIRMADO/);
  assert.match(sent[0].body.html,/Cuscuz recheado/);
  assert.equal(validInfinitePayReceiptUrl('https://evil.example/comprovante'),'');
  await queueInfinitePayReceiptEmail(order,'https://evil.example/comprovante');
  assert.equal((await database.query('SELECT count(*)::integer AS count FROM owner_notifications')).rows[0].count,1);
  await queueInfinitePayReceiptEmail(order,'https://infinitepay.io/comprovante/42');
  assert.equal(await sendOwnerEmail('online-receipt-42'),true);
  assert.equal(sent.length,2);
  assert.match(sent[1].body.text,/https:\/\/infinitepay\.io\/comprovante\/42/);
  assert.match(sent[1].body.html,/href="https:\/\/infinitepay\.io\/comprovante\/42"/);
  const tableOrder={...order,id:32,customer:'Isabella <Teste>',fulfillment:'table',table_number:4,total:3700};
  await queueTablePaymentEmail({id:7,status:'paid',table_number:4,responsible:'Isabella & Leo',payment_method:'Dinheiro',paid_at:'2026-10-30T02:12:00.000Z'},[tableOrder,{...tableOrder,id:33,status:'cancelled'}]);
  assert.equal(await sendOwnerEmail('table-paid-7'),true);
  assert.match(sent[2].body.subject,/mesa 04 recebida/);
  assert.match(sent[2].body.html,/Pedido #0032/);
  assert.match(sent[2].body.html,/Isabella &lt;Teste&gt;/);
  assert.match(sent[2].body.html,/Isabella &amp; Leo/);
  assert.doesNotMatch(sent[2].body.html,/Pedido #0033/);
  assert.match(sent[2].body.html,/TOTAL RECEBIDO DA MESA/);
  assert.equal((await database.query("SELECT count(*)::integer AS count FROM owner_notifications WHERE status='sent'")).rows[0].count,3);
}finally{
  globalThis.fetch=originalFetch;
  delete process.env.RESEND_API_KEY;
  await database.close();
}
console.log('Resend: pagamento confirmado, comprovante validado e envio sem duplicatas OK.');
