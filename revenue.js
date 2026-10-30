import { localStamp } from './schedule.js';

const atNoon = day => new Date(`${day}T12:00:00.000Z`);
const isoDay = date => date.toISOString().slice(0, 10);
export function addDays(day, count) {
  const date = atNoon(day);
  date.setUTCDate(date.getUTCDate() + count);
  return isoDay(date);
}

export function revenueWindow(anchor) {
  const date = atNoon(anchor);
  const monday = addDays(anchor, -((date.getUTCDay() + 6) % 7));
  const monthStart = `${anchor.slice(0, 7)}-01`;
  const monthEnd = isoDay(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0, 12)));
  const weekEnd = addDays(monday, 6);
  return {
    day: anchor,
    weekStart: monday,
    weekEnd,
    monthStart,
    monthEnd,
    fromUtc: `${monday < monthStart ? monday : monthStart}T00:00:00.000Z`,
    toUtc: `${addDays(weekEnd > monthEnd ? weekEnd : monthEnd, 2)}T00:00:00.000Z`
  };
}

function period(entries, start, end, type) {
  const selected = entries.filter(entry => entry.day >= start && entry.day <= end);
  const totals = { online: 0, presencial: 0, dinheiro: 0 };
  for (const entry of selected) totals[entry.source] += entry.amount;
  const days = [];
  for (let day = start; day <= end; day = addDays(day, 1)) {
    const amount = selected.filter(entry => entry.day === day).reduce((sum, entry) => sum + entry.amount, 0);
    days.push({ day, amount });
  }
  const slots = type === 'day'
    ? Array.from({ length: 24 }, (_, hour) => ({ label: `${String(hour).padStart(2, '0')}h`, amount: selected.filter(entry => entry.hour === hour).reduce((sum, entry) => sum + entry.amount, 0) }))
    : days.map(({ day, amount }) => ({ label: day.slice(8, 10), day, amount }));
  return { start, end, total: selected.reduce((sum, entry) => sum + entry.amount, 0), count: selected.length, totals, slots, entries: selected.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)) };
}

export function buildRevenueReport(rows, anchor) {
  const window = revenueWindow(anchor);
  const entries = rows.flatMap(row => {
    const occurredAt = row.occurredAt || row.occurred_at;
    const amount = Number(row.amount ?? row.total);
    if (!occurredAt || !Number.isSafeInteger(amount) || amount <= 0) return [];
    const stamp = localStamp(new Date(occurredAt));
    return [{ id: String(row.id), code: row.code || `#${String(row.id).padStart(4, '0')}`, customer: row.customer || '', source: row.source, method: row.method || '', amount, occurredAt, day: stamp.date, hour: Number(stamp.time.slice(0, 2)) }];
  });
  return {
    anchor,
    day: period(entries, anchor, anchor, 'day'),
    week: period(entries, window.weekStart, window.weekEnd, 'week'),
    month: period(entries, window.monthStart, window.monthEnd, 'month')
  };
}
