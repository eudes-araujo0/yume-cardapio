// Fotos recebidas da Yume, associadas somente aos pratos que aparecem nelas.
const housePhotos={
  'Cuscuz recheado de carne de sol':['yume-cuscuz-1.jpg','yume-cuscuz-2.jpg'],
  'Macaxeira com carne de sol':['yume-macaxeira-1.jpg','yume-macaxeira-2.jpg'],
  'Tapioca rendada':['yume-tapioca-rendada.jpg'],
  'Filé à parmegiana':['yume-parmegiana-1.jpg','yume-parmegiana-2.jpg'],
  'Hossomaki salmão':['yume-hossomaki-salmao.jpg'],
  'Sashimi de salmão · 8 un.':['yume-sashimi-salmao.jpg'],
  'Joy de salmão · 4 un.':['yume-joy-salmao-1.jpg','yume-joy-salmao-2.jpg'],
  'Joy geleia de pimenta · 4 un.':['yume-joy-geleia-1.jpg','yume-joy-geleia-2.jpg'],
  'Niguiri de salmão · 6 un.':['yume-niguiri-salmao.jpg'],
  'Temaki salmão':['yume-temaki-salmao.jpg'],
  'Uramaki kani · 10 un.':['yume-uramaki-kani.jpg'],
  'Sunomono misto':['yume-sunomono-misto.jpg'],
  'Hot roll carioca salmão · 10 un.':['yume-hot-roll.jpg'],
  'Canapé croc especial · 10 un.':['yume-hot-especial.jpg']
};
export function productPhotos(name){return (housePhotos[name]||[]).map(file=>`/assets/${file}`);}
// Imagens ilustrativas por tipo para os itens sem foto própria.
export function productPhoto(name){
  const house=productPhotos(name);
  if(house.length)return house[0];
  const n=String(name||'').toLowerCase();
  const image=asset=>`/assets/menu-${asset}.jpg`;
  if(n.startsWith('cuscuz recheado de calabresa'))return image('cuscuz-calabresa');
  if(n.startsWith('cuscuz recheado de frango'))return image('cuscuz-frango');
  if(n.startsWith('tapioca'))return '/assets/tapioca-rendada.jpeg';
  if(n.startsWith('sopa')||n.startsWith('caldo')||n.startsWith('caldinho'))return image('sunomono');
  if(n.startsWith('sanduíche')||n==='misto'||n==='americano'||n.startsWith('pão com'))return image('spring-roll');
  if(n.startsWith('macaxeira recheada'))return '/assets/yume-macaxeira-1.jpg';
  if(n.startsWith('calabresa com fritas')||n.startsWith('filé com fritas'))return image('fries');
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
