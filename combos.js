export const comboItemsOf=product=>{
  try{const value=JSON.parse(product.combo_items||'[]');return Array.isArray(value)?value:[];}catch{return [];}
};

export function comboDetails(combo,products,period=null){
  const entries=comboItemsOf(combo);
  if(!Array.isArray(entries)||entries.length<2||entries.length>8)return null;
  const seen=new Set(),components=[];
  let originalPrice=0;
  for(const entry of entries){
    const id=Number(entry.productId),qty=Number(entry.qty),product=products.get(id);
    if(!Number.isInteger(id)||!Number.isInteger(qty)||qty<1||qty>10||seen.has(id)||!product||!product.active||product.quote_only||!Number.isSafeInteger(Number(product.price))||Number(product.price)<1||comboItemsOf(product).length||period&&product.period!==period&&product.period!=='both')return null;
    seen.add(id);
    originalPrice+=Number(product.price)*qty;
    components.push({productId:id,name:product.name,qty,image:product.image});
  }
  return {originalPrice,components};
}

export function validateComboInput(input,products){
  const name=String(input.name||'').trim().slice(0,100);
  const description=String(input.description||'').trim().slice(0,350);
  const period=String(input.period||'');
  const price=Number(input.price);
  const entries=Array.isArray(input.items)?input.items.map(item=>({productId:Number(item.productId),qty:Number(item.qty)})):[];
  if(name.length<3||description.length<8||!['breakfast','dinner'].includes(period)||!Number.isSafeInteger(price)||price<1)throw new Error('Preencha nome, descrição, turno e preço do combo.');
  const lookup=new Map(products.map(product=>[product.id,product]));
  const details=comboDetails({combo_items:JSON.stringify(entries)},lookup,period);
  if(!details)throw new Error('Escolha de 2 a 8 produtos ativos do mesmo turno, com quantidades de 1 a 10.');
  if(price>=details.originalPrice)throw new Error('O preço promocional deve ser menor que a soma dos itens.');
  const coverId=Number(input.coverProductId);
  if(!entries.some(entry=>entry.productId===coverId))throw new Error('Escolha a foto de um item do combo.');
  const cover=lookup.get(coverId);
  return {name,description,period,price,items:entries,image:cover.image,images:cover.images||JSON.stringify([cover.image]),originalPrice:details.originalPrice};
}
