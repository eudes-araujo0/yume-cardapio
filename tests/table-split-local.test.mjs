import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const dataDir=mkdtempSync(path.join(tmpdir(),'yume-table-split-'));
const guard=realpathSync(dataDir);
assert.ok(guard.startsWith(realpathSync(tmpdir())+path.sep));
const legacy=new DatabaseSync(path.join(dataDir,'yume.sqlite'));
legacy.exec("CREATE TABLE print_jobs (id INTEGER PRIMARY KEY AUTOINCREMENT,order_id INTEGER NOT NULL,kind TEXT NOT NULL,status TEXT NOT NULL,attempts INTEGER DEFAULT 0,printer TEXT DEFAULT '',error TEXT DEFAULT '',created_at TEXT NOT NULL,printed_at TEXT DEFAULT '',receipt_width TEXT DEFAULT '',sample_at TEXT DEFAULT ''); INSERT INTO print_jobs(order_id,kind,status,created_at) VALUES(42,'pedido','printed','2026-01-01T00:00:00Z');");
legacy.close();
const port=await new Promise(resolve=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const n=s.address().port;s.close(()=>resolve(n));});});
const child=spawn(process.execPath,['server.js'],{cwd:fileURLToPath(new URL('../',import.meta.url)),env:{...process.env,PORT:String(port),YUME_DATA_DIR:dataDir,YUME_ADMIN_PASSWORD:'test-only-password'},stdio:['ignore','pipe','pipe'],windowsHide:true});
let serverError='';child.stderr.on('data',chunk=>serverError+=chunk);
let serverOutput='';child.stdout.on('data',chunk=>serverOutput+=chunk);
const base=`http://127.0.0.1:${port}`;
let cookie='';
async function call(method,url,body){
  const response=await fetch(base+url,{method,headers:{cookie,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  const result=await response.json();
  return {status:response.status,result,headers:response.headers};
}
try{
  let ready=false,lastConnectError='';
  for(let i=0;i<80;i++){
    if(child.exitCode!==null)throw new Error(`Servidor local encerrou antes do teste: ${serverError}`);
    try{const response=await call('GET','/api/bootstrap');if(response.status===200){ready=true;break;}lastConnectError=`HTTP ${response.status}: ${JSON.stringify(response.result)}`;}catch(error){lastConnectError=error.message;}
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.ok(ready,`Servidor local não iniciou: ${serverError} ${serverOutput} ${lastConnectError}`);
  let response=await call('POST','/api/admin/login',{password:'test-only-password'});
  assert.equal(response.status,200);
  cookie=response.headers.get('set-cookie').split(';')[0];
  const dashboard=(await call('GET','/api/admin/dashboard')).result;
  assert.ok(dashboard.jobs.some(job=>job.order_id===42&&job.status==='printed'),'A migração deve preservar o histórico da fila antiga.');
  const product=dashboard.products.find(item=>item.active&&!item.quoteOnly&&item.period==='breakfast'&&!item.isCombo);
  assert.ok(product);
  await call('PUT','/api/admin/settings',{printMode:'browser'});
  const first=await call('POST','/api/admin/tables/1/items',{productId:product.id,qty:1,extras:[],note:'',responsible:'Responsável',customer:'Ana',print:false});
  const second=await call('POST','/api/admin/tables/1/items',{productId:product.id,qty:1,extras:[],note:'',customer:'Bruno',print:false});
  assert.equal(first.status,201,JSON.stringify(first.result));
  assert.equal(second.status,201,JSON.stringify(second.result));
  let detail=(await call('GET','/api/admin/tables/1/detail')).result;
  assert.deepEqual(detail.people.map(p=>p.name),['Ana','Bruno']);
  const sessionId=detail.session.id;
  response=await call('POST',`/api/admin/tables/sessions/${sessionId}/close`,{});
  assert.equal(response.status,200,`${JSON.stringify(response.result)} ${serverError}`);
  response=await call('POST',`/api/admin/tables/sessions/${sessionId}/people/print`,{name:'Ana'});
  assert.equal(response.status,201,JSON.stringify(response.result));
  const claimed=await call('POST','/api/admin/prints/claim',{width:'80'});
  assert.equal(claimed.result.job.kind,'conta_mesa');
  await call('POST',`/api/admin/prints/${claimed.result.job.id}/complete`,{success:true});
  const personClaim=await call('POST','/api/admin/prints/claim',{width:'80'});
  assert.equal(personClaim.result.job.kind,'conta_individual');
  assert.equal(personClaim.result.receipt.total,product.price);
  assert.ok(personClaim.result.receipt.lines.some(line=>line.text.includes('ANA')));
  response=await call('POST',`/api/admin/tables/sessions/${sessionId}/people/pay`,{name:'Ana',method:'Pix'});
  assert.equal(response.status,200,JSON.stringify(response.result));
  assert.equal(response.result.tablePaid,false);
  detail=(await call('GET','/api/admin/tables/1/detail')).result;
  assert.equal(detail.due,product.price);
  assert.equal(detail.paid,product.price);
  assert.equal((await call('POST',`/api/admin/tables/sessions/${sessionId}/people/pay`,{name:'Ana',method:'Pix'})).status,409);
  assert.equal((await call('POST',`/api/admin/tables/sessions/${sessionId}/pay`,{method:'Dinheiro'})).status,200);
  const history=(await call('GET',`/api/admin/tables/sessions/${sessionId}/people`)).result;
  assert.equal(history.due,0);
  assert.equal(history.paid,product.price*2);
  assert.equal(history.session.payment_method,'Dividido');
  console.log('Mesa local: conta geral, conta individual, pagamento parcial e quitação OK.');
}finally{
  child.kill();
  await new Promise(resolve=>{if(child.exitCode!==null||child.signalCode!==null)return resolve();child.once('exit',resolve);setTimeout(resolve,3000);});
  rmSync(guard,{recursive:true,force:true});
}
