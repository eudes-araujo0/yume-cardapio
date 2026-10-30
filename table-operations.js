import { comboItemsOf, comboDetails } from './combos.js';

const clean = value => String(value ?? '').trim();

export function tableProductPeriod(product, currentPeriod) {
  return product?.period === 'both' ? (currentPeriod === 'breakfast' ? 'breakfast' : 'dinner') : product?.period;
}

export function prepareTableItem(product, entry, lookup, period) {
  const qty = Number(entry.qty);
  if (!product || !product.active || product.quote_only || !['breakfast', 'dinner'].includes(period) || ![period, 'both'].includes(product.period) || !Number.isInteger(qty) || qty < 1 || qty > 30) {
    throw new Error('Produto indisponível para este turno ou quantidade inválida.');
  }
  const parts = comboItemsOf(product);
  const combo = parts.length ? comboDetails(product, lookup, period) : null;
  if (parts.length && (!combo || combo.originalPrice <= product.price)) throw new Error('Este combo mudou. Atualize o cardápio.');
  const allowed = JSON.parse(product.extras || '[]');
  const ids = Array.isArray(entry.extras) ? entry.extras : [];
  if (ids.length > allowed.length || new Set(ids).size !== ids.length || ids.some(id => !allowed.some(extra => extra.id === id))) throw new Error('As opções do produto mudaram. Escolha novamente.');
  const selected = ids.map(id => allowed.find(extra => extra.id === id));
  for (const group of new Set(allowed.map(extra => extra.requiredGroup).filter(Boolean))) {
    if (selected.filter(extra => extra.requiredGroup === group).length !== 1) throw new Error(`Escolha uma opção de ${group} para ${product.name}.`);
  }
  const unitPrice = Number(product.price) + selected.reduce((sum,extra) => sum + Number(extra.price), 0);
  return {productId:product.id,name:product.name,qty,unitPrice,lineTotal:unitPrice*qty,extras:selected,components:combo?.components || [],note:clean(entry.note).slice(0,120),image:product.image};
}

export function removeTableItem(order, index, qty) {
  const items = typeof order.items === 'string' ? JSON.parse(order.items) : order.items;
  const target = items[index];
  if (!Number.isInteger(index) || !target || !Number.isInteger(qty) || qty < 1 || qty > target.qty) throw new Error('Item ou quantidade inválida.');
  const removed = {...target,qty,lineTotal:target.unitPrice*qty};
  const next = items.map(item => ({...item}));
  if (qty === target.qty) next.splice(index,1);
  else {next[index].qty -= qty;next[index].lineTotal = next[index].unitPrice*next[index].qty;}
  const subtotal = next.reduce((sum,item) => sum + Number(item.lineTotal),0);
  return {items:next,removed,subtotal,total:subtotal-Number(order.discount||0)+Number(order.delivery_fee||0),status:next.length?order.status:'cancelled'};
}

export function tableRemovalHistory(events) {
  const byOrder = new Map();
  for (const event of events) {
    try {
      const item = typeof event.detail === 'string' ? JSON.parse(event.detail) : event.detail;
      if (!item || !Number.isInteger(Number(item.qty)) || Number(item.qty) < 1 || !item.name) continue;
      if (!byOrder.has(Number(event.order_id))) byOrder.set(Number(event.order_id), []);
      byOrder.get(Number(event.order_id)).push({name:String(item.name),qty:Number(item.qty),lineTotal:Number(item.lineTotal)||0,removedAt:event.created_at});
    } catch { /* Ignore malformed legacy audit entries. */ }
  }
  return byOrder;
}
