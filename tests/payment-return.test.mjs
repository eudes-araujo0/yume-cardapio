import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const elements=new Map();
const document={
  querySelector(selector){if(!elements.has(selector))elements.set(selector,{textContent:'',innerHTML:'',className:'',hidden:true,href:''});return elements.get(selector);},
  addEventListener(){}
};
const source=readFileSync(new URL('../public/payment-return.js',import.meta.url),'utf8');
const context={document,location:{search:''},URLSearchParams,Intl,Date,Number,String,encodeURIComponent,setInterval(){},fetch(){throw new Error('O teste não deve fazer chamadas de rede.');}};
runInNewContext(source,context);
const pending={id:42,code:'#0042',payment:'InfinitePay',payment_status:'pending',status:'awaiting_payment',fulfillment:'delivery',items:[{qty:1,name:'Temaki',lineTotal:2800}],total:2800,kitchen:{status:'not_queued'}};
context.pending=pending;
runInNewContext('render(pending)',context);
assert.equal(elements.get('#status-label').textContent,'CONFIRMANDO PAGAMENTO');
assert.match(elements.get('#kitchen').textContent,/quando o pagamento for confirmado/);
assert.doesNotMatch(elements.get('#timeline').innerHTML,/class="step done"/);
assert.equal(elements.get('#resume-payment').hidden,false);
assert.equal(elements.get('#resume-help').hidden,false);

context.approved={...pending,payment_status:'paid',status:'preparing',kitchen:{status:'awaiting_printer'}};
runInNewContext('render(approved)',context);
assert.equal(elements.get('#status-label').textContent,'PAGAMENTO APROVADO');
assert.match(elements.get('#headline').innerHTML,/Agora é com a gente/);
assert.match(elements.get('#timeline').innerHTML,/Em preparo na cozinha/);
assert.match(elements.get('#kitchen').textContent,/aguarda a conexão da impressora/);
assert.equal(elements.get('#resume-payment').hidden,true);
console.log('Retorno InfinitePay: sem aprovação antecipada; preparo e impressão refletidos após confirmação.');
