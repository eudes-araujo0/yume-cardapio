import assert from 'node:assert/strict';
import { revenueWindow, buildRevenueReport } from '../revenue.js';

const window = revenueWindow('2026-10-30');
assert.equal(window.weekStart, '2026-10-26');
assert.equal(window.weekEnd, '2026-11-01');
assert.equal(window.monthStart, '2026-10-01');
assert.equal(window.monthEnd, '2026-10-31');

const report = buildRevenueReport([
  { id: 1, source: 'online', amount: 1200, occurredAt: '2026-10-30T02:59:59.000Z' },
  { id: 2, source: 'online', amount: 2000, occurredAt: '2026-10-30T03:00:00.000Z' },
  { id: 3, source: 'presencial', amount: 3500, occurredAt: '2026-10-30T15:00:00.000Z' },
  { id: 4, source: 'dinheiro', amount: 800, occurredAt: '2026-10-25T15:00:00.000Z' },
  { id: 5, source: 'online', amount: 100, occurredAt: '2026-09-30T15:00:00.000Z' }
], '2026-10-30');
assert.equal(report.day.total, 5500);
assert.equal(report.day.count, 2);
assert.equal(report.day.totals.online, 2000);
assert.equal(report.day.totals.presencial, 3500);
assert.equal(report.week.total, 6700);
assert.equal(report.month.total, 7500);
assert.equal(report.day.slots[0].amount, 2000);
assert.equal(report.day.slots[12].amount, 3500);
console.log('Faturamento diário, semanal e mensal respeita a data local de Palmares.');
