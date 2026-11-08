document.querySelector('#login-form').addEventListener('submit',async event=>{
  event.preventDefault();
  const button=event.currentTarget.querySelector('button');
  const error=document.querySelector('#login-error');
  button.disabled=true;
  error.textContent='';
  try{
    const response=await fetch('/api/admin/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:document.querySelector('#login-password').value})});
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||'Não foi possível entrar.');
    location.replace('/admin'+location.search);
  }catch(cause){error.textContent=cause.message;button.disabled=false;}
});
