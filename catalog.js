// Preços japoneses: CARDÁPIO YUME.pdf recebido do restaurante.
// Quatro preços regionais sem valor na referência são provisórios e editáveis no painel.
import { productPhoto } from './product-photos.js';
const A='/assets/';
const make=(name,description,price,category,period,image,badge='',popular=false,images=null,extras=[])=>
  ({name,description,price:Math.round(price*100),category,period,image:productPhoto(name)||A+image,badge,popular:popular?1:0,active:1,images:productPhoto(name)?[productPhoto(name)]:images?images.map(x=>A+x):[A+image],extras});

const breakfast=[
  make('Cuscuz recheado de calabresa','Cuscuz amarelinho no vapor, generosamente recheado com calabresa. Sabor regional para começar o dia.',15,'Cuscuz & regionais','breakfast','cuscuz-recheado-1.jpeg','Foto ilustrativa',true,['cuscuz-recheado-1.jpeg','cuscuz-recheado-2.jpeg']),
  make('Cuscuz recheado de frango','Cuscuz macio com recheio de frango temperado, servido quentinho.',16,'Cuscuz & regionais','breakfast','cuscuz-recheado-1.jpeg','Foto ilustrativa',false,['cuscuz-recheado-1.jpeg','cuscuz-recheado-2.jpeg']),
  make('Cuscuz recheado de carne de sol','Cuscuz regional com carne de sol desfiada e suculenta. A combinação clássica da manhã.',20,'Cuscuz & regionais','breakfast','cuscuz-recheado-1.jpeg','Foto da casa',true,['cuscuz-recheado-1.jpeg','cuscuz-recheado-2.jpeg']),
  make('Macaxeira com carne de sol','Macaxeira macia acompanhada de carne de sol acebolada, queijo coalho dourado e vinagrete da casa.',38,'Pratos regionais','breakfast','macaxeira-carne-sol.jpeg','Valor provisório',true,['macaxeira-carne-sol.jpeg','macaxeira-carne-sol.jpeg']),
  make('Tapioca rendada','Tapioca de bordas crocantes com queijo dourado por fora e recheio cremoso.',18,'Tapiocas','breakfast','tapioca-rendada.jpeg','Valor provisório',true,['tapioca-rendada.jpeg','tapioca-rendada.jpeg']),
  make('Omelete de queijo e presunto','Omelete fofinha feita na hora, com queijo derretido e presunto.',14,'Omeletes','breakfast','cuscuz-recheado-2.jpeg'),
  make('Omelete de frango e queijo','Omelete dourada com frango temperado e queijo cremoso.',18,'Omeletes','breakfast','cuscuz-recheado-2.jpeg'),
  make('Omelete de camarão','Omelete feita na hora com camarões e temperos suaves.',20,'Omeletes','breakfast','cuscuz-recheado-2.jpeg'),
  make('Café coado','Café passado na hora para acompanhar o café da manhã.',2,'Cafés & bebidas','breakfast','cafe.png'),
  make('Café com leite','Café coado com leite quente.',3,'Cafés & bebidas','breakfast','cafe.png'),
  make('Capuccino','Café, leite cremoso e uma camada leve de espuma.',6,'Cafés & bebidas','breakfast','cafe.png'),
  make('Suco de polpa','Suco gelado de polpa. Consulte os sabores disponíveis.',6,'Cafés & bebidas','breakfast','cha.png'),
  make('Suco de fruta','Fruta batida na hora. Consulte os sabores disponíveis.',7,'Cafés & bebidas','breakfast','cha.png'),
  make('Refrigerante','Refrigerante gelado para acompanhar sua refeição.',7,'Cafés & bebidas','breakfast','cha.png')
];

