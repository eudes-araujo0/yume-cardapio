import { localStamp } from './schedule.js';

export function previousDay(day) {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

// Inclui uma margem antes da meia-noite local; a separação exata usa localStamp.
export const orderWindowStart = day => `${previousDay(day)}T00:00:00.000Z`;

export function splitOrdersByLocalDay(orders, today) {
  const yesterday = previousDay(today);
  const todayOrders = [];
  const archiveOrders = [];
  for (const order of orders) {
    const day = localStamp(new Date(order.created_at)).date;
    if (day === today) todayOrders.push(order);
    else if (day === yesterday) archiveOrders.push(order);
  }
  return { todayOrders, archiveOrders };
}
