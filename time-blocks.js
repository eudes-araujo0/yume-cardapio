const validDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(`${value}T12:00:00Z`))&&new Date(`${value}T12:00:00Z`).toISOString().slice(0,10)===value;
const validTime=value=>/^([01]\d|2[0-3]):[0-5]\d$/.test(value);

export function timeBlocks(raw){
  try{
    const rows=JSON.parse(raw||'[]');
    return Array.isArray(rows)?rows.filter(row=>row&&typeof row.id==='string'&&validDate(row.date)&&validTime(row.start)&&validTime(row.end)&&row.start<row.end):[];
  }catch{return [];}
}

export function addTimeBlock(raw,input,id){
  const date=String(input.date||'').trim(),start=String(input.start||'').trim(),end=String(input.end||'').trim();
  const reason=String(input.reason||'').trim()||'Pausa nos pedidos';
  if(!validDate(date)||!validTime(start)||!validTime(end)||start>=end||reason.length>90)throw new Error('Informe uma data e um intervalo válido, com início antes do fim.');
  const blocks=timeBlocks(raw);
  if(blocks.length>=200)throw new Error('Limite de pausas cadastradas atingido. Remova pausas antigas.');
  if(blocks.some(block=>block.date===date&&start<block.end&&end>block.start))throw new Error('Já existe uma pausa nesse horário.');
  return JSON.stringify([...blocks,{id,date,start,end,reason}].sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start)));
}

export function removeTimeBlock(raw,id){
  const blocks=timeBlocks(raw),remaining=blocks.filter(block=>block.id!==id);
  if(remaining.length===blocks.length)throw new Error('Pausa não encontrada.');
  return JSON.stringify(remaining);
}

