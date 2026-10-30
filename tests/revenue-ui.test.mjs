import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { buildRevenueReport } from '../revenue.js';

const source = readFileSync(new URL('../public/admin.js', import.meta.url), 'utf8');
const snippet = source.slice(source.indexOf('function renderRevenue(){'), source.indexOf('function renderReports(){'));
const report = buildRevenueReport([{ id: 7, code: 'Mesa 04', customer: 'Cliente', source: 'presencial', method: 'Pix', amount: 4350, occurredAt: '2026-10-30T15:00:00.000Z' }], '2026-10-30');
const context = {
  state: { data: { localDate: '2026-10-30' }, revenueData: report, revenueDate: '2026-10-30', revenuePeriod: 'day' },
  money: amount => `R$ ${(amount / 100).toFixed(2)}`,
  esc: value => String(value ?? ''),
  date: value => value,
  heading: (...parts) => parts.join(' '),
  empty: value => value
};
vm.runInNewContext(`${snippet}\nglobalThis.renderRevenue = renderRevenue;`, context);
const daily = context.renderRevenue();
assert.match(daily, /Faturamento/);
assert.match(daily, /R\$ 43\.50/);
assert.match(daily, /Mesa 04/);
assert.match(daily, /data-revenue-period="week"/);
context.state.revenuePeriod = 'month';
assert.match(context.renderRevenue(), /Mensal/);
console.log('Tela de faturamento: filtros, totais e recebimentos renderizados.');
