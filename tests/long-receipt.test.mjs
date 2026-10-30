import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { buildReceipt, buildTableBill, sampleOrder } from '../receipt.js';

const order = sampleOrder();
order.items = Array.from({ length: 85 }, (_, index) => ({
  qty: 1,
  name: `Produto da cozinha ${String(index + 1).padStart(2, '0')}`,
  lineTotal: 1200 + index,
  extras: [{ name: 'Sem cebola' }],
  note: index % 5 === 0 ? 'Separar molho e talheres' : ''
}));
order.subtotal = order.items.reduce((sum, item) => sum + item.lineTotal, 0);
order.discount = 0;
order.delivery_fee = 0;
order.total = order.subtotal;
const receipt = buildReceipt(order);
assert(receipt.lines.findIndex(line => line.text.includes('Produto da cozinha 85')) < receipt.lines.findIndex(line => line.text.startsWith('TOTAL')));
assert(receipt.lines.some(line => line.text.includes('DOCUMENTO NÃO FISCAL')));

const table = { table_number: 7, opened_at: order.created_at, responsible: 'Atendente', status: 'billing' };
const tableOrders = Array.from({ length: 12 }, (_, index) => ({
  id: index + 1, customer: `Cliente ${index + 1}`, status: 'preparing', total: order.total,
  items: order.items.slice(index * 6, index * 6 + 6)
}));
const bill = buildTableBill(table, tableOrders);
assert(bill.lines.findIndex(line => line.text.includes('Produto da cozinha 72')) < bill.lines.findIndex(line => line.text.startsWith('TOTAL A PAGAR')));

if (process.platform === 'win32') {
  const printer = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "if (Get-Printer -Name 'Microsoft Print to PDF' -ErrorAction SilentlyContinue) { 'Microsoft Print to PDF' }"], { encoding: 'utf8' });
  if (printer.status === 0 && printer.stdout.trim()) {
    const folder = mkdtempSync(join(tmpdir(), 'yume-receipt-'));
    try {
      for (const document of [receipt, bill]) {
        const file = join(folder, 'receipt.json');
        writeFileSync(file, JSON.stringify(document));
        const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', resolve('print-job.ps1'), '-Path', file, '-PrinterName', printer.stdout.trim(), '-WidthMm', '80', '-PreviewOnly'], { encoding: 'utf8', timeout: 30000 });
        assert.equal(result.status, 0, result.stderr || result.stdout);
        const preview = JSON.parse(result.stdout.trim());
        const firstContent = document.lines.findIndex(line => line.text === 'COMANDA DE PRODUÇÃO' || line.text === 'CONTA DE CONSUMO · NÃO FISCAL');
        assert.equal(preview.lines, document.lines.length - firstContent);
        assert(preview.pages > 1, 'A comanda longa deve continuar em outra página.');
      }
    } finally {
      assert.equal(dirname(resolve(folder)), resolve(tmpdir()));
      assert.match(basename(folder), /^yume-receipt-/);
      rmSync(folder, { recursive: true, force: true });
    }
  }
}
console.log('Comandas longas: itens, total e paginação preservados.');
