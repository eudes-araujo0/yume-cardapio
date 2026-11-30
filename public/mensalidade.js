const pay=document.querySelector('#pay'),check=document.querySelector('#check');
const situation=document.querySelector('#situation'),error=document.querySelector('#error');
let month='',busy=false;
async function request(path,body){
  const res=await fetch('/api/admin/monthly'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});
  if(res.status===401)location.replace('/admin'+location.search);
  const data=await res.json();
  if(!res.ok)throw new Error(data.error||'Tente novamente.');
  return data;
}
async function refresh(){
  if(busy)return;
  busy=true;
  check.disabled=true;
  try{
    error.textContent='';
    const params=new URLSearchParams(location.search),returned=params.get('mensalidade');
    if(/^\d{4}-\d{2}$/.test(returned)&&params.get('transaction_nsu')&&params.get('slug')){
      try{
        const result=await request('/'+returned+'/verify',{transaction_nsu:params.get('transaction_nsu'),slug:params.get('slug')});
        if(result.paid)history.replaceState({},'',location.pathname);
      }catch(e){error.textContent=e.message;}
    }
    const data=await request('');
    const invoice=data.invoices.find(row=>row.status==='pending'&&row.due_on<data.localDate);
    if(!invoice){location.replace('/admin');return;}
    month=invoice.month;
    const amount=(invoice.amount/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
    situation.textContent='Painel bloqueado. A mensalidade de '+amount+' venceu em '+invoice.due_on.split('-').reverse().join('/')+'. O acesso será liberado quando todas as mensalidades vencidas estiverem confirmadas.';
    pay.hidden=false;
    pay.disabled=!data.configured;
    if(!data.configured)error.textContent='Pagamento online indisponível. Entre em contato com o responsável pelo serviço.';
  }catch(e){error.textContent=e.message;}finally{busy=false;check.disabled=false;}
}
pay.onclick=async()=>{
  pay.disabled=true;
  try{const data=await request('/'+month+'/checkout',{});location.assign(data.url);}
  catch(e){error.textContent=e.message;pay.disabled=false;}
};
check.onclick=refresh;
refresh();
setInterval(()=>{if(!document.hidden)refresh();},60000);
