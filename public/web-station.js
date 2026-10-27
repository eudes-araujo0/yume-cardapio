const el=id=>document.getElementById(id);
const state={cloud:false,connected:false,busy:false,current:null,timer:null,toastTimer:null};
const savedKey='yume-web-station-current';
async function api(path,options={}){const response=await fetch(path,{headers:{'Content-Type':'application/json'},cache:'no-store',...options});let data;try{data=await response.json()}catch{data={error:'Resposta inesperada do servidor.'}}if(!response.ok)throw new Error(data.error||'Não foi possível comunicar com o painel.');return data;}
function notify(message){const box=el('station-toast');box.textContent=message;box.classList.add('show');clearTimeout(state.toastTimer);state.toastTimer=setTimeout(()=>box.classList.remove('show'),4000);}
function safeWidth(value){return Number(value)===58?58:80;}
function saveCurrent(){if(state.current)sessionStorage.setItem(savedKey,JSON.stringify(state.current));else sessionStorage.removeItem(savedKey);}
function jobTitle(job,receipt){if(job.kind==='teste')return 'Comanda de teste';if(['conta_mesa','reimpressao_conta'].includes(job.kind)){const number=job.table_number||receipt?.lines?.find(line=>/^MESA \d+/.test(line.text))?.text.match(/\d+/)?.[0]||'—';return `Conta da mesa ${number}`;}return `Pedido #${String(job.order_id).padStart(4,'0')}${job.kind==='reimpressao'?' · nova via':''}`;}
function renderCurrent(){
  const current=state.current;
  el('station-current').classList.toggle('hidden',!current);
  if(!current)return;
  el('station-job-title').textContent=jobTitle(current.job,current.receipt);
  el('station-job-hint').textContent='Escolha a impressora térmica no diálogo. Depois confira o papel antes de confirmar.';
  const receipt=current.receipt,box=el('station-receipt');box.className=`thermal-sheet thermal-${safeWidth(receipt.width)}`;box.replaceChildren();
  const logo=document.createElement('img');logo.className='thermal-logo';logo.src='/assets/logo-horizontal.png';logo.alt='Yume';box.append(logo);
  const start=receipt.lines.findIndex(line=>line.text==='COMANDA DE PRODUÇÃO'||line.text==='CONTA DE CONSUMO · NÃO FISCAL');
  for(const line of receipt.lines.slice(Math.max(start,0))){const row=document.createElement('div');row.className=`thermal-line ${/^(brand|subtitle|rule|order|tag|section|item|detail|note|summary|total|footer)$/.test(line.style)?line.style:'body'}`;row.textContent=line.text||'\u00a0';box.append(row);}
}
function renderConnection(){el('station-connection').textContent=state.connected?'● Conectada · acompanhando fila':'● Desconectada';el('station-connection').classList.toggle('connected',state.connected);el('station-connect').classList.toggle('hidden',state.connected);el('station-disconnect').classList.toggle('hidden',!state.connected);el('station-width').disabled=state.connected||!!state.current;}
function showApp(){el('station-login').classList.add('hidden');el('station-app').classList.remove('hidden');}
function showLogin(){state.connected=false;renderConnection();el('station-app').classList.add('hidden');el('station-login').classList.remove('hidden');}
async function refresh(){
  const data=await api('/api/admin/dashboard');state.cloud=!!data.cloudMode;
  el('station-local-note').classList.toggle('hidden',state.cloud);
  const jobs=data.jobs||[];
  el('station-waiting').textContent=jobs.filter(job=>['pending','awaiting_printer'].includes(job.status)).length;
  el('station-errors').textContent=jobs.filter(job=>job.status==='error').length;
  el('station-printed').textContent=jobs.filter(job=>job.status==='printed').length;
  if(state.current){const latest=jobs.find(job=>job.id===state.current.job.id);if(latest&&latest.status!=='printing'){state.current=null;saveCurrent();renderCurrent();state.connected=false;renderConnection();notify('A comanda mudou de estado. Revise a fila antes de continuar.');}}
  el('station-queue-message').textContent=state.current?'Uma comanda aguarda sua confirmação.':state.connected?`${el('station-waiting').textContent} comanda(s) aguardando. A estação verifica a fila automaticamente.`:'Conecte esta estação para receber a próxima comanda.';
}
async function preparePrint(){
  const receipt=el('station-receipt');await document.fonts.ready;
  const logo=receipt.querySelector('img');if(logo&&!logo.complete)await Promise.race([new Promise(resolve=>{logo.onload=resolve;logo.onerror=resolve;}),new Promise(resolve=>setTimeout(resolve,1200))]);
  const width=safeWidth(state.current.receipt.width);const height=Math.max(65,Math.ceil(receipt.getBoundingClientRect().height*25.4/96)+4);
  let rule=el('station-page-size');if(!rule){rule=document.createElement('style');rule.id='station-page-size';document.head.append(rule);}rule.textContent=`@page { size: ${width}mm ${height}mm; margin: 0; }`;
  window.print();
}
async function claimNext(){
  if(!state.connected||state.busy||state.current||document.hidden)return;
  state.busy=true;
  try{
    const result=await api('/api/admin/prints/claim',{method:'POST',body:JSON.stringify({printerName:'Estação web',width:el('station-width').value})});
    if(result.job){state.current=result;saveCurrent();renderCurrent();renderConnection();await refresh();await preparePrint();}
    else await refresh();
  }catch(error){state.connected=false;renderConnection();notify(error.message);}
  finally{state.busy=false;}
}
async function connect(){
  if(state.current){notify('Confira a comanda atual antes de conectar novamente.');return;}
  try{el('station-connect').disabled=true;
    if(!state.cloud)await api('/api/admin/settings',{method:'PUT',body:JSON.stringify({printMode:'browser',receiptWidth:el('station-width').value})});
    state.connected=true;renderConnection();await claimNext();
  }catch(error){state.connected=false;renderConnection();notify(error.message);}finally{el('station-connect').disabled=false;}
}
async function complete(success){
  if(!state.current||state.busy)return;
  state.busy=true;
  try{await api(`/api/admin/prints/${state.current.job.id}/complete`,{method:'POST',body:JSON.stringify(success?{success:true}:{printerUnavailable:true,error:'O papel não saiu; devolvido à fila pela estação web.'})});
    state.current=null;saveCurrent();renderCurrent();if(!success)state.connected=false;renderConnection();await refresh();notify(success?'Comanda confirmada. A próxima será aberta.':'Comanda devolvida à fila. Confira a impressora antes de reconectar.');
  }catch(error){notify(error.message);}finally{state.busy=false;if(success&&state.connected)setTimeout(claimNext,500);}
}
async function createTest(){try{const width=el('station-width').value;const sample=await api(`/api/admin/receipt/sample?width=${width}`);await api('/api/admin/prints/test',{method:'POST',body:JSON.stringify({width,sampleAt:sample.sampleAt})});await refresh();notify('Teste entrou na fila. Ele será impresso após os trabalhos anteriores.');if(state.connected&&!state.current)claimNext();}catch(error){notify(error.message);}}
el('station-login-form').onsubmit=async event=>{event.preventDefault();try{await api('/api/admin/login',{method:'POST',body:JSON.stringify({password:el('station-password').value})});el('station-password').value='';showApp();await refresh();}catch(error){notify(error.message);}};
el('station-connect').onclick=connect;
el('station-disconnect').onclick=()=>{state.connected=false;renderConnection();refresh().catch(error=>notify(error.message));};
el('station-refresh').onclick=()=>refresh().catch(error=>notify(error.message));
el('station-test').onclick=createTest;
el('station-print').onclick=()=>preparePrint().catch(error=>notify(error.message));
el('station-success').onclick=()=>complete(true);
el('station-failed').onclick=()=>complete(false);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state.connected&&!state.current)claimNext();});
window.addEventListener('beforeunload',event=>{if(state.current){event.preventDefault();event.returnValue='';}});
(async()=>{try{await api('/api/admin/session');showApp();try{state.current=JSON.parse(sessionStorage.getItem(savedKey)||'null');}catch{state.current=null;}renderCurrent();renderConnection();await refresh();}catch{showLogin();}})();
state.timer=setInterval(()=>{if(document.hidden||el('station-app').classList.contains('hidden'))return;refresh().then(()=>claimNext()).catch(error=>{if(error.message.includes('administrativo'))showLogin();});},5000);
