import assert from 'node:assert/strict';
import { buildReceipt, buildTableBill, sampleOrder } from '../receipt.js';

const order = sampleOrder();
const bill = buildTableBill(
  { table_number: 1, opened_at: order.created_at, status: 'open' },
  [{ ...order, id: 1, status: 'preparing' }],
  80
);

for (const receipt of [buildReceipt(order, 80), bill]) {
  const pricedItems = receipt.lines.filter(line => line.style === 'item' && line.text.includes('R$'));
  assert.deepEqual(pricedItems.map(line => line.text.trim().slice(-8)), ['R$ 89,90', 'R$ 42,90']);
  assert.ok(receipt.lines.filter(line => ['item', 'summary', 'total'].includes(line.style) && line.text.includes('R$')).every(line => line.text.length === 37));
}
assert.ok(bill.lines.some(line => line.text === 'CONTA DE CONSUMO · NÃO FISCAL'));
console.log('Comanda e conta de mesa: valores completos com margem em 80 mm.');
