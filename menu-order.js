export const suggestedCategoryOrder = [
  'Temakis','Temaki','Temakis hot','Hot rolls','Uramakis','Hossomakis',
  'Joy & niguiri','Sashimis','Pokes','Ceviche','Entradas','Combos promocionais',
  'Jantar regional','Petiscos','Sopas','Sopa','Pratos quentes',
  'Cuscuz & regionais','Tapiocas','Sanduíches','Omeletes',
  'Cafés & bebidas','Bebidas','Refrigerante','Água'
];

export function validCategoryOrder(raw,categories){
  let order;
  try{order=JSON.parse(raw);}catch{return false;}
  return Array.isArray(order)&&order.length===categories.length&&
    order.every(name=>typeof name==='string'&&name.length<=60)&&
    new Set(order).size===order.length&&
    categories.every(name=>order.includes(name));
}
