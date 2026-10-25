// Photos made for the demonstration menu. Real restaurant photos remain on regional dishes.
export function productPhoto(name){
  const n=String(name||'').toLowerCase();
  const image=asset=>`/assets/menu-${asset}.jpg`;
  if(n.startsWith('cuscuz recheado de calabresa'))return image('cuscuz-calabresa');
  if(n.startsWith('cuscuz recheado de frango'))return image('cuscuz-frango');
  if(n.startsWith('omelete'))return image('omelete');
  if(n.startsWith('sunomono'))return image('sunomono');
  if(n.startsWith('ceviche'))return image('ceviche');
  if(n.startsWith('poke'))return image('poke');
  if(n.startsWith('joy ')||n.startsWith('eby joy'))return image('joy');
  if(n.startsWith('niguiri'))return image('niguiri');
  if(n.startsWith('sashimi'))return image('sashimi');
  if(n.startsWith('temaki hot'))return image('temaki-hot');
  if(n.startsWith('temaki'))return image('temaki');
  if(n.startsWith('hot dog'))return image('sushi-hot-dog');
  if(n.startsWith('uramaki'))return image('uramaki');
  if(n.startsWith('hossomaki')||n.startsWith('futomaki'))return image('hossomaki');
  if(n.startsWith('yakisoba'))return image('yakisoba');
  if(n.startsWith('bifum'))return image('bifum');
  if(n.startsWith('frango xadrez'))return image('frango-xadrez');
  if(n.startsWith('carne acebolada'))return image('carne-acebolada');
  if(n.startsWith('guioza'))return image('guioza');
  if(n.startsWith('rolinho primavera')||n.startsWith('rolinho de queijo'))return image('spring-roll');
  if(n.startsWith('rolinho de doce de leite')||n.startsWith('rolinho romeu'))return image('doce-roll');
  if(n.startsWith('batata frita'))return image('fries');
  if(n==='café com leite')return image('cafe-com-leite');
  if(n==='capuccino')return image('cappuccino');
  if(n.startsWith('suco'))return image('suco');
  if(n==='refrigerante'||n.startsWith('coca-cola')||n==='guaraná'||n==='h2o')return image('refrigerante');
  if(n==='cerveja'||n==='heineken'||n==='budweiser'||n==='stella artois')return image('cerveja');
  if(n.startsWith('água'))return image('agua');
  if(n.startsWith('vinho'))return image('wine');
  if(n.startsWith('aperol'))return image('spritz');
  if(n.startsWith('caipirinha')||n.startsWith('caipirosca'))return image('cocktail');
  return '';
}
