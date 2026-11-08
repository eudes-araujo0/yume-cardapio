const widths = { 58: 30, 80: 42 };
const money = cents => `${Number(cents || 0) < 0 ? '-' : ''}R$ ${(Math.abs(Number(cents || 0)) / 100).toFixed(2).replace('.', ',')}`;
const normalized = value => String(value ?? '').replace(/\s+/g, ' ').trim();

function wrap(value, columns, indent = '') {
  const words = normalized(value).split(' ').filter(Boolean);
  const lines = [];
  let line = indent;
  for (const word of words) {
    if (line.trim() && `${line} ${word}`.length > columns) {
      lines.push(line);
      line = indent + word;
    } else line += (line.trim() ? ' ' : '') + word;
  }
  if (line.trim()) lines.push(line);
  return lines.length ? lines : [indent];
}

export function buildReceipt(order, paperWidth = 80, copy = 'Primeira via') {
  const width = widths[Number(paperWidth)] ? Number(paperWidth) : 80;
  const columns = widths[width];
  const lines = [];
  const add = (text = '', style = 'body') => {
    for (const chunk of text.length > columns ? wrap(text, columns) : [text]) lines.push({ text: chunk, style });
  };
  const rule = () => add('-'.repeat(columns), 'rule');
  const field = (label, value) => wrap(`${label}: ${normalized(value) || '—'}`, columns).forEach(x => add(x));
  const amount = (label, value, style = 'body') => {
    const price = money(value);
    const lineColumns = width === 80 ? columns - 5 : columns;
    const gap = ['item','paid_item'].includes(style) ? 4 : 1;
    const available = lineColumns - price.length - gap;
    if (['item','paid_item'].includes(style) && normalized(label).length > available) {
      wrap(label, lineColumns).forEach(x => add(x, style));
      add(price.padStart(lineColumns), style);
      return;
    }
    const chunks = wrap(label, available);
    chunks.slice(0, -1).forEach(x => add(x, style));
    add(chunks.at(-1).padEnd(lineColumns - price.length) + price, style);
  };

  add('YUME', 'brand');
  add('CULINÁRIA ORIENTAL & REGIONAL', 'subtitle');
  add('COMANDA DE PRODUÇÃO', 'subtitle');
  rule();
  add(`PEDIDO ${order.code}`, 'order');
  add(order.fulfillment === 'table' ? 'PEDIDO PRESENCIAL' : 'PEDIDO ONLINE', 'tag');
  add(normalized(copy).toUpperCase(), 'tag');
  add(new Date(order.created_at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }), 'body');
  add(`${order.period === 'breakfast' ? 'CAFÉ DA MANHÃ' : 'SUSHI & JANTAR'} · ${order.fulfillment === 'table' ? `MESA ${String(order.table_number).padStart(2, '0')}` : order.fulfillment === 'delivery' ? 'ENTREGA' : 'RETIRADA'}`, 'tag');
  rule();
  field('Cliente', order.customer);
  if (order.phone) field('Telefone', order.phone);
  if (order.fulfillment === 'delivery') {
    if (order.neighborhood) field('Bairro', order.neighborhood);
    field('Endereço', order.address);
    if (order.reference) field('Referência', order.reference);
  }
  field('Pagamento', order.payment);
  if(order.payment==='Dinheiro na entrega'){
    if(Number(order.cash_change_for)>0){
      field('Troco para',money(order.cash_change_for));
      field('Levar troco',money(order.cash_change_due));
    }else field('Troco','Não precisa');
  }
  rule();
  add('ITENS DO PEDIDO', 'section');
  for (const item of order.items) {
    const label = `${item.qty}x ${normalized(item.name)}`;
    amount(label, item.lineTotal, 'item');
    for (const part of item.components || []) wrap(`  INCLUI ${item.qty*part.qty}x ${part.name}`, columns, '  ').forEach(x => add(x, 'detail'));
    for (const extra of item.extras || []) wrap(`+ ${extra.name}`, columns, '  ').forEach(x => add(x, 'detail'));
    if (item.note) wrap(`OBS: ${item.note}`, columns, '  ').forEach(x => add(x, 'note'));
    add();
  }
  rule();
  amount('Subtotal', order.subtotal, 'summary');
  if (Number(order.discount)) amount('Desconto', -order.discount, 'summary');
  if (Number(order.delivery_fee)) amount('Entrega', order.delivery_fee, 'summary');
  amount('TOTAL', order.total, 'total');
  if (order.notes) {
    rule();
    add('OBSERVAÇÃO GERAL', 'section');
    wrap(order.notes, columns).forEach(x => add(x, 'note'));
  }
  rule();
  add('CONFERIR ITENS ANTES DA ENTREGA', 'footer');
  add('DOCUMENTO NÃO FISCAL', 'footer');
  add('Uso interno · Yume', 'footer');
  add();
  add();
  return { width, columns, lines };
}

export const receiptText = receipt => receipt.lines.map(line => line.text).join('\r\n') + '\r\n';

