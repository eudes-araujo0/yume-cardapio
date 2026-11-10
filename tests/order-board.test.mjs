import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../public/admin.js', import.meta.url), 'utf8').split('function categoryOrder(){')[0];
const elements = Object.fromEntries(['#online-badge','#tables-badge','#archive-badge','#admin-clock','#download-app'].map(selector=>[selector,{
  textContent: '', title: '', classList: { classes: new Set(), toggle(name,force){ if(force)this.classes.add(name);else this.classes.delete(name); }, contains(name){ return this.classes.has(name); } }
}]));
const context = { document: { querySelector: selector => elements[selector]||null, addEventListener: () => {} } };
vm.runInNewContext(`${source}\nglobalThis.board = { state, renderOrders, renderArchive, renderTables, updateDashboardUi, whatsAppPhone, whatsAppMessage, whatsAppUrl };`, context);

const makeOrder = (id, fulfillment, status) => ({
  id,
  code: `#${String(id).padStart(4, '0')}`,
  customer: `Cliente ${id}`,
  phone: '81991588035',
  created_at: '2026-10-30T12:00:00.000Z',
  fulfillment,
  table_number: fulfillment === 'table' ? 1 : null,
  table_session_id: fulfillment === 'table' ? 1 : null,
  status,
  items: [{ qty: 2, name: 'Café coado', lineTotal: 400 }],
  total: 400,
  payment: fulfillment === 'table' ? 'Na mesa' : 'InfinitePay',
  kitchen: { status: 'pending' }
});

const { state, renderOrders, renderArchive, renderTables, updateDashboardUi, whatsAppPhone, whatsAppMessage, whatsAppUrl } = context.board;
state.data = {
  todayOrders: [
    makeOrder(1, 'delivery', 'received'),
    makeOrder(2, 'pickup', 'preparing'),
    makeOrder(3, 'delivery', 'on_the_way'),
    makeOrder(4, 'pickup', 'delivered'),
    makeOrder(5, 'table', 'preparing'),
    makeOrder(7, 'delivery', 'preparing')
  ],
  archiveOrders: [{...makeOrder(6, 'table', 'delivered'), created_at:'2026-10-29T12:00:00.000Z'}],
  tables: [
    { number: 1, session: { id: 1, status: 'open', responsible: 'Ana' }, orderCount: 2, total: 400 },
    { number: 2, session: { id: 2, status: 'billing', responsible: 'Beto' }, orderCount: 1, total: 900 },
    { number: 3, session: null, orderCount: 0, total: 0 }
  ],
  jobs: [],
  tableHistory: [],
  cloudMode: true,
  localTime: '12:00',
  appDownloadAvailable: false,
  settings: {}
};

state.view = 'orders_online';
const online = renderOrders();
assert.match(online, /Pedidos Online/);
assert.match(online, /#0001/);
assert.match(online, /#0004/);
assert.doesNotMatch(online, /#0005/);
assert.doesNotMatch(online, /#0006/);
assert.match(online, /data-delete-order="1"/);
assert.match(online, /data-whatsapp-order="3"/);
assert.doesNotMatch(online, /data-whatsapp-order="2"/);
assert.match(online, /data-whatsapp-advance="7" data-status="on_the_way"/);
assert.match(online, /Marcar saída e avisar no WhatsApp/);
assert.match(online, /data-whatsapp-advance="2" data-status="ready"/);
assert.equal((online.match(/class="order-board-column stage-/g) || []).length, 4);
assert.equal(whatsAppPhone('(81) 9 9158-8035'),'5581991588035');
assert.equal(whatsAppPhone('123'),'');
const deliveryMessage=whatsAppMessage({...state.data.todayOrders[2],customer:'Eudes',payment_status:'paid',address:'Rua José Ferreira Gomes, 354',neighborhood:'Cohab 1',reference:'Portão azul'});
assert.match(deliveryMessage, /Olá, Eudes! Aqui é a equipe da \*Yume\*/);
assert.match(deliveryMessage, /pedido #0003 saiu para entrega/);
assert.match(deliveryMessage, /➡️ 2x Café coado/);
assert.match(deliveryMessage, /Pago pelo site \(InfinitePay\)/);
assert.match(deliveryMessage, /Rua José Ferreira Gomes, 354, Cohab 1, Palmares - PE/);
assert.match(deliveryMessage, /Referência:\* Portão azul/);
assert.equal(new URL(whatsAppUrl('5581991588035',deliveryMessage,true)).host,'web.whatsapp.com');
assert.equal(new URL(whatsAppUrl('5581991588035',deliveryMessage,true)).searchParams.get('text'),deliveryMessage);
assert.equal(new URL(whatsAppUrl('5581991588035',deliveryMessage,false)).host,'wa.me');
state.data.settings.whatsappDeliveryTemplate='Olá, {cliente}! � *Entregar em:* {endereco}';
assert.doesNotMatch(whatsAppMessage(state.data.todayOrders[2]),/�/);
delete state.data.settings.whatsappDeliveryTemplate;
const pickupMessage=whatsAppMessage({...state.data.todayOrders[1],status:'ready',payment:'Dinheiro na entrega',cash_change_for:5000});
assert.match(pickupMessage, /pedido #0002 está pronto para retirada/);
assert.match(pickupMessage, /Dinheiro na retirada · troco para R\$\s+50,00/);
assert.match(pickupMessage, /Rodovia BR 101 Sul/);

state.view = 'orders_in_person';
const inPerson = renderOrders();
assert.match(inPerson, /Pedidos Presenciais/);
assert.match(inPerson, /#0005/);
assert.doesNotMatch(inPerson, /#0001/);
assert.match(inPerson, /Gerenciar mesa/);
assert.match(inPerson, /data-delete-order="5"/);

state.view = 'orders_archive';
const archive = renderArchive();
assert.match(archive, /#0006/);
assert.doesNotMatch(archive, /#0001/);

state.view = 'tables';
const tables = renderTables();
assert.match(tables, /Mesas presenciais/);
assert.match(tables, /Mesas ocupadas <span>2<\/span>/);
assert.match(tables, /Mesa bloqueada para novos clientes/);
assert.match(tables, /data-table-pay="2"/);
assert.match(tables, /data-table-close="1"/);
assert.ok(tables.indexOf('occupied-table-2') < tables.indexOf('occupied-table-1'));
assert.ok(tables.indexOf('occupied-tables') < tables.indexOf('tables-grid'));
updateDashboardUi(false,false);
assert.equal(elements['#tables-badge'].textContent,2);
assert.equal(elements['#tables-badge'].classList.contains('awaiting-payment'),true);
assert.match(elements['#tables-badge'].title,/1 mesa\(s\) aguardando pagamento/);
state.data.occupiedTableCount=0;
state.data.billingTableCount=0;
updateDashboardUi(false,false);
assert.equal(elements['#tables-badge'].textContent,0);
assert.equal(elements['#tables-badge'].classList.contains('awaiting-payment'),false);

console.log('Pedidos online e mesas presenciais exibem ações e estados corretos.');
