import assert from 'node:assert/strict';
import { orderWindowStart, previousDay, splitOrdersByLocalDay } from '../order-history.js';

assert.equal(previousDay('2026-11-01'), '2026-10-31');
assert.equal(orderWindowStart('2026-10-30'), '2026-10-29T00:00:00.000Z');
const orders = [
  { id: 1, created_at: '2026-10-30T02:59:59.000Z' },
  { id: 2, created_at: '2026-10-30T03:00:00.000Z' },
  { id: 3, created_at: '2026-10-29T03:00:00.000Z' },
  { id: 4, created_at: '2026-10-29T02:59:59.000Z' }
];
const groups = splitOrdersByLocalDay(orders, '2026-10-30');
assert.deepEqual(groups.todayOrders.map(order => order.id), [2]);
assert.deepEqual(groups.archiveOrders.map(order => order.id), [1, 3]);
assert.ok(!groups.archiveOrders.some(order => order.id === 4));
console.log('Pedidos de hoje e de ontem separados na virada do dia em Palmares.');