const dinner=[
  make('Cerveja','Cerveja gelada. Consulte a marca disponível.',12,'Bebidas','dinner','cha.png'),
  make('Filé à parmegiana','Filé empanado coberto com molho de tomate e queijo derretido, acompanhado de espaguete e batatas fritas.',54,'Jantar regional','dinner','file-parmegiana-1.jpeg','Valor provisório',true,['file-parmegiana-1.jpeg','file-parmegiana-2.jpeg']),
  make('Talharim com camarão','Talharim envolvido em molho cremoso com camarões, finalizado com queijo e ervas.',49,'Jantar regional','dinner','talharim-camarao.jpeg','Valor provisório',true,['talharim-camarao.jpeg','talharim-camarao.jpeg']),
  make('Sunomono de salmão','Salada japonesa refrescante de pepino e salmão.',25,'Entradas','dinner','sushi.png'),
  make('Sunomono de pepino','Pepino fininho ao molho agridoce da casa.',12,'Entradas','dinner','sushi.png'),
  make('Sunomono misto','Pepino, salmão, kani e camarão em molho agridoce.',27,'Entradas','dinner','sushi.png'),
  make('Sunomono de kani','Pepino e kani em salada oriental leve.',15,'Entradas','dinner','sushi.png'),
  make('Rolinho primavera','Rolinho crocante com recheio oriental.',10,'Entradas','dinner','tempura.png'),
  make('Rolinho de queijo','Casquinha dourada e crocante com queijo derretido.',8,'Entradas','dinner','tempura.png'),
  make('Rolinho de doce de leite','Rolinho crocante com doce de leite cremoso.',8,'Entradas','dinner','sobremesa.png'),
  make('Rolinho Romeu e Julieta','Queijo e goiabada em rolinho crocante.',9,'Entradas','dinner','sobremesa.png'),
  make('Guioza · 6 unidades','Pastéis orientais de massa fina. Escolha o recheio bovino ou suíno.',21,'Entradas','dinner','tempura.png','',false,null,[{id:'bovino',name:'Recheio bovino',price:0},{id:'suino',name:'Recheio suíno',price:0}]),
  make('Batata frita','Porção de batatas douradas e crocantes.',16,'Entradas','dinner','tempura.png'),
  make('Ceviche de salmão','Salmão em marinada cítrica fresca, com temperos da casa.',32,'Ceviche','dinner','sushi.png'),
  make('Ceviche misto','Salmão, camarão e atum em marinada cítrica.',35,'Ceviche','dinner','sushi.png'),
  make('Poke de salmão · P','Bowl pequeno de arroz oriental com salmão e acompanhamentos frescos.',30,'Pokes','dinner','sushi.png'),
  make('Poke de camarão · P','Bowl pequeno de arroz oriental com camarão e acompanhamentos frescos.',30,'Pokes','dinner','sushi.png'),
  make('Poke de kani · P','Bowl pequeno de arroz oriental com kani e acompanhamentos frescos.',30,'Pokes','dinner','sushi.png'),
  make('Poke de salmão · G','Bowl grande de arroz oriental com salmão, manga, pepino, tomate e crocantes.',35,'Pokes','dinner','sushi.png'),
  make('Poke de camarão · G','Bowl grande de arroz oriental com camarão, manga, pepino, tomate e crocantes.',35,'Pokes','dinner','sushi.png'),
  make('Poke de kani · G','Bowl grande de arroz oriental com kani, manga, pepino, tomate e crocantes.',35,'Pokes','dinner','sushi.png'),
  make('Joy de salmão · 4 un.','Arroz envolto em salmão, com finalização cremosa.',22,'Joy & niguiri','dinner','sushi.png'),
  make('Eby Joy · 4 un.','Joy com camarão e toque cremoso.',24,'Joy & niguiri','dinner','sushi.png'),
  make('Joy geleia de pimenta · 4 un.','Joy de salmão finalizado com geleia de pimenta.',22,'Joy & niguiri','dinner','sushi.png'),
  make('Joy brie maçaricado · 4 un.','Joy com geleia de pimenta e queijo brie maçaricado.',25,'Joy & niguiri','dinner','sushi.png'),
  make('Niguiri de salmão · 6 un.','Arroz moldado à mão e lâminas de salmão.',22,'Joy & niguiri','dinner','sushi.png'),
  make('Niguiri de kani · 6 un.','Arroz oriental delicado com kani.',19,'Joy & niguiri','dinner','sushi.png'),
  make('Niguiri skin · 6 un.','Arroz moldado com pele de salmão grelhada.',16,'Joy & niguiri','dinner','sushi.png'),
  make('Sashimi de salmão · 8 un.','Lâminas de salmão fresco servidas ao estilo japonês.',30,'Sashimis','dinner','sushi.png'),
  make('Dragon Logia · 6 un.','Salmão envolvendo camarão empanado e cream cheese maçaricado.',25,'Sashimis','dinner','hero-sushi.png'),
  ...[['Salmão',24],['Kani',19],['Camarão',26],['Skin',17],['Misto',30]].map(([n,v])=>make(`Temaki ${n.toLowerCase()}`,`Cone de alga e arroz japonês com ${n.toLowerCase()} e preparo na hora.`,v,'Temakis','dinner','sushi.png')),
  ...[['Salmão',26],['Camarão',28],['Kani',20],['Skin',18],['Misto',29],['Borboleta',30]].map(([n,v])=>make(`Temaki hot ${n.toLowerCase()}`,`Temaki empanado, servido quente e crocante, versão ${n.toLowerCase()}.`,v,'Temakis hot','dinner','hot-roll.png')),
  make('Temaki supremo','Salmão maçaricado envolvendo arroz, cream cheese e camarão ou salmão empanado.',60,'Temakis hot','dinner','hero-sushi.png','Especial da casa',true),
  ...[['Salmão',24],['Camarão',26],['Kani',19],['Romeu e Julieta',20]].map(([n,v])=>make(`Hot roll carioca ${n.toLowerCase()} · 10 un.`,`Dez peças de hot roll crocante com recheio de ${n.toLowerCase()}.`,v,'Hot rolls','dinner','hot-roll.png')),
  ...[['Salmão',29],['Camarão',28],['Misto',30]].map(([n,v])=>make(`Hot dog ${n.toLowerCase()}`,`Roll quente e crocante com ${n.toLowerCase()}, preparado na hora.`,v,'Hot rolls','dinner','hot-roll.png')),
  make('Canapé croc de salmão · 10 un.','Dez canapés crocantes com salmão.',24,'Hot rolls','dinner','hot-roll.png'),
  make('Canapé croc especial · 10 un.','Massa de rolinho envolvendo arroz oriental, em dez peças crocantes.',26,'Hot rolls','dinner','hot-roll.png'),
  ...[['Salmão',24],['Camarão',23],['Especial arco-íris',26],['Kani',19],['Skin',18],['Baterá salmão',21],['Califórnia',25]].map(([n,v])=>make(`Uramaki ${n.toLowerCase()} · 10 un.`,`Dez peças de uramaki com ${n.toLowerCase()} e arroz temperado.`,v,'Uramakis','dinner','sushi.png')),
  ...[['Salmão',22],['Camarão',20],['Kani',19]].map(([n,v])=>make(`Hossomaki ${n.toLowerCase()}`,`Sushi enrolado em alga nori, arroz e ${n.toLowerCase()}.`,v,'Hossomakis','dinner','sushi.png')),
  make('Futomaki','Roll de salmão, kani, camarão, pepino e alface.',24,'Hossomakis','dinner','sushi.png'),
  make('Yakisoba de carne','Macarrão oriental salteado com carne, legumes e molho especial.',28,'Pratos quentes','dinner','regional.png'),
  make('Yakisoba de frango','Macarrão oriental salteado com frango, legumes e molho especial.',25,'Pratos quentes','dinner','regional.png'),
  make('Yakisoba especial','Macarrão oriental com frango, carne, camarão e legumes.',36,'Pratos quentes','dinner','regional.png'),
  make('Bifum de carne','Macarrão fino de arroz salteado com carne e legumes.',28,'Pratos quentes','dinner','regional.png'),
  make('Bifum especial','Macarrão fino de arroz com proteínas e legumes salteados.',34,'Pratos quentes','dinner','regional.png'),
  make('Frango xadrez','Frango e legumes ao molho oriental, acompanhado de arroz chop suey.',25,'Pratos quentes','dinner','regional.png'),
  make('Carne acebolada','Carne acebolada acompanhada de arroz chop suey.',27,'Pratos quentes','dinner','regional.png'),
  make('Suco de fruta · copo','Suco feito com fruta. Consulte os sabores disponíveis.',8,'Bebidas','dinner','cha.png'),
  make('Suco de polpa · copo','Suco de polpa gelado. Consulte os sabores disponíveis.',6,'Bebidas','dinner','cha.png'),
  make('Vinho Trapiche Vineyards seco','Garrafa de vinho tinto seco.',60,'Bebidas','dinner','cha.png'),
  make('Aperol Spritz','Drink refrescante de Aperol, espumante e água com gás.',25,'Bebidas','dinner','cha.png'),
  make('Caipirinha','Drink clássico com limão, açúcar e cachaça.',17,'Bebidas','dinner','cha.png'),
  make('Caipirosca','Limão, açúcar e vodka em drink refrescante.',19,'Bebidas','dinner','cha.png'),
  ...[['Coca-Cola lata',7],['Guaraná',7],['H2O',8.5],['Heineken',12],['Budweiser',10],['Stella Artois',12],['Água sem gás',3],['Água com gás',4]].map(([n,v])=>make(n,`${n} gelado para acompanhar sua refeição.`,v,'Bebidas','dinner','cha.png'))
];

export const catalog=[...breakfast,...dinner];