export function buildTableBill(table, orders, paperWidth = 80, copy = 'Conta da mesa', account = null) {
  const width = widths[Number(paperWidth)] ? Number(paperWidth) : 80;
  const columns = widths[width];
  const lines = [];
  const add = (text = '', style = 'body') => {
    for (const chunk of text.length > columns ? wrap(text, columns) : [text]) lines.push({ text: chunk, style });
  };
  const rule = () => add('-'.repeat(columns), 'rule');
  const amount = (label, value, style = 'body') => {
    const price = money(value);
    const lineColumns = width === 80 ? columns - 5 : columns;
    const gap = style === 'item' ? 4 : 1;
    const available = lineColumns - price.length - gap;
    if (style === 'item' && normalized(label).length > available) {
      wrap(label, lineColumns).forEach(part => add(part, style));
      add(price.padStart(lineColumns), style);
      return;
    }
    const parts = wrap(label, available);
    parts.slice(0, -1).forEach(part => add(part, style));
    add(parts.at(-1).padEnd(lineColumns - price.length) + price, style);
  };
  const valid = orders.filter(order => order.status !== 'cancelled');
  const total = valid.reduce((sum, order) => sum + Number(order.total || 0), 0);
  add('YUME', 'brand');
  add('CULINÁRIA ORIENTAL & REGIONAL', 'subtitle');
  add('CONTA DE CONSUMO · NÃO FISCAL', 'subtitle');
  rule();
  add(`MESA ${String(table.table_number).padStart(2, '0')}`, 'order');
  add('PEDIDOS PRESENCIAIS', 'tag');
  add(normalized(copy).toUpperCase(), 'tag');
  add(new Date(table.opened_at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }), 'body');
  if (table.responsible) add(`Responsável: ${normalized(table.responsible)}`);
  rule();
  const sorted = account ? [...valid.filter(order => !order.table_payment_id), ...valid.filter(order => order.table_payment_id)] : valid;
  let paidSection = false;
  for (const order of sorted) {
    const alreadyPaid = !!account && !!order.table_payment_id;
    if (alreadyPaid && !paidSection) { add('ITENS JA PAGOS', 'tag'); paidSection = true; }
    add(`PEDIDO #${String(order.id).padStart(4, '0')} · ${normalized(order.customer)}${alreadyPaid ? ' · PAGO' : ''}`, 'section');
    for (const item of order.items) {
      amount(`${item.qty}x ${normalized(item.name)}`, item.lineTotal, alreadyPaid ? 'paid_item' : 'item');
      for (const part of item.components || []) wrap(`  INCLUI ${item.qty*part.qty}x ${part.name}`, columns, '  ').forEach(line => add(line, 'detail'));
      for (const extra of item.extras || []) wrap(`+ ${extra.name}`, columns, '  ').forEach(part => add(part, 'detail'));
    }
    add();
  }
  rule();
  const paid = table.status === 'paid' && account && !account.paid ? total : account?.paid || 0;
  const due = table.status === 'paid' && account && !account.paid ? 0 : account?.due ?? (table.status === 'paid' ? 0 : total);
  if (account && paid > 0) {
    amount('TOTAL CONSUMIDO', total, 'body');
    amount('JÁ RECEBIDO', paid, 'body');
    amount('SALDO A PAGAR', due, 'total');
  } else amount(table.status === 'paid' ? 'TOTAL PAGO' : 'TOTAL A PAGAR', total, 'total');
  if (table.status === 'paid') add(`PAGO · ${normalized(table.payment_method)}`, 'tag');
  else add('ACERTO NO CAIXA / COM A EQUIPE', 'tag');
  rule();
  add('CONFIRA OS ITENS CONSUMIDOS', 'footer');
  add('DOCUMENTO NÃO FISCAL', 'footer');
  add('Obrigado pela visita · Yume', 'footer');
  add(); add();
  return { width, columns, lines, total, paid: paid || (table.status === 'paid' ? total : 0), due };
}

export function buildPersonBill(table, orders, paperWidth, customer, paidMethod = '') {
  const personTable = { ...table, status: paidMethod ? 'paid' : 'billing', payment_method: paidMethod };
  return buildTableBill(personTable, orders, paperWidth, `Conta individual · ${customer}`);
}

export function sampleOrder(createdAt = new Date().toISOString()) {
  return {
    code: '#EXEMPLO', created_at: createdAt, period: 'dinner',
    customer: 'Ana Silva', phone: '(11) 99999-9999', fulfillment: 'delivery',
    address: 'Rua das Flores, 120 · Centro', reference: 'Portaria, bloco A',
    payment: 'Dinheiro na entrega', cash_change_for: 15000, cash_change_due: 2020, notes: 'Enviar talheres para duas pessoas.',
    subtotal: 13280, discount: 1000, delivery_fee: 700, total: 12980,
    items: [
      { qty: 1, name: 'Combinado Yume 20 peças', lineTotal: 8990, extras: [{ name: 'Shoyu extra' }], note: 'Sem wasabi.' },
      { qty: 1, name: 'Hot Roll Crocante 8 peças', lineTotal: 4290, extras: [], note: '' }
    ]
  };
}
