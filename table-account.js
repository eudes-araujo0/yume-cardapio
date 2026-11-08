export const personKey = name => String(name || 'Administrador').trim().toLocaleLowerCase('pt-BR');

export function tableAccounts(orders, assumePaid = false) {
  const groups = new Map();
  for (const order of orders) {
    if (order.status === 'cancelled') continue;
    const name = String(order.customer || 'Administrador').trim() || 'Administrador';
    const key = personKey(name);
    const group = groups.get(key) || { key, name, total: 0, paid: 0, due: 0, orderIds: [], dueOrderIds: [] };
    group.total += Number(order.total || 0);
    group.orderIds.push(Number(order.id));
    if (order.table_payment_id || assumePaid) group.paid += Number(order.total || 0);
    else { group.due += Number(order.total || 0); group.dueOrderIds.push(Number(order.id)); }
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export function tableAccountSummary(orders, assumePaid = false) {
  const people = tableAccounts(orders, assumePaid);
  return { people, total: people.reduce((sum, person) => sum + person.total, 0), paid: people.reduce((sum, person) => sum + person.paid, 0), due: people.reduce((sum, person) => sum + person.due, 0) };
}
