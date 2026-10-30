import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../public/admin.js', import.meta.url), 'utf8').split('function renderTables(){')[0];
const context = { document: { querySelector: () => null } };
vm.runInNewContext(`${source}\nglobalThis.board = { state, renderOrders };`, context);

const makeOrder = (id, fulfillment, status) => ({
  id,
  code: `#${String(id).padStart(4, '0')}`,
  customer: `Cliente ${id}`,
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

const { state, renderOrders } = context.board;
state.data = {
  orders: [
    makeOrder(1, 'delivery', 'received'),
    makeOrder(2, 'pickup', 'preparing'),
    makeOrder(3, 'delivery', 'on_the_way'),
    makeOrder(4, 'pickup', 'delivered'),
    makeOrder(5, 'table', 'preparing')
  ],
  tables: [{ number: 1, session: { id: 1 } }]
};

state.view = 'orders_online';
const online = renderOrders();
assert.match(online, /Pedidos Online/);
assert.match(online, /#0001/);
assert.match(online, /#0004/);
assert.doesNotMatch(online, /#0005/);
assert.equal((online.match(/class="order-board-column stage-/g) || []).length, 4);

state.view = 'orders_in_person';
const inPerson = renderOrders();
assert.match(inPerson, /Pedidos Presenciais/);
assert.match(inPerson, /#0005/);
assert.doesNotMatch(inPerson, /#0001/);
assert.match(inPerson, /Gerenciar mesa/);

console.log('Quadros online e presenciais separados em quatro etapas.');
