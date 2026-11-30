import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, createHmac, timingSafeEqual } from 'node:crypto';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import QRCode from 'qrcode';
import { infinitePayReady, createInfinitePayLink, verifyInfinitePay, ONLINE_PAYMENT_EXPIRY_MS } from './payments.js';
import { buildReceipt, buildTableBill, buildPersonBill, receiptText, sampleOrder } from './receipt.js';
import { catalog } from './catalog.js';
import { serviceAt, calendarDays, localStamp } from './schedule.js';
import { addTimeBlock, removeTimeBlock } from './time-blocks.js';
import { orderWindowStart, splitOrdersByLocalDay } from './order-history.js';
import { revenueWindow, buildRevenueReport } from './revenue.js';
import { parseProductImage,productImagePath,validateProductPhotos } from './product-images.js';
import { comboItemsOf,comboDetails,validateComboInput } from './combos.js';
import { prepareTableItem,removeTableItem,tableRemovalHistory,tableProductPeriod } from './table-operations.js';
import { personKey,tableAccountSummary } from './table-account.js';
import { TABLE_COUNT } from './table-config.js';
import { suggestedCategoryOrder,validCategoryOrder } from './menu-order.js';
import { deliveryNeighborhood,deliveryNeighborhoods,deliveryNeighborhoodName } from './delivery-zones.js';
import { billingMonths,billingReady,createBillingLink,verifyBillingPayment,overdueInvoiceSql } from './monthly-billing.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(root, 'public');
const dataDir = process.env.YUME_DATA_DIR || path.join(root, 'data');
const receiptDir = path.join(dataDir, 'receipts');
const appInstaller = path.join(publicDir, 'downloads', 'Yume-Estacao-Instalador.exe');
fs.mkdirSync(receiptDir, { recursive: true });
const db = new DatabaseSync(path.join(dataDir, 'yume.sqlite'));
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS product_images (id TEXT PRIMARY KEY,mime TEXT NOT NULL,data TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS products (id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL, price INTEGER NOT NULL, category TEXT NOT NULL, period TEXT NOT NULL, image TEXT NOT NULL, badge TEXT DEFAULT '', popular INTEGER DEFAULT 0, active INTEGER DEFAULT 1, extras TEXT DEFAULT '[]', created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY AUTOINCREMENT, token TEXT NOT NULL, customer TEXT NOT NULL, phone TEXT NOT NULL, fulfillment TEXT NOT NULL, address TEXT NOT NULL, reference TEXT NOT NULL, payment TEXT NOT NULL, notes TEXT NOT NULL, period TEXT NOT NULL, status TEXT NOT NULL, items TEXT NOT NULL, subtotal INTEGER NOT NULL, discount INTEGER NOT NULL, delivery_fee INTEGER NOT NULL, total INTEGER NOT NULL, coupon TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS print_jobs (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER, kind TEXT NOT NULL, status TEXT NOT NULL, attempts INTEGER DEFAULT 0, printer TEXT DEFAULT '', error TEXT DEFAULT '', created_at TEXT NOT NULL, printed_at TEXT DEFAULT '', receipt_width TEXT DEFAULT '', sample_at TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS coupons (code TEXT PRIMARY KEY, percent INTEGER NOT NULL, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER, event TEXT NOT NULL, detail TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS special_dates (date TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS table_codes (table_number INTEGER PRIMARY KEY, token TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS table_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, table_number INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'open', responsible TEXT DEFAULT '', opened_at TEXT NOT NULL, closed_at TEXT DEFAULT '', paid_at TEXT DEFAULT '', payment_method TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS table_person_payments (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id INTEGER NOT NULL, customer TEXT NOT NULL, amount INTEGER NOT NULL, method TEXT NOT NULL, paid_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_table_person_payments_session ON table_person_payments(session_id);
CREATE TABLE IF NOT EXISTS table_person_closures (session_id INTEGER NOT NULL, customer_key TEXT NOT NULL, customer TEXT NOT NULL, closed_at TEXT NOT NULL, PRIMARY KEY(session_id,customer_key));
CREATE TABLE IF NOT EXISTS monthly_invoices (month TEXT PRIMARY KEY,due_on TEXT NOT NULL,amount INTEGER NOT NULL,status TEXT NOT NULL,payment_nsu TEXT NOT NULL UNIQUE,payment_url TEXT NOT NULL DEFAULT '',paid_at TEXT NOT NULL DEFAULT '',transaction_nsu TEXT NOT NULL DEFAULT '',slug TEXT NOT NULL DEFAULT '');
CREATE UNIQUE INDEX IF NOT EXISTS idx_table_active_session ON table_sessions(table_number) WHERE status IN ('open','billing');`);
for(const invoice of billingMonths)db.prepare('INSERT OR IGNORE INTO monthly_invoices(month,due_on,amount,status,payment_nsu) VALUES(?,?,?,?,?)').run(invoice.month,invoice.due_on,invoice.amount,invoice.status,invoice.payment_nsu);
const seedTableCode=db.prepare('INSERT OR IGNORE INTO table_codes(table_number,token) VALUES(?,?)');
for(let number=1;number<=TABLE_COUNT;number++)seedTableCode.run(number,randomBytes(24).toString('hex'));
const productColumns=new Set(db.prepare('PRAGMA table_info(products)').all().map(x=>x.name));
if(!productColumns.has('images'))db.exec("ALTER TABLE products ADD COLUMN images TEXT DEFAULT '[]'");
if(!productColumns.has('quote_only'))db.exec('ALTER TABLE products ADD COLUMN quote_only INTEGER DEFAULT 0');
if(!productColumns.has('combo_items'))db.exec("ALTER TABLE products ADD COLUMN combo_items TEXT DEFAULT '[]'");
const printColumns=new Set(db.prepare('PRAGMA table_info(print_jobs)').all().map(x=>x.name));
if(!printColumns.has('receipt_width'))db.exec("ALTER TABLE print_jobs ADD COLUMN receipt_width TEXT DEFAULT ''");
if(!printColumns.has('sample_at'))db.exec("ALTER TABLE print_jobs ADD COLUMN sample_at TEXT DEFAULT ''");
if(!printColumns.has('table_session_id'))db.exec('ALTER TABLE print_jobs ADD COLUMN table_session_id INTEGER');
if(!printColumns.has('claimed_at'))db.exec("ALTER TABLE print_jobs ADD COLUMN claimed_at TEXT DEFAULT ''");
if(!printColumns.has('bill_snapshot'))db.exec("ALTER TABLE print_jobs ADD COLUMN bill_snapshot TEXT DEFAULT ''");
if(db.prepare('PRAGMA table_info(print_jobs)').all().find(column=>column.name==='order_id')?.notnull){
  db.exec(`BEGIN IMMEDIATE;
    CREATE TABLE print_jobs_migrated (id INTEGER PRIMARY KEY AUTOINCREMENT,order_id INTEGER,kind TEXT NOT NULL,status TEXT NOT NULL,attempts INTEGER DEFAULT 0,printer TEXT DEFAULT '',error TEXT DEFAULT '',created_at TEXT NOT NULL,printed_at TEXT DEFAULT '',receipt_width TEXT DEFAULT '',sample_at TEXT DEFAULT '',table_session_id INTEGER,claimed_at TEXT DEFAULT '',bill_snapshot TEXT DEFAULT '');
    INSERT INTO print_jobs_migrated(id,order_id,kind,status,attempts,printer,error,created_at,printed_at,receipt_width,sample_at,table_session_id,claimed_at,bill_snapshot)
    SELECT id,order_id,kind,status,attempts,printer,error,created_at,printed_at,receipt_width,sample_at,table_session_id,claimed_at,bill_snapshot FROM print_jobs;
    DROP TABLE print_jobs;
    ALTER TABLE print_jobs_migrated RENAME TO print_jobs;
    COMMIT;`);
}
// Um processo interrompido não confirma se o Windows recebeu a comanda.
// Exibir a ocorrência para revisão evita uma segunda via automática após uma queda.
db.prepare("UPDATE print_jobs SET status='error',error='Impressão interrompida. Confira a impressora antes de tentar novamente.' WHERE status='printing'").run();
const orderColumns = new Set(db.prepare('PRAGMA table_info(orders)').all().map(x=>x.name));
for (const [name,type] of Object.entries({payment_status:"TEXT DEFAULT 'pay_on_delivery'",payment_url:"TEXT DEFAULT ''",payment_nsu:"TEXT DEFAULT ''",transaction_nsu:"TEXT DEFAULT ''",payment_slug:"TEXT DEFAULT ''",cash_change_for:'INTEGER DEFAULT 0',cash_change_due:'INTEGER DEFAULT 0',dispatched_at:"TEXT DEFAULT ''",panel_hidden_at:"TEXT DEFAULT ''",neighborhood:"TEXT DEFAULT ''",table_number:'INTEGER',table_session_id:'INTEGER',table_payment_id:'INTEGER'})) {
  if (!orderColumns.has(name)) db.exec(`ALTER TABLE orders ADD COLUMN ${name} ${type}`);
}

const seedProducts = [
  ['Tapioca da Casa','Tapioca macia na chapa com queijo coalho dourado, ovos cremosos e um toque de ervas frescas.',3290,'Café da manhã','breakfast','/assets/cafe.png','Mais pedido',1],
  ['Café Regional Completo','Tapioca da casa, frutas da estação e café coado na hora: a manhã inteira em uma mesa.',4690,'Café da manhã','breakfast','/assets/cafe.png','Para começar bem',1],
  ['Cuscuz da Manhã','Cuscuz no vapor com manteiga da terra, queijo coalho grelhado e ovos mexidos.',2990,'Café da manhã','breakfast','/assets/cuscuz.png','',0],
  ['Bowl de Frutas','Mamão, manga, banana, granola crocante e mel; leve, fresco e cheio de cor.',2690,'Café da manhã','breakfast','/assets/cafe.png','Leve',0],
  ['Pão de Queijo & Café','Pãezinhos de queijo quentinhos com café especial coado individualmente.',2190,'Café da manhã','breakfast','/assets/cafe.png','',0],
  ['Cappuccino da Casa','Espresso intenso, leite vaporizado e um toque de canela.',1490,'Bebidas','both','/assets/cafe.png','',0],
  ['Combinado Yume 20 peças','Seleção da casa com niguiris de salmão, uramakis, hossomakis e sashimis frescos.',8990,'Combinados','dinner','/assets/sushi.png','Assinatura',1],
  ['Combinado Yume 40 peças','Uma experiência para compartilhar: seleção premium de sushis, sashimis e rolls especiais.',16990,'Combinados','dinner','/assets/hero-sushi.png','Para dividir',1],
  ['Uramaki Salmão 8 peças','Salmão fresco, cream cheese delicado, arroz temperado e gergelim tostado.',3890,'Sushi & rolls','dinner','/assets/sushi.png','Queridinho',1],
  ['Hot Roll Crocante 8 peças','Roll empanado e servido quente, com salmão, cream cheese e molho tarê.',4290,'Sushi & rolls','dinner','/assets/hot-roll.png','',0],
  ['Niguiris de Salmão 6 peças','Arroz delicadamente moldado à mão e lâminas generosas de salmão.',4590,'Sushi & rolls','dinner','/assets/sushi.png','',0],
  ['Tempurá do Mar','Camarões e legumes em massa leve e crocante, com molho especial da casa.',5290,'Entradas','dinner','/assets/tempura.png','Crocante',1],
  ['Carne de Panela & Mandioca','Carne lentamente cozida com purê de mandioca, farofa crocante e couve salteada.',5990,'Jantar regional','dinner','/assets/regional.png','Regional',1],
  ['Bowl Oriental da Casa','Arroz japonês, proteína grelhada, legumes frescos e molho oriental levemente cítrico.',5490,'Jantar regional','dinner','/assets/regional.png','',0],
  ['Moqueca Oriental','Peixe em caldo cremoso de coco e especiarias, arroz branco e toque de gengibre.',6490,'Jantar regional','dinner','/assets/regional.png','Especial',0],
  ['Tapioca Doce de Manga','Creme de coco, manga fresca e calda de caramelo em uma sobremesa delicada.',2690,'Sobremesas','dinner','/assets/sobremesa.png','Doce final',1],
  ['Mochi de Chocolate','Massa de arroz macia com recheio cremoso de chocolate. Duas unidades.',2390,'Sobremesas','dinner','/assets/mochi.png','',0],
  ['Chá Gelado da Casa','Chá de capim-santo com limão, servido bem gelado.',1390,'Bebidas','both','/assets/cha.png','',0],
  ['Suco de Manga','Manga fresca batida na hora, naturalmente doce e refrescante.',1590,'Bebidas','both','/assets/cha.png','',0],
  ['Água com Gás','Água mineral com gás, gelada para acompanhar seu pedido.',790,'Bebidas','both','/assets/cha.png','',0]
];
if (db.prepare('SELECT COUNT(*) AS n FROM products').get().n === 0) {
  const insert = db.prepare('INSERT INTO products (name,description,price,category,period,image,badge,popular,extras) VALUES (?,?,?,?,?,?,?,?,?)');
  for (const p of seedProducts) insert.run(...p, JSON.stringify(p[3]==='Bebidas' ? [] : p[4] === 'dinner' ? [{id:'shoyu',name:'Shoyu extra',price:300},{id:'gengibre',name:'Gengibre extra',price:300}] : [{id:'ovo',name:'Ovo extra',price:500},{id:'cafe',name:'Café pequeno',price:800}]));
}
const defaults = {
  breakfastStart:'06:30', breakfastEnd:'09:30', holidayBreakfastStart:'07:00', holidayBreakfastEnd:'10:00', dinnerStart:'18:00', dinnerEnd:'23:00', periodOverride:'auto',
  deliveryFee:'700', freeDeliveryAbove:'12000', deliveryFeeNear:'700',deliveryFeeMiddle:'1000',deliveryFeeFar:'1200', estimatedMinutes:'35',
  openOrders:'true', banner:'Sabores que encontram histórias.', printMode:'windows', printerName:'', receiptWidth:'80',
  fiscalProvider:'', fiscalEnabled:'false', infinitePayHandle:'eudes-junior12', menuCategoryOrder:JSON.stringify(suggestedCategoryOrder)
};
const putSetting = db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
for (const [k,v] of Object.entries(defaults)) if (!db.prepare('SELECT 1 FROM settings WHERE key=?').get(k)) putSetting.run(k,v);
if (!db.prepare("SELECT 1 FROM settings WHERE key='printQueueV3'").get()) {
  if (db.prepare("SELECT value FROM settings WHERE key='printMode'").get()?.value === 'simulation' && !db.prepare("SELECT value FROM settings WHERE key='printerName'").get()?.value) putSetting.run('printMode','windows');
  putSetting.run('printQueueV3','true');
}
if (!db.prepare("SELECT 1 FROM settings WHERE key='catalogV2'").get()) {
  putSetting.run('breakfastStart','08:00'); putSetting.run('breakfastEnd','12:00');
  for (const [name,period,image] of [['Cuscuz da Manhã','breakfast','/assets/cuscuz.png'],['Cappuccino da Casa','both','/assets/cafe.png'],['Hot Roll Crocante 8 peças','dinner','/assets/hot-roll.png'],['Mochi de Chocolate','dinner','/assets/mochi.png'],['Chá Gelado da Casa','both','/assets/cha.png']]) db.prepare('UPDATE products SET period=?,image=? WHERE name=?').run(period,image,name);
  db.prepare("UPDATE products SET category='Bebidas' WHERE name='Cappuccino da Casa'").run();
  const insertDrink=db.prepare('INSERT INTO products (name,description,price,category,period,image,badge,popular,extras) VALUES (?,?,?,?,?,?,?,?,?)');
  for (const p of seedProducts.slice(-2)) if (!db.prepare('SELECT 1 FROM products WHERE name=?').get(p[0])) insertDrink.run(...p,'[]');
  db.prepare("UPDATE products SET extras='[]' WHERE category='Bebidas'").run();
  putSetting.run('catalogV2','true');
}
if (!db.prepare("SELECT 1 FROM settings WHERE key='catalogV3'").get()) {
  db.exec('BEGIN');
  try {
    // Mantém os pedidos antigos, mas substitui somente o catálogo demonstrativo anterior.
    db.prepare('UPDATE products SET active=0 WHERE id IN (SELECT id FROM products)').run();
    const insert=db.prepare('INSERT INTO products (name,description,price,category,period,image,badge,popular,active,extras,images) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
    for(const p of catalog)insert.run(p.name,p.description,p.price,p.category,p.period,p.image,p.badge,p.popular,p.active,JSON.stringify(p.extras),JSON.stringify(p.images));
    for(const [k,v] of Object.entries({breakfastStart:'06:30',breakfastEnd:'09:30',holidayBreakfastStart:'07:00',holidayBreakfastEnd:'10:00',dinnerStart:'18:00',dinnerEnd:'23:00',periodOverride:'auto'}))putSetting.run(k,v);
    putSetting.run('catalogV3','true');
    db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
}
if (!db.prepare("SELECT 1 FROM settings WHERE key='catalogV4'").get()) {
  const insert=db.prepare('INSERT INTO products(name,description,price,category,period,image,badge,popular,active,extras,images,quote_only) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)');
  for(const [name,description] of [['Vinho Adega do Vale suave · 750 ml','Vinho suave de 750 ml. Valor e disponibilidade sob consulta.'],['Vinho Quinta do Morgado','Vinho Quinta do Morgado. Valor e disponibilidade sob consulta.']])
    if(!db.prepare('SELECT 1 FROM products WHERE name=?').get(name))insert.run(name,description,0,'Bebidas','dinner','/assets/cha.png','Sob consulta',0,1,'[]','["/assets/cha.png"]',1);
  putSetting.run('catalogV4','true');
}
if (!db.prepare("SELECT 1 FROM settings WHERE key='catalogV5'").get()) {
  db.prepare("UPDATE products SET badge='Foto ilustrativa' WHERE name IN ('Cuscuz recheado de calabresa','Cuscuz recheado de frango') AND active=1").run();
  db.prepare("UPDATE products SET badge='Foto da casa' WHERE name='Cuscuz recheado de carne de sol' AND active=1").run();
  putSetting.run('catalogV5','true');
}
if (!db.prepare("SELECT 1 FROM settings WHERE key='catalogV6'").get()) {
  db.prepare("UPDATE products SET period='dinner',category='Bebidas' WHERE name='Cerveja' AND period='breakfast' AND active=1").run();
  putSetting.run('catalogV6','true');
}
if(!db.prepare("SELECT 1 FROM settings WHERE key='catalogPhotosV1'").get()){
  const legacy=new Set(['/assets/sushi.png','/assets/hero-sushi.png','/assets/hot-roll.png','/assets/regional.png','/assets/cha.png','/assets/tempura.png','/assets/sobremesa.png','/assets/cuscuz-recheado-1.jpeg','/assets/cuscuz-recheado-2.jpeg','/assets/cafe.png']);
  const update=db.prepare('UPDATE products SET image=?,images=? WHERE name=? AND image=? AND active=1');
  for(const item of catalog){
    if(!item.image.startsWith('/assets/menu-'))continue;
    for(const old of legacy)update.run(item.image,JSON.stringify([item.image]),item.name,old);
  }
  for(const name of ['Vinho Adega do Vale suave · 750 ml','Vinho Quinta do Morgado'])update.run('/assets/menu-wine.jpg','["/assets/menu-wine.jpg"]',name,'/assets/cha.png');
  putSetting.run('catalogPhotosV1','true');
}
if(!db.prepare("SELECT 1 FROM settings WHERE key='officialMenu20261028'").get()){
  db.exec('BEGIN');
  try{
    db.exec('CREATE TABLE IF NOT EXISTS product_catalog_archive (id INTEGER, snapshot TEXT NOT NULL, archived_at TEXT NOT NULL)');
    const archive=db.prepare('INSERT INTO product_catalog_archive(id,snapshot,archived_at) VALUES(?,?,CURRENT_TIMESTAMP)');
    for(const row of db.prepare('SELECT * FROM products').all())archive.run(row.id,JSON.stringify(row));
    const update=db.prepare('UPDATE products SET description=?,price=?,category=?,period=?,image=?,badge=?,popular=?,active=?,extras=?,images=?,quote_only=? WHERE name=?');
    const insert=db.prepare('INSERT INTO products(name,description,price,category,period,image,badge,popular,active,extras,images,quote_only) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)');
    for(const item of catalog){
      const values=[item.description,item.price,item.category,item.period,item.image,item.badge,item.popular,item.active,JSON.stringify(item.extras),JSON.stringify(item.images),item.quoteOnly?1:0];
      if(db.prepare('SELECT 1 FROM products WHERE name=?').get(item.name))update.run(...values,item.name);
      else insert.run(item.name,...values);
    }
    const names=catalog.map(item=>item.name);
    db.prepare(`DELETE FROM products WHERE name NOT IN (${names.map(()=>'?').join(',')})`).run(...names);
    putSetting.run('officialMenu20261028','true');
    db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
}
if(!db.prepare("SELECT 1 FROM settings WHERE key='officialMenuPhotoLabels20261028'").get()){
  db.prepare("UPDATE products SET badge='Foto da casa' WHERE name='Tapioca rendada' AND badge='Valor provisório'").run();
  putSetting.run('officialMenuPhotoLabels20261028','true');
}
if(!db.prepare("SELECT 1 FROM settings WHERE key='juiceFlavorsRequired20261029'").get()){
  for(const row of db.prepare("SELECT id,name,extras FROM products WHERE name IN ('Suco de polpa','Suco de polpa · copo')").all()){
    const existing=JSON.parse(row.extras||'[]');
    if(existing.some(option=>option.requiredGroup))continue;
    const flavors=existing.filter(option=>/^Suco de /i.test(option.name));
    const choices=flavors.length>=2?existing.map(option=>flavors.includes(option)?{...option,requiredGroup:'Sabor do suco'}:option):existing.length===0?catalog.find(item=>item.name===row.name)?.extras:null;
    if(choices)db.prepare('UPDATE products SET extras=? WHERE id=?').run(JSON.stringify(choices),row.id);
  }
  putSetting.run('juiceFlavorsRequired20261029','true');
}
db.prepare("UPDATE products SET description='Suco gelado de polpa. Escolha seu sabor favorito.' WHERE name='Suco de polpa' AND description='Suco gelado de polpa. Consulte os sabores disponíveis.'").run();
db.prepare("UPDATE products SET description='Suco de polpa gelado. Escolha seu sabor favorito.' WHERE name='Suco de polpa · copo' AND description='Suco de polpa gelado. Consulte os sabores disponíveis.'").run();
db.prepare('INSERT OR IGNORE INTO coupons (code,percent,active) VALUES (?,?,?)').run('YUME10',10,1);

const secretPath = path.join(dataDir,'session-secret');
if (!fs.existsSync(secretPath)) fs.writeFileSync(secretPath, randomBytes(32));
const secret = fs.readFileSync(secretPath);
const password = process.env.YUME_ADMIN_PASSWORD || 'yume2026';
const port = Number(process.env.PORT || 4173);
const now = () => new Date().toISOString();
const allSettings = () => Object.fromEntries(db.prepare('SELECT key,value FROM settings').all().map(r=>[r.key,r.value]));
const saoTime = () => localStamp().time;
const specialDates=()=>db.prepare('SELECT date,name,kind FROM special_dates ORDER BY date').all();
const currentService=(s=allSettings())=>serviceAt(new Date(),s,specialDates());
const virtualPrinter=name=>/^(fax|microsoft print to pdf|microsoft xps document writer|onenote(?: \(desktop\)| for windows 10)?)$/i.test(String(name||'').trim());
const clean = v => String(v ?? '').trim();
function json(res,status,body,extra={}) { const data=JSON.stringify(body); res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Content-Length':Buffer.byteLength(data),'Cache-Control':'no-store',...extra}); res.end(data); }
function text(res,status,body,type='text/plain; charset=utf-8') { res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store'}); res.end(body); }
function fail(res,status,message) { json(res,status,{error:message}); }
async function body(req) { let value=''; for await (const chunk of req) { value+=chunk; if(value.length>1_000_000) throw new Error('Solicitação muito grande.'); } return value?JSON.parse(value):{}; }
const sign = value => createHmac('sha256',secret).update(value).digest('hex');
function signedIn(req) { const cookie=req.headers.cookie?.match(/(?:^|; )yume_admin=([^;]+)/)?.[1]; if(!cookie) return false; const [v,mac]=cookie.split('.'); if(!v||!mac) return false; const expected=sign(v); return mac.length===expected.length && timingSafeEqual(Buffer.from(mac),Buffer.from(expected)) && Number(v)>Date.now(); }
function productOut(p) { return {...p, popular:!!p.popular, active:!!p.active, quoteOnly:!!p.quote_only, extras:JSON.parse(p.extras||'[]'),images:JSON.parse(p.images||'[]'),comboItems:comboItemsOf(p)}; }
function catalogOut(rows,period=null){const lookup=new Map(rows.map(row=>[row.id,row]));return rows.flatMap(row=>{const isCombo=comboItemsOf(row).length>0,details=isCombo?comboDetails(row,lookup,period==='browse'?row.period:period):null;if(period&&isCombo&&(!details||details.originalPrice<=row.price))return [];return [{...productOut(row),isCombo,originalPrice:details?.originalPrice||0,comboComponents:details?.components||[]}];});}
function publicBootstrap() { const s=allSettings(),service=currentService(s);const products=service.period==='closed'?db.prepare("SELECT * FROM products WHERE active=1 ORDER BY CASE period WHEN 'breakfast' THEN 0 WHEN 'both' THEN 1 ELSE 2 END,popular DESC,id ASC").all():db.prepare("SELECT * FROM products WHERE active=1 AND period IN (?,'both') ORDER BY popular DESC,id ASC").all(service.period);return {period:service.period,browsePeriod:service.browsePeriod,localTime:service.localTime,localDate:service.localDate,plan:service.plan,nextOpening:service.nextOpening,nextOpeningByPeriod:service.nextOpeningByPeriod,nextTransitionMs:service.nextTransitionMs,acceptingOrders:service.acceptingOrders,infinitePayConfigured:infinitePayReady(s.infinitePayHandle),settings:{breakfastStart:s.breakfastStart,breakfastEnd:s.breakfastEnd,holidayBreakfastStart:s.holidayBreakfastStart,holidayBreakfastEnd:s.holidayBreakfastEnd,dinnerStart:s.dinnerStart,dinnerEnd:s.dinnerEnd,estimatedMinutes:Number(s.estimatedMinutes),openOrders:s.openOrders==='true',banner:s.banner,demoOverride:s.periodOverride!=='auto',menuCategoryOrder:s.menuCategoryOrder},deliveryNeighborhoods:deliveryNeighborhoods(s),products:catalogOut(products,service.period==='closed'?'browse':service.period)}; }
function event(orderId,name,detail='') { db.prepare('INSERT INTO events (order_id,event,detail,created_at) VALUES (?,?,?,?)').run(orderId,name,detail,now()); }
function orderOut(o,priv=false) { if(!o) return null; const r={...o,items:JSON.parse(o.items),code:'#'+String(o.id).padStart(4,'0')}; if(!priv) {delete r.token; delete r.phone; delete r.address; delete r.neighborhood; delete r.reference;} return r; }
function tableLink(req,number,token){const origin=`http://localhost:${Number(process.env.PORT||4173)}`;return `${origin}/cardapio?mesa=${number}&codigo=${encodeURIComponent(token)}`;}
function tableOrders(id){return db.prepare('SELECT * FROM orders WHERE table_session_id=? ORDER BY id').all(id).map(order=>orderOut(order,true));}
function tableBill(session,width){const orders=tableOrders(session.id);return buildTableBill(session,orders,width,'Conta da mesa',tableAccountSummary(orders,session.status==='paid'&&!orders.some(order=>order.table_payment_id)));}
function personBill(session,snapshot,width){const orders=tableOrders(session.id).filter(order=>snapshot.orderIds?.includes(Number(order.id)));return buildPersonBill(session,orders,width,snapshot.customer,snapshot.paidMethod);}
function tableDashboard(req){return db.prepare('SELECT table_number,token FROM table_codes ORDER BY table_number').all().map(code=>{const session=db.prepare("SELECT * FROM table_sessions WHERE table_number=? AND status IN ('open','billing') ORDER BY id DESC LIMIT 1").get(code.table_number)||null;const orders=session?tableOrders(session.id).filter(order=>order.status!=='cancelled'):[];return {number:code.table_number,url:tableLink(req,code.table_number,code.token),session,orderCount:orders.length,...tableAccountSummary(orders)};});}
function tableHistory(){return db.prepare("SELECT s.*,COUNT(o.id) AS order_count,COALESCE(SUM(CASE WHEN o.status<>'cancelled' THEN o.total ELSE 0 END),0) AS total FROM table_sessions s LEFT JOIN orders o ON o.table_session_id=s.id WHERE s.status='paid' GROUP BY s.id ORDER BY s.id DESC LIMIT 30").all();}
function kitchenStatus(orderId) { const job=db.prepare("SELECT status,printed_at FROM print_jobs WHERE order_id=? AND kind='pedido' ORDER BY id DESC LIMIT 1").get(orderId); return job?{status:job.status,sentAt:job.printed_at||''}:{status:'not_queued',sentAt:''}; }
function latestOrders() {return db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT 100').all().map(o=>({...orderOut(o,true),kitchen:kitchenStatus(o.id)}));}
function dashboardOrderGroups(today) {const orders=latestOrders();const window=db.prepare('SELECT * FROM orders WHERE created_at>=? ORDER BY id DESC').all(orderWindowStart(today)).map(o=>({...orderOut(o,true),kitchen:kitchenStatus(o.id)}));const groups=splitOrdersByLocalDay(window,today);return {orders,todayFinancialOrders:groups.todayOrders,todayOrders:groups.todayOrders.filter(o=>!o.panel_hidden_at),archiveOrders:groups.archiveOrders.filter(o=>!o.panel_hidden_at)};}
function liveOrderGroups(today,includeArchive){
  const start=includeArchive?orderWindowStart(today):`${today}T00:00:00.000Z`;
  const rows=db.prepare('SELECT * FROM orders WHERE created_at>=? ORDER BY id DESC').all(start);
  const groups=splitOrdersByLocalDay(rows.map(o=>({...orderOut(o,true),kitchen:kitchenStatus(o.id)})),today);
  return {todayFinancialOrders:groups.todayOrders,todayOrders:groups.todayOrders.filter(o=>!o.panel_hidden_at),...(includeArchive?{archiveOrders:groups.archiveOrders.filter(o=>!o.panel_hidden_at)}:{})};
}
function finalizeDueDeliveries(){
  const due=db.prepare("SELECT id FROM orders WHERE status='on_the_way' AND fulfillment='delivery' AND dispatched_at<>'' AND dispatched_at<=?").all(new Date(Date.now()-180000).toISOString());
  const finish=db.prepare("UPDATE orders SET status='delivered',updated_at=? WHERE id=? AND status='on_the_way'");
  for(const order of due){if(finish.run(now(),order.id).changes)event(order.id,'auto_delivered','Entrega concluída automaticamente após 3 minutos.');}
}
function expirePendingPayments(){
  const stamp=now(),cutoff=new Date(Date.now()-ONLINE_PAYMENT_EXPIRY_MS).toISOString();
  const expired=db.prepare("UPDATE orders SET status='cancelled',payment_status='expired',panel_hidden_at=?,updated_at=? WHERE payment='InfinitePay' AND payment_status='pending' AND created_at<=? RETURNING id").all(stamp,stamp,cutoff);
  for(const order of expired)event(order.id,'payment_expired','Pagamento online não confirmado em 10 minutos.');
}
function enqueuePrint(orderId,kind='pedido') { const r=db.prepare('INSERT INTO print_jobs (order_id,kind,status,created_at) VALUES (?,?,?,?)').run(orderId,kind,'pending',now()); event(orderId,'print_queued',kind); queueMicrotask(processPrintQueue); return Number(r.lastInsertRowid); }
function markPaymentPaid(order,transactionNsu,slug){
  const updated=db.prepare("UPDATE orders SET payment_status='paid',status='preparing',panel_hidden_at='',transaction_nsu=?,payment_slug=?,updated_at=? WHERE id=? AND payment_status IN ('pending','expired')").run(transactionNsu,slug,now(),order.id);
  if(!updated.changes)return;
  event(order.id,'payment_paid','Pagamento InfinitePay confirmado.');enqueuePrint(order.id);
}
let printing=false;
function runPowerShell(script,args=[]) {
  return new Promise(resolve=>{
    const child=spawn('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script,...args],{windowsHide:true});
    let err='',done=false;
    const finish=result=>{if(done)return;done=true;clearTimeout(timer);resolve(result);};
    const timer=setTimeout(()=>{child.kill();finish({ok:false,code:124,error:'Tempo de impressão excedido (30 segundos).'});},30000);
    child.stderr.on('data',b=>err+=b);
    child.on('error',e=>finish({ok:false,code:1,error:e.message}));
    child.on('close',code=>finish({ok:code===0,code,error:err.trim()||`Código ${code}`}));
  });
}
async function processPrintQueue(){
  if(printing)return;
  printing=true;
  try {
    const s=allSettings();
    if(s.printMode==='browser')return;
    const jobs=db.prepare("SELECT * FROM print_jobs WHERE status IN ('pending','awaiting_printer') ORDER BY id ASC LIMIT 10").all();
    for(const job of jobs){
      const isTest=job.kind==='teste',isTableBill=['conta_mesa','reimpressao_conta','conta_individual'].includes(job.kind);
      const o=isTest?sampleOrder(job.sample_at):isTableBill?db.prepare('SELECT * FROM table_sessions WHERE id=?').get(job.table_session_id):orderOut(db.prepare('SELECT * FROM orders WHERE id=?').get(job.order_id),true);
      if(!o)continue;
      if(isTableBill&&o.status==='open'&&job.kind!=='conta_individual'){db.prepare("UPDATE print_jobs SET status='cancelled',error='Conta reaberta antes do pagamento.' WHERE id=?").run(job.id);continue;}
      const receipt=job.kind==='conta_individual'?personBill(o,JSON.parse(job.bill_snapshot||'{}'),s.receiptWidth):isTableBill?tableBill(o,s.receiptWidth):buildReceipt(o,isTest?job.receipt_width:s.receiptWidth,isTest?'Exemplo de impressão':job.kind==='reimpressao'?'Reimpressão':'Primeira via');
      const receiptPath=path.join(receiptDir,`${isTest?'teste':isTableBill?'mesa-'+o.table_number:'pedido-'+o.id}-via-${job.id}.txt`);
      const receiptJson=path.join(receiptDir,`${isTest?'teste':isTableBill?'mesa-'+o.table_number:'pedido-'+o.id}-via-${job.id}.json`);
      fs.writeFileSync(receiptPath,receiptText(receipt),'utf8');
      fs.writeFileSync(receiptJson,JSON.stringify(receipt),'utf8');
      if(s.printMode==='simulation'&&!isTest){
        db.prepare("UPDATE print_jobs SET status='simulated',attempts=attempts+1,error=? WHERE id=?").run('Modo de demonstração: comanda gerada, sem impressora física.',job.id);
        if(!isTableBill)event(o.id,'print_simulated',String(job.id));
        continue;
      }
      if(!s.printerName||virtualPrinter(s.printerName)){
        if(job.status!=='awaiting_printer')db.prepare("UPDATE print_jobs SET status='awaiting_printer',error=? WHERE id=?").run(s.printerName?'A impressora selecionada é virtual. Conecte uma impressora térmica da cozinha.':'Aguardando uma impressora conectada e selecionada.',job.id);
        continue;
      }
      db.prepare("UPDATE print_jobs SET status='printing',attempts=attempts+1,printer=? WHERE id=?").run(s.printerName,job.id);
      const result=await runPowerShell(path.join(root,'print-job.ps1'),['-Path',receiptJson,'-PrinterName',s.printerName,'-WidthMm',String(receipt.width)]);
      if(result.ok){
        db.prepare("UPDATE print_jobs SET status='printed',error='',printed_at=? WHERE id=?").run(now(),job.id);
        if(!isTest&&!isTableBill)event(o.id,'printed',s.printerName);
      } else if(result.code===3){
        db.prepare("UPDATE print_jobs SET status='awaiting_printer',attempts=MAX(0,attempts-1),error=? WHERE id=?").run('Impressora indisponível. A comanda ficará pendente até ela voltar.',job.id);
      } else {
        const retry=job.attempts+1<3;
        db.prepare('UPDATE print_jobs SET status=?,error=? WHERE id=?').run(retry?'pending':'error',result.error.slice(0,500),job.id);
        if(!isTest&&!isTableBill)event(o.id,retry?'print_retry':'print_error',result.error.slice(0,200));
      }
    }
  } catch(e) { console.error('Falha na fila de impressão:',e); }
  finally {printing=false;}
}
setInterval(processPrintQueue,5000).unref();
setInterval(finalizeDueDeliveries,5000).unref();
setInterval(expirePendingPayments,30000).unref();
queueMicrotask(processPrintQueue);
function serveFile(res,file){ const full=path.normalize(path.join(publicDir,file)); if(!full.startsWith(publicDir+path.sep)) return fail(res,403,'Acesso negado.'); try {const ext=path.extname(full).toLowerCase();const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.ico':'image/x-icon'}[ext]||'application/octet-stream'; const stat=fs.statSync(full);res.writeHead(200,{'Content-Type':mime,'Content-Length':stat.size,'Cache-Control':['.png','.jpg','.jpeg'].includes(ext)?'public, max-age=86400':'no-cache'});fs.createReadStream(full).pipe(res);}catch{fail(res,404,'Arquivo não encontrado.');}}
function exportCsv(){const orders=db.prepare('SELECT * FROM orders ORDER BY id DESC').all();const fields=['id','created_at','customer','phone','fulfillment','neighborhood','status','payment','subtotal','discount','delivery_fee','total','coupon'];return '\ufeff'+fields.join(';')+'\r\n'+orders.map(o=>fields.map(k=>'"'+String(o[k]??'').replaceAll('"','""')+'"').join(';')).join('\r\n');}
async function handle(req,res){
  finalizeDueDeliveries();
  const url=new URL(req.url,'http://localhost'); const p=url.pathname;
  if((req.method==='GET'&&(/^\/api\/orders\/\d+$/.test(p)||p==='/api/admin/dashboard'||p==='/api/admin/dashboard/live'))||(req.method==='POST'&&/^\/api\/orders\/\d+\/pay$/.test(p)))expirePendingPayments();
  const tablePath=p.match(/^\/api\/tables\/(\d+)$/);
  const imagePath=p.match(/^\/api\/images\/([a-f0-9]{32})$/);
  if(req.method==='GET'&&imagePath){const image=db.prepare('SELECT mime,data FROM product_images WHERE id=?').get(imagePath[1]);if(!image)return fail(res,404,'Imagem não encontrada.');const bytes=Buffer.from(image.data,'base64');res.writeHead(200,{'Content-Type':image.mime,'Content-Length':bytes.length,'Cache-Control':'public, max-age=31536000, immutable'});return res.end(bytes);}
  if(req.method==='GET'&&tablePath){
    const number=Number(tablePath[1]),token=clean(url.searchParams.get('codigo'));
    const code=number>=1&&number<=TABLE_COUNT?db.prepare('SELECT token FROM table_codes WHERE table_number=?').get(number):null;
    if(!code||code.token!==token)return fail(res,404,'QR Code da mesa não encontrado.');
    const session=db.prepare("SELECT * FROM table_sessions WHERE table_number=? AND status IN ('open','billing') ORDER BY id DESC LIMIT 1").get(number)||null;
    const orders=session?tableOrders(session.id).filter(order=>order.status!=='cancelled'):[];
    return json(res,200,{number,session:session?{id:session.id,status:session.status,responsible:session.responsible,openedAt:session.opened_at}:null,orders:orders.map(order=>({code:order.code,customer:order.customer,status:order.status,items:order.items,total:order.total})),total:orders.reduce((sum,order)=>sum+order.total,0)});
  }
  if(req.method==='GET'&&p==='/api/bootstrap') return json(res,200,publicBootstrap());
  if(req.method==='POST'&&p==='/api/coupon'){const b=await body(req);const c=db.prepare('SELECT * FROM coupons WHERE code=? AND active=1').get(clean(b.code).toUpperCase());return c?json(res,200,{code:c.code,percent:c.percent}):fail(res,404,'Cupom inválido ou inativo.');}
  if(req.method==='POST'&&p==='/api/orders'){
    const b=await body(req),s=allSettings(),service=currentService(s),period=service.period;
    if(s.openOrders!=='true'||period==='closed') return fail(res,409,service.plan.monday&&period==='closed'?'Às segundas não recebemos pedidos. Consulte o cardápio e volte na próxima abertura.':'O cardápio está fechado neste horário.');
    const customer=clean(b.customer).slice(0,80),phone=clean(b.phone).replace(/\D/g,''),fulfillment=clean(b.fulfillment),address=clean(b.address).slice(0,180),reference=clean(b.reference).slice(0,100),payment=fulfillment==='table'?'Pagamento na mesa':clean(b.payment).slice(0,40),notes=clean(b.notes).slice(0,350);
    const tableMode=fulfillment==='table',tableNumber=Number(b.tableNumber),tableCode=clean(b.tableCode);
    if(customer.length<2||!['delivery','pickup','table'].includes(fulfillment)||!tableMode&&(phone.length<10||!['Dinheiro na entrega','InfinitePay','InfinitePay Demo'].includes(payment)||payment==='InfinitePay Demo'&&process.env.NODE_ENV!=='test'))return fail(res,400,'Preencha os dados necessários para o pedido.');
    if(tableMode){const code=Number.isInteger(tableNumber)&&tableNumber>=1&&tableNumber<=TABLE_COUNT?db.prepare('SELECT token FROM table_codes WHERE table_number=?').get(tableNumber):null;if(!code||code.token!==tableCode)return fail(res,403,'QR Code da mesa inválido.');}
    if(payment==='InfinitePay'&&!infinitePayReady(s.infinitePayHandle))return fail(res,409,'InfinitePay aguarda a chave da API no servidor para ser ativada.');
    if(fulfillment==='delivery'&&address.length<8)return fail(res,400,'Informe a rua e o número para entrega.');
    const neighborhood=fulfillment==='delivery'?deliveryNeighborhood(s,clean(b.neighborhood)):null;
    if(fulfillment==='delivery'&&!neighborhood)return fail(res,400,'Selecione um bairro atendido para calcular a entrega.');
    const neighborhoodName=deliveryNeighborhoodName(neighborhood,b.neighborhoodName);
    if(neighborhood?.id==='other'&&!neighborhoodName)return fail(res,400,'Informe o nome do bairro para entrega.');
    if(!Array.isArray(b.items)||!b.items.length||b.items.length>40)return fail(res,400,'Carrinho inválido.');
    let subtotal=0; const items=[];
    for(const entry of b.items){
      const product=db.prepare("SELECT * FROM products WHERE id=? AND active=1 AND quote_only=0 AND period IN (?,'both')").get(Number(entry.productId),period),qty=Number(entry.qty);
      if(!product||!Number.isInteger(qty)||qty<1||qty>30)return fail(res,409,'Um item do carrinho não está disponível agora.');
      const parts=comboItemsOf(product),ingredients=new Map(parts.map(part=>[Number(part.productId),db.prepare("SELECT * FROM products WHERE id=? AND active=1 AND quote_only=0 AND period IN (?,'both')").get(Number(part.productId),period)]));
      const combo=parts.length?comboDetails(product,ingredients,period):null;
      if(parts.length&&(!combo||combo.originalPrice<=product.price))return fail(res,409,'Este combo mudou. Atualize o cardápio para continuar.');
      const allowed=JSON.parse(product.extras||'[]'),selectedIds=Array.isArray(entry.extras)?entry.extras:[];
      if(selectedIds.length>allowed.length||new Set(selectedIds).size!==selectedIds.length||selectedIds.some(id=>!allowed.some(extra=>extra.id===id)))return fail(res,409,'As opções deste produto mudaram. Escolha novamente antes de continuar.');
      const selected=selectedIds.map(id=>allowed.find(extra=>extra.id===id));
      for(const group of new Set(allowed.map(extra=>extra.requiredGroup).filter(Boolean))){
        if(selected.filter(extra=>extra.requiredGroup===group).length!==1)return fail(res,409,`Escolha uma opção de ${group} para ${product.name}.`);
      }
      const unit=product.price+selected.reduce((n,x)=>n+x.price,0),lineTotal=unit*qty;subtotal+=lineTotal;
      items.push({productId:product.id,name:product.name,qty,unitPrice:unit,lineTotal,extras:selected,components:combo?.components||[],note:clean(entry.note).slice(0,120),image:product.image});
    }
    const couponCode=tableMode?'':clean(b.coupon).toUpperCase();const coupon=couponCode?db.prepare('SELECT * FROM coupons WHERE code=? AND active=1').get(couponCode):null;if(couponCode&&!coupon)return fail(res,400,'Cupom inválido.');
    const discount=coupon?Math.round(subtotal*coupon.percent/100):0;const fee=neighborhood?.fee||0;const total=subtotal-discount+fee;const token=randomBytes(18).toString('hex');const stamp=now();
    const cashChangeFor=payment==='Dinheiro na entrega'?Math.round(Number(b.cashChangeFor||0)*100):0;
    if(payment==='Dinheiro na entrega'&&(!Number.isSafeInteger(cashChangeFor)||cashChangeFor<0||cashChangeFor>10000000||cashChangeFor>0&&cashChangeFor<total))return fail(res,400,'Informe um valor para troco igual ou maior que o total.');
    const onlinePayment=payment==='InfinitePay'||payment==='InfinitePay Demo';
    const status=onlinePayment?'awaiting_payment':'preparing';
    let tableSessionId=null;
    if(tableMode){db.prepare("INSERT OR IGNORE INTO table_sessions(table_number,status,responsible,opened_at) VALUES(?,'open',?,?)").run(tableNumber,customer,stamp);const session=db.prepare("SELECT id,status FROM table_sessions WHERE table_number=? AND status IN ('open','billing')").get(tableNumber);if(!session||session.status!=='open')return fail(res,409,'A conta desta mesa está sendo fechada. Fale com a equipe.');if(db.prepare('SELECT 1 FROM table_person_closures WHERE session_id=? AND customer_key=?').get(session.id,personKey(customer)))return fail(res,409,'A conta deste cliente já foi finalizada. Fale com a equipe.');tableSessionId=session.id;}
    const row=db.prepare('INSERT INTO orders (token,customer,phone,fulfillment,address,reference,payment,notes,period,status,items,subtotal,discount,delivery_fee,total,coupon,created_at,updated_at,payment_status,cash_change_for,cash_change_due,table_number,table_session_id,neighborhood) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(token,customer,phone,fulfillment,address,reference,payment,notes,period,status,JSON.stringify(items),subtotal,discount,fee,total,coupon?.code||'',stamp,stamp,tableMode?'pay_at_table':payment==='InfinitePay'?'pending':payment==='InfinitePay Demo'?'demo_pending':'pay_on_delivery',cashChangeFor,Math.max(0,cashChangeFor-total),tableMode?tableNumber:null,tableSessionId,neighborhoodName);
    const id=Number(row.lastInsertRowid);const code='#'+String(id).padStart(4,'0');event(id,'created',status==='awaiting_payment'?'Aguardando pagamento InfinitePay.':'Pedido recebido pelo site.');
    if(payment==='InfinitePay Demo')return json(res,201,{id,token,code,paymentUrl:`/pagamento-demo?pedido=${id}&chave=${token}`});
    if(payment==='InfinitePay'){
      const nsu=`YUME-${id}-${token.slice(0,8)}`;db.prepare('UPDATE orders SET payment_nsu=? WHERE id=?').run(nsu,id);
      try {const link=await createInfinitePayLink({...orderOut(db.prepare('SELECT * FROM orders WHERE id=?').get(id),true),code},s.infinitePayHandle);db.prepare('UPDATE orders SET payment_url=? WHERE id=?').run(link.url,id);event(id,'payment_link','Link InfinitePay criado.');return json(res,201,{id,token,code,paymentUrl:link.url});}
      catch(e){event(id,'payment_error',e.message.slice(0,200));return json(res,201,{id,token,code,paymentError:'Não foi possível abrir o checkout da InfinitePay agora. Consulte o pedido e tente novamente.'});}
    }
    enqueuePrint(id);return json(res,201,{id,token,code});
  }
  const publicOrder=p.match(/^\/api\/orders\/(\d+)$/);
  if(req.method==='GET'&&publicOrder){const o=db.prepare('SELECT * FROM orders WHERE id=?').get(Number(publicOrder[1]));if(!o||o.token!==url.searchParams.get('token'))return fail(res,404,'Pedido não encontrado.');return json(res,200,{order:{...orderOut(o),kitchen:kitchenStatus(o.id)},events:db.prepare('SELECT event,created_at FROM events WHERE order_id=? ORDER BY id').all(o.id)});}
  const payAgain=p.match(/^\/api\/orders\/(\d+)\/pay$/);
  if(req.method==='POST'&&payAgain){const b=await body(req),o=db.prepare('SELECT * FROM orders WHERE id=?').get(Number(payAgain[1]));if(!o||o.token!==b.token||!['InfinitePay','InfinitePay Demo'].includes(o.payment))return fail(res,404,'Pedido não encontrado.');if(['paid','demo_paid'].includes(o.payment_status))return json(res,200,{paid:true});if(o.payment==='InfinitePay Demo')return json(res,200,{paymentUrl:`/pagamento-demo?pedido=${o.id}&chave=${o.token}`});if(o.payment_status==='expired')return fail(res,409,'O prazo de 10 minutos deste pedido terminou. Faça um novo pedido.');if(o.payment_url)return json(res,200,{paymentUrl:o.payment_url});try{const link=await createInfinitePayLink(orderOut(o,true),allSettings().infinitePayHandle);db.prepare('UPDATE orders SET payment_url=? WHERE id=?').run(link.url,o.id);event(o.id,'payment_link','Link InfinitePay criado.');return json(res,200,{paymentUrl:link.url});}catch(e){return fail(res,502,'Não foi possível abrir o checkout da InfinitePay.');}}
  if(req.method==='POST'&&p==='/api/payments/demo/confirm'){const b=await body(req),o=db.prepare('SELECT * FROM orders WHERE id=?').get(Number(b.id));if(!o||o.token!==b.token||o.payment!=='InfinitePay Demo')return fail(res,404,'Pedido não encontrado.');if(o.payment_status!=='demo_paid'){db.prepare("UPDATE orders SET payment_status='demo_paid',status='preparing',updated_at=? WHERE id=?").run(now(),o.id);event(o.id,'payment_demo_paid','Pagamento simulado aprovado. Sem cobrança real.');enqueuePrint(o.id);}return json(res,200,{ok:true});}
  if(req.method==='POST'&&p==='/api/payments/verify'){const b=await body(req),o=db.prepare('SELECT * FROM orders WHERE id=?').get(Number(b.id));if(!o||o.token!==b.token||o.payment!=='InfinitePay')return fail(res,404,'Pedido não encontrado.');try{const result=await verifyInfinitePay(o,clean(b.transaction_nsu),clean(b.slug),allSettings().infinitePayHandle);if(result.paid)markPaymentPaid(o,clean(b.transaction_nsu),clean(b.slug));return json(res,200,{paid:result.paid});}catch{return fail(res,502,'Não foi possível verificar o pagamento agora.');}}
  if(req.method==='POST'&&p==='/api/payments/infinitepay/webhook'){const b=await body(req),nsu=clean(b.order_nsu||b.data?.order_nsu),transaction=clean(b.transaction_nsu||b.data?.transaction_nsu),slug=clean(b.slug||b.invoice_slug||b.data?.slug||b.data?.invoice_slug);const o=db.prepare('SELECT * FROM orders WHERE payment_nsu=?').get(nsu);if(!o||o.payment!=='InfinitePay')return fail(res,404,'Pedido não encontrado.');try{const result=await verifyInfinitePay(o,transaction,slug,allSettings().infinitePayHandle);if(result.paid)markPaymentPaid(o,transaction,slug);return json(res,200,{ok:true});}catch{return fail(res,400,'Pagamento não verificado.');}}
  if(req.method==='POST'&&p==='/api/billing/infinitepay/webhook'){
    const input=await body(req),nsu=clean(input.order_nsu||input.data?.order_nsu),transaction=clean(input.transaction_nsu||input.data?.transaction_nsu),slug=clean(input.slug||input.invoice_slug||input.data?.slug||input.data?.invoice_slug);
    const invoice=db.prepare('SELECT * FROM monthly_invoices WHERE payment_nsu=?').get(nsu);
    if(!invoice)return fail(res,404,'Mensalidade não encontrada.');
    try{const paid=await verifyBillingPayment(invoice,transaction,slug);if(paid)db.prepare("UPDATE monthly_invoices SET status='paid_online',paid_at=?,transaction_nsu=?,slug=? WHERE month=? AND status='pending'").run(now(),transaction,slug,invoice.month);return json(res,200,{ok:true,paid});}
    catch{return fail(res,400,'Pagamento não verificado.');}
  }
  if(req.method==='POST'&&p==='/api/admin/login'){const b=await body(req);if(clean(b.password)!==password)return fail(res,401,'Senha incorreta.');const expiry=String(Date.now()+1000*60*60*12);return json(res,200,{ok:true},{'Set-Cookie':`yume_admin=${expiry}.${sign(expiry)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200`});}
  if(req.method==='POST'&&p==='/api/admin/logout')return json(res,200,{ok:true},{'Set-Cookie':'yume_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'});
  if(p.startsWith('/api/admin/')){
    if(!signedIn(req))return fail(res,401,'Acesso administrativo necessário.');
    if(req.method==='GET'&&p==='/api/admin/session')return json(res,200,{ok:true});
    if(req.method==='GET'&&p==='/api/admin/monthly')return json(res,200,{invoices:db.prepare('SELECT * FROM monthly_invoices ORDER BY month').all(),localDate:localStamp().date,configured:billingReady(),handle:'eudes-junior12'});
    const monthlyCheckout=p.match(/^\/api\/admin\/monthly\/(\d{4}-\d{2})\/checkout$/);
    if(req.method==='POST'&&monthlyCheckout){const invoice=db.prepare('SELECT * FROM monthly_invoices WHERE month=?').get(monthlyCheckout[1]);if(!invoice)return fail(res,404,'Mensalidade não encontrada.');if(invoice.status!=='pending')return fail(res,409,'Esta mensalidade já está paga.');if(invoice.payment_url)return json(res,200,{url:invoice.payment_url});try{const link=await createBillingLink(invoice);db.prepare("UPDATE monthly_invoices SET payment_url=? WHERE month=? AND status='pending'").run(link,invoice.month);return json(res,200,{url:link});}catch(error){return fail(res,502,error.message);}}
    const monthlyVerify=p.match(/^\/api\/admin\/monthly\/(\d{4}-\d{2})\/verify$/);
    if(req.method==='POST'&&monthlyVerify){const invoice=db.prepare('SELECT * FROM monthly_invoices WHERE month=?').get(monthlyVerify[1]);if(!invoice)return fail(res,404,'Mensalidade não encontrada.');if(invoice.status!=='pending')return json(res,200,{paid:true});const input=await body(req),transaction=clean(input.transaction_nsu),slug=clean(input.slug);try{const paid=await verifyBillingPayment(invoice,transaction,slug);if(paid)db.prepare("UPDATE monthly_invoices SET status='paid_online',paid_at=?,transaction_nsu=?,slug=? WHERE month=? AND status='pending'").run(now(),transaction,slug,invoice.month);return json(res,200,{paid});}catch{return fail(res,502,'Não foi possível verificar a mensalidade agora.');}}
    if(db.prepare(overdueInvoiceSql+'? ORDER BY due_on LIMIT 1').get(localStamp().date))return fail(res,402,'Mensalidade vencida. Regularize o pagamento para acessar o painel.');
    if(req.method==='GET'&&p==='/api/admin/revenue'){
      const date=url.searchParams.get('date')||localStamp().date;
      if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(Date.parse(`${date}T12:00:00Z`))||new Date(`${date}T12:00:00Z`).toISOString().slice(0,10)!==date||date>localStamp().date)return fail(res,400,'Escolha uma data válida até hoje.');
      const {fromUtc,toUtc}=revenueWindow(date);
      const online=db.prepare("SELECT o.id,o.customer,o.total AS amount,e.created_at AS occurred_at,'online' AS source,'InfinitePay' AS method FROM events e JOIN orders o ON o.id=e.order_id WHERE e.event='payment_paid' AND e.created_at>=? AND e.created_at<? AND o.payment_status='paid' AND o.fulfillment<>'table'").all(fromUtc,toUtc);
      const cash=db.prepare("SELECT id,customer,total AS amount,updated_at AS occurred_at,'dinheiro' AS source,'Dinheiro na entrega' AS method FROM orders WHERE payment='Dinheiro na entrega' AND status='delivered' AND updated_at>=? AND updated_at<?").all(fromUtc,toUtc);
      const tables=db.prepare("SELECT s.id,s.responsible AS customer,s.table_number,s.payment_method AS method,s.paid_at AS occurred_at,'presencial' AS source,COALESCE(SUM(CASE WHEN o.status<>'cancelled' THEN o.total ELSE 0 END),0) AS amount FROM table_sessions s LEFT JOIN orders o ON o.table_session_id=s.id WHERE s.status='paid' AND s.paid_at>=? AND s.paid_at<? AND NOT EXISTS(SELECT 1 FROM table_person_payments p WHERE p.session_id=s.id) GROUP BY s.id UNION ALL SELECT p.id,p.customer,s.table_number,p.method,p.paid_at,'presencial',p.amount FROM table_person_payments p JOIN table_sessions s ON s.id=p.session_id WHERE p.paid_at>=? AND p.paid_at<?").all(fromUtc,toUtc,fromUtc,toUtc);
      return json(res,200,buildRevenueReport([...online,...cash,...tables.map(row=>({...row,code:`Mesa ${String(row.table_number).padStart(2,'0')}`}))],date));
    }
    if(req.method==='POST'&&p==='/api/admin/images'){let photo;try{photo=parseProductImage((await body(req)).dataUrl);}catch(error){return fail(res,400,error.message);}const id=randomBytes(16).toString('hex');db.prepare('INSERT INTO product_images(id,mime,data,created_at) VALUES(?,?,?,?)').run(id,photo.mime,photo.base64,now());return json(res,201,{url:productImagePath(id)});}
    const tableQr=p.match(/^\/api\/admin\/tables\/(\d+)\/qr\.svg$/);
    if(req.method==='GET'&&tableQr){const number=Number(tableQr[1]),code=db.prepare('SELECT token FROM table_codes WHERE table_number=?').get(number);if(number<1||number>TABLE_COUNT||!code)return fail(res,404,'Mesa não encontrada.');const svg=await QRCode.toString(tableLink(req,number,code.token),{type:'svg',errorCorrectionLevel:'M',margin:2,width:440,color:{dark:'#193428',light:'#FFFFFF'}});return text(res,200,svg,'image/svg+xml; charset=utf-8');}
    const tableBillPath=p.match(/^\/api\/admin\/tables\/sessions\/(\d+)\/bill$/);
    if(req.method==='GET'&&tableBillPath){const session=db.prepare('SELECT * FROM table_sessions WHERE id=?').get(Number(tableBillPath[1]));return session?json(res,200,tableBill(session,url.searchParams.get('width')||allSettings().receiptWidth)):fail(res,404,'Conta da mesa não encontrada.');}
    const tablePeoplePath=p.match(/^\/api\/admin\/tables\/sessions\/(\d+)\/people$/);
    if(req.method==='GET'&&tablePeoplePath){const session=db.prepare('SELECT * FROM table_sessions WHERE id=?').get(Number(tablePeoplePath[1]));if(!session)return fail(res,404,'Conta da mesa não encontrada.');const orders=tableOrders(session.id);return json(res,200,{session,...tableAccountSummary(orders,session.status==='paid'&&!orders.some(order=>order.table_payment_id))});}
    const personBillPath=p.match(/^\/api\/admin\/tables\/sessions\/(\d+)\/people\/bill$/);
    if(req.method==='GET'&&personBillPath){const session=db.prepare('SELECT * FROM table_sessions WHERE id=?').get(Number(personBillPath[1]));if(!session)return fail(res,404,'Conta da mesa não encontrada.');const orders=tableOrders(session.id),legacyPaid=session.status==='paid'&&!orders.some(order=>order.table_payment_id),person=tableAccountSummary(orders,legacyPaid).people.find(item=>item.key===personKey(url.searchParams.get('name')));if(!person)return fail(res,404,'Cliente não encontrado nesta mesa.');const paid=url.searchParams.get('paid')==='1',selected=orders.filter(order=>order.status!=='cancelled'&&personKey(order.customer)===person.key&&(paid?(legacyPaid||!!order.table_payment_id):(!legacyPaid&&!order.table_payment_id)));if(!selected.length)return fail(res,409,paid?'Nenhum item pago por este cliente.':'Este cliente não possui saldo pendente.');const payment=paid&&!legacyPaid?db.prepare('SELECT method FROM table_person_payments WHERE id=?').get(selected[0].table_payment_id):null;return json(res,200,buildPersonBill(session,selected,url.searchParams.get('width')||allSettings().receiptWidth,person.name,legacyPaid?session.payment_method:payment?.method||''));}
    const tableDetail=p.match(/^\/api\/admin\/tables\/(\d+)\/detail$/);
    if(req.method==='GET'&&tableDetail){const number=Number(tableDetail[1]);if(number<1||number>TABLE_COUNT)return fail(res,404,'Mesa não encontrada.');const session=db.prepare("SELECT * FROM table_sessions WHERE table_number=? AND status IN ('open','billing') ORDER BY id DESC LIMIT 1").get(number)||null;const removed=session?tableRemovalHistory(db.prepare("SELECT e.order_id,e.detail,e.created_at FROM events e JOIN orders o ON o.id=e.order_id WHERE o.table_session_id=? AND e.event='table_item_removed' ORDER BY e.id").all(session.id)):new Map();const orders=session?tableOrders(session.id).filter(order=>order.status!=='cancelled'||removed.has(order.id)).map(order=>({...order,removedItems:removed.get(order.id)||[]})):[];const closures=session?db.prepare('SELECT customer_key,closed_at FROM table_person_closures WHERE session_id=?').all(session.id):[];return json(res,200,{number,session,orders,...tableAccountSummary(orders),closures});}
    const tableAdd=p.match(/^\/api\/admin\/tables\/(\d+)\/items$/);
    if(req.method==='POST'&&tableAdd){
      const number=Number(tableAdd[1]),input=await body(req),shift=currentService();if(number<1||number>TABLE_COUNT)return fail(res,404,'Mesa não encontrada.');if(typeof input.print!=='boolean')return fail(res,400,'Escolha se deseja imprimir este lançamento.');
      const productId=Number(input.productId);if(!Number.isInteger(productId)||productId<1)return fail(res,400,'Produto inválido.');const product=db.prepare('SELECT * FROM products WHERE id=?').get(productId);const parts=product?comboItemsOf(product):[];const lookup=new Map([product,...parts.map(part=>db.prepare('SELECT * FROM products WHERE id=?').get(Number(part.productId)))].filter(Boolean).map(row=>[row.id,row]));const itemPeriod=tableProductPeriod(product,shift.period);let item;try{item=prepareTableItem(product,input,lookup,itemPeriod);}catch(error){return fail(res,409,error.message);}
      const responsible=clean(input.responsible).slice(0,80),customer=clean(input.customer).slice(0,80)||'Administrador',stamp=now();let session=db.prepare("SELECT * FROM table_sessions WHERE table_number=? AND status IN ('open','billing')").get(number);if(!session&&responsible.length<2)return fail(res,400,'Informe o nome do responsável pela mesa.');
      let id;try{db.exec('BEGIN IMMEDIATE');if(!session){db.prepare("INSERT OR IGNORE INTO table_sessions(table_number,status,responsible,opened_at) VALUES(?,'open',?,?)").run(number,responsible,stamp);session=db.prepare("SELECT * FROM table_sessions WHERE table_number=? AND status IN ('open','billing')").get(number);}if(!session||session.status!=='open')throw new Error('A conta desta mesa já foi fechada.');if(db.prepare('SELECT 1 FROM table_person_closures WHERE session_id=? AND customer_key=?').get(session.id,personKey(customer)))throw new Error('A conta deste cliente já foi finalizada.');const row=db.prepare("INSERT INTO orders(token,customer,phone,fulfillment,address,reference,payment,notes,period,status,items,subtotal,discount,delivery_fee,total,coupon,created_at,updated_at,payment_status,cash_change_for,cash_change_due,table_number,table_session_id) VALUES(? ,? ,'','table','','','Pagamento na mesa','',?,'preparing',?, ?,0,0,?,'',?,?,'pay_at_table',0,0,?,?)").run(randomBytes(18).toString('hex'),customer,itemPeriod,JSON.stringify([item]),item.lineTotal,item.lineTotal,stamp,stamp,number,session.id);id=Number(row.lastInsertRowid);if(input.print)db.prepare("INSERT INTO print_jobs(order_id,kind,status,created_at) VALUES(?,'pedido','pending',?)").run(id,stamp);event(id,'created',`Lançamento pelo painel da mesa ${number} para ${customer}; impressão ${input.print?'solicitada':'dispensada'}.`);db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');return fail(res,409,error.message);}if(input.print)queueMicrotask(processPrintQueue);return json(res,201,{id,printed:input.print});
    }
    const tableRemove=p.match(/^\/api\/admin\/tables\/orders\/(\d+)\/items\/(\d+)$/);
    const tableAssign=p.match(/^\/api\/admin\/tables\/orders\/(\d+)\/customer$/);
    if(req.method==='PATCH'&&tableAssign){const input=await body(req),id=Number(tableAssign[1]),customer=clean(input.customer).slice(0,80);if(customer.length<2||personKey(customer)==='administrador')return fail(res,400,'Informe o nome do cliente.');try{db.exec('BEGIN IMMEDIATE');const order=db.prepare("SELECT o.* FROM orders o JOIN table_sessions s ON s.id=o.table_session_id WHERE o.id=? AND o.fulfillment='table' AND s.status='open' AND o.table_payment_id IS NULL").get(id);if(!order||order.status==='cancelled'||personKey(order.customer)!=='administrador')throw new Error('Somente pedidos em aberto lançados como Administrador podem ser atribuídos.');if(db.prepare('SELECT 1 FROM table_person_closures WHERE session_id=? AND customer_key=?').get(order.table_session_id,personKey(customer)))throw new Error('A conta desse cliente já foi finalizada.');db.prepare('UPDATE orders SET customer=?,updated_at=? WHERE id=?').run(customer,now(),id);event(id,'table_customer_assigned',JSON.stringify({from:order.customer,to:customer}));db.exec('COMMIT');return json(res,200,{ok:true,customer});}catch(error){db.exec('ROLLBACK');return fail(res,409,error.message);}}
    if(req.method==='DELETE'&&tableRemove){const input=await body(req),id=Number(tableRemove[1]),index=Number(tableRemove[2]),qty=Number(input.qty);let change;try{db.exec('BEGIN IMMEDIATE');const order=db.prepare("SELECT o.* FROM orders o JOIN table_sessions s ON s.id=o.table_session_id WHERE o.id=? AND o.fulfillment='table' AND s.status='open' AND o.table_payment_id IS NULL").get(id);if(!order||order.status==='cancelled')throw new Error('Pedido não encontrado, já pago ou mesa fechada.');if(db.prepare('SELECT 1 FROM table_person_closures WHERE session_id=? AND customer_key=?').get(order.table_session_id,personKey(order.customer)))throw new Error('Reabra a conta da pessoa antes de alterar seus itens.');change=removeTableItem(order,index,qty);db.prepare('UPDATE orders SET items=?,subtotal=?,total=?,status=?,updated_at=? WHERE id=?').run(JSON.stringify(change.items),change.subtotal,change.total,change.status,now(),id);if(!change.items.length)db.prepare("UPDATE print_jobs SET status='cancelled',error='Pedido removido da conta antes da impressão.' WHERE order_id=? AND status IN ('pending','awaiting_printer')").run(id);event(id,'table_item_removed',JSON.stringify({name:change.removed.name,qty:change.removed.qty,lineTotal:change.removed.lineTotal}));db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');return fail(res,409,error.message);}return json(res,200,{ok:true,total:change.total,removed:change.removed});}
    const tablePrintLast=p.match(/^\/api\/admin\/tables\/sessions\/(\d+)\/print-last$/);
    if(req.method==='POST'&&tablePrintLast){const id=Number(tablePrintLast[1]),session=db.prepare("SELECT id FROM table_sessions WHERE id=? AND status='open'").get(id);if(!session)return fail(res,409,'A mesa não está em atendimento.');const order=db.prepare("SELECT id FROM orders WHERE table_session_id=? AND status<>'cancelled' ORDER BY id DESC LIMIT 1").get(id);if(!order)return fail(res,404,'Nenhum pedido para imprimir nesta mesa.');const prior=db.prepare("SELECT kind,status FROM print_jobs WHERE order_id=? AND kind IN ('pedido','reimpressao') ORDER BY id DESC LIMIT 1").get(order.id);if(prior&&['pending','awaiting_printer','printing'].includes(prior.status))return fail(res,409,'A última comanda já está na fila de impressão.');return json(res,201,{orderId:order.id,jobId:enqueuePrint(order.id,prior?'reimpressao':'pedido')});}
    const tableClose=p.match(/^\/api\/admin\/tables\/sessions\/(\d+)\/close$/);
    if(req.method==='POST'&&tableClose){const id=Number(tableClose[1]),stamp=now();const result=db.prepare("UPDATE table_sessions SET status='billing',closed_at=? WHERE id=? AND status='open' AND EXISTS(SELECT 1 FROM orders WHERE table_session_id=? AND status<>'cancelled')").run(stamp,id,id);if(!result.changes)return fail(res,409,'A mesa está vazia ou a conta já foi fechada.');db.prepare("INSERT INTO print_jobs(order_id,table_session_id,kind,status,created_at) VALUES(NULL,?,'conta_mesa','pending',?)").run(id,stamp);queueMicrotask(processPrintQueue);return json(res,200,{ok:true,sessionId:id});}
    const tableReopen=p.match(/^\/api\/admin\/tables\/sessions\/(\d+)\/reopen$/);
    if(req.method==='POST'&&tableReopen){const id=Number(tableReopen[1]);let session;try{db.exec('BEGIN IMMEDIATE');session=db.prepare("UPDATE table_sessions SET status='open',closed_at='' WHERE id=? AND status='billing' RETURNING id,table_number").get(id);if(!session)throw new Error('Somente contas fechadas e ainda não pagas podem ser reabertas.');db.prepare("UPDATE print_jobs SET status='cancelled',error='Conta reaberta antes do pagamento; uma nova via será emitida no próximo fechamento.' WHERE table_session_id=? AND kind IN ('conta_mesa','reimpressao_conta') AND status IN ('pending','awaiting_printer')").run(id);db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');return fail(res,409,error.message);}return json(res,200,{ok:true,sessionId:id,tableNumber:session.table_number});}
    const tablePay=p.match(/^\/api\/admin\/tables\/sessions\/(\d+)\/pay$/);
    if(req.method==='POST'&&tablePay){const b=await body(req),method=clean(b.method),id=Number(tablePay[1]);if(!['Dinheiro','Pix','Cartão'].includes(method))return fail(res,400,'Escolha Dinheiro, Pix ou Cartão.');try{db.exec('BEGIN IMMEDIATE');const session=db.prepare("SELECT * FROM table_sessions WHERE id=? AND status='billing'").get(id);const due=session?db.prepare("SELECT id,total FROM orders WHERE table_session_id=? AND status<>'cancelled' AND table_payment_id IS NULL").all(id):[];if(!due.length)throw new Error('Feche a conta antes de registrar o pagamento.');const split=db.prepare('SELECT 1 FROM table_person_payments WHERE session_id=? LIMIT 1').get(id);const payment=db.prepare('INSERT INTO table_person_payments(session_id,customer,amount,method,paid_at) VALUES(?,?,?,?,?)').run(id,session.responsible||'Mesa',due.reduce((n,o)=>n+o.total,0),method,now());for(const order of due)db.prepare('UPDATE orders SET table_payment_id=? WHERE id=?').run(Number(payment.lastInsertRowid),order.id);db.prepare("UPDATE table_sessions SET status='paid',paid_at=?,payment_method=? WHERE id=?").run(now(),split?'Dividido':method,id);db.exec('COMMIT');return json(res,200,{ok:true});}catch(error){db.exec('ROLLBACK');return fail(res,409,error.message);}}
    const personPay=p.match(/^\/api\/admin\/tables\/sessions\/(\d+)\/people\/pay$/);
    const personClose=p.match(/^\/api\/admin\/tables\/sessions\/(\d+)\/people\/close$/);
    if(req.method==='POST'&&personClose){const input=await body(req),id=Number(personClose[1]),key=personKey(input.name);try{db.exec('BEGIN IMMEDIATE');const session=db.prepare("SELECT id FROM table_sessions WHERE id=? AND status='open'").get(id);if(!session)throw new Error('Esta mesa não está em atendimento.');const due=db.prepare("SELECT customer FROM orders WHERE table_session_id=? AND status<>'cancelled' AND table_payment_id IS NULL").all(id).filter(order=>personKey(order.customer)===key);if(!due.length)throw new Error('Esse cliente não tem consumo pendente.');db.prepare('INSERT OR IGNORE INTO table_person_closures(session_id,customer_key,customer,closed_at) VALUES(?,?,?,?)').run(id,key,due[0].customer,now());db.exec('COMMIT');return json(res,200,{ok:true});}catch(error){db.exec('ROLLBACK');return fail(res,409,error.message);}}
    const personReopen=p.match(/^\/api\/admin\/tables\/sessions\/(\d+)\/people\/reopen$/);
    if(req.method==='POST'&&personReopen){const input=await body(req),id=Number(personReopen[1]),key=personKey(input.name);try{db.exec('BEGIN IMMEDIATE');const session=db.prepare("SELECT id FROM table_sessions WHERE id=? AND status='open'").get(id);if(!session)throw new Error('Esta mesa não está em atendimento.');const paid=db.prepare('SELECT 1 FROM table_person_payments WHERE session_id=? AND lower(trim(customer))=? LIMIT 1').get(id,key);if(paid)throw new Error('Uma conta já paga não pode ser reaberta.');const result=db.prepare('DELETE FROM table_person_closures WHERE session_id=? AND customer_key=?').run(id,key);if(!result.changes)throw new Error('A conta desta pessoa já está aberta.');db.exec('COMMIT');return json(res,200,{ok:true});}catch(error){db.exec('ROLLBACK');return fail(res,409,error.message);}}
    if(req.method==='POST'&&personPay){const b=await body(req),method=clean(b.method),key=personKey(b.name),id=Number(personPay[1]);if(!['Dinheiro','Pix','Cartão'].includes(method))return fail(res,400,'Escolha Dinheiro, Pix ou Cartão.');try{db.exec('BEGIN IMMEDIATE');const session=db.prepare("SELECT * FROM table_sessions WHERE id=? AND status IN ('open','billing')").get(id);if(!session||session.status==='open'&&!db.prepare('SELECT 1 FROM table_person_closures WHERE session_id=? AND customer_key=?').get(id,key))throw new Error('Finalize a conta desta pessoa antes de registrar o pagamento.');const due=db.prepare("SELECT id,customer,total FROM orders WHERE table_session_id=? AND status<>'cancelled' AND table_payment_id IS NULL").all(id).filter(order=>personKey(order.customer)===key);if(!due.length)throw new Error('Este cliente não possui saldo pendente.');const amount=due.reduce((n,o)=>n+o.total,0),split=!!db.prepare('SELECT 1 FROM table_person_payments WHERE session_id=? LIMIT 1').get(id);const payment=db.prepare('INSERT INTO table_person_payments(session_id,customer,amount,method,paid_at) VALUES(?,?,?,?,?)').run(id,due[0].customer,amount,method,now());for(const order of due)db.prepare('UPDATE orders SET table_payment_id=? WHERE id=?').run(Number(payment.lastInsertRowid),order.id);const remaining=db.prepare("SELECT 1 FROM orders WHERE table_session_id=? AND status<>'cancelled' AND table_payment_id IS NULL LIMIT 1").get(id);if(!remaining)db.prepare("UPDATE table_sessions SET status='paid',paid_at=?,payment_method=? WHERE id=?").run(now(),split?'Dividido':method,id);db.exec('COMMIT');return json(res,200,{ok:true,amount,tablePaid:!remaining});}catch(error){db.exec('ROLLBACK');return fail(res,409,error.message);}}
    const personPrint=p.match(/^\/api\/admin\/tables\/sessions\/(\d+)\/people\/print$/);
    if(req.method==='POST'&&personPrint){const b=await body(req),session=db.prepare('SELECT * FROM table_sessions WHERE id=?').get(Number(personPrint[1]));if(!session)return fail(res,404,'Conta da mesa não encontrada.');const orders=tableOrders(session.id),legacyPaid=session.status==='paid'&&!orders.some(order=>order.table_payment_id),person=tableAccountSummary(orders,legacyPaid).people.find(item=>item.key===personKey(b.name));if(!person)return fail(res,404,'Cliente não encontrado nesta mesa.');const paid=b.paid===true,orderIds=paid?person.orderIds.filter(id=>!person.dueOrderIds.includes(id)):person.dueOrderIds;if(!orderIds.length)return fail(res,409,'Não há itens nesta conta individual para imprimir.');const payment=paid&&!legacyPaid?db.prepare('SELECT method FROM table_person_payments WHERE id=(SELECT table_payment_id FROM orders WHERE id=?)').get(orderIds[0]):null;const snapshot=JSON.stringify({customer:person.name,orderIds,paidMethod:legacyPaid?session.payment_method:payment?.method||''});const job=db.prepare("INSERT INTO print_jobs(order_id,table_session_id,kind,status,created_at,bill_snapshot) VALUES(NULL,?,'conta_individual','pending',?,?)").run(session.id,now(),snapshot);queueMicrotask(processPrintQueue);return json(res,201,{jobId:Number(job.lastInsertRowid)});}
    const tableReprint=p.match(/^\/api\/admin\/tables\/sessions\/(\d+)\/reprint$/);
    if(req.method==='POST'&&tableReprint){const id=Number(tableReprint[1]),session=db.prepare('SELECT status FROM table_sessions WHERE id=?').get(id);if(!session||session.status==='open')return fail(res,409,'Feche a conta antes de reimprimir.');const job=db.prepare("INSERT INTO print_jobs(order_id,table_session_id,kind,status,created_at) VALUES(NULL,?,'reimpressao_conta','pending',?)").run(id,now());queueMicrotask(processPrintQueue);return json(res,201,{jobId:Number(job.lastInsertRowid)});}
    if(req.method==='GET'&&p==='/api/admin/dashboard/live'){
      const view=clean(url.searchParams.get('view'));
      if(!['overview','orders_online','orders_in_person','orders_archive','tables','printing','products','combos','schedule','revenue','coupons','reports','payments','fiscal'].includes(view))return fail(res,400,'Seção inválida.');
      const today=localStamp().date,groups=liveOrderGroups(today,view==='orders_archive');
      const accepted=groups.todayFinancialOrders.filter(o=>!['cancelled','awaiting_payment'].includes(o.status));
      const revenue=accepted.reduce((sum,o)=>sum+o.total,0);
      const tableCounts=db.prepare("SELECT COUNT(*) AS occupied, COALESCE(SUM(CASE WHEN status='billing' THEN 1 ELSE 0 END),0) AS billing FROM table_sessions WHERE status IN ('open','billing')").get();
      const live={todayOrders:groups.todayOrders,occupiedTableCount:tableCounts.occupied,billingTableCount:tableCounts.billing,metrics:{todayOrders:accepted.length,revenue,average:accepted.length?Math.round(revenue/accepted.length):0,active:groups.todayOrders.filter(o=>!['delivered','cancelled'].includes(o.status)).length},localDate:today};
      if(view==='orders_archive')live.archiveOrders=groups.archiveOrders;
      if(['orders_in_person','tables'].includes(view))live.tables=tableDashboard(req);
      if(['printing','tables'].includes(view))live.jobs=db.prepare('SELECT j.*,o.customer,ts.table_number FROM print_jobs j LEFT JOIN orders o ON o.id=j.order_id LEFT JOIN table_sessions ts ON ts.id=j.table_session_id ORDER BY j.id DESC LIMIT 80').all();
      if(view==='tables')live.tableHistory=tableHistory();
      if(['reports','payments'].includes(view))live.orders=latestOrders();
      if(view==='payments'){live.tableHistory=tableHistory();live.payment={infinitePayConfigured:infinitePayReady(allSettings().infinitePayHandle)};}
      if(['overview','printing','tables'].includes(view)){
        const jobs=live.jobs||db.prepare('SELECT status FROM print_jobs ORDER BY id DESC LIMIT 80').all();
        live.metrics.printErrors=jobs.filter(job=>job.status==='error').length;
      }
      const service=currentService();live.period=service.period;live.localTime=service.localTime;live.nextTransitionMs=service.nextTransitionMs;live.nextOpeningMs=service.nextOpeningMs;
      return json(res,200,live);
    }
    if(req.method==='GET'&&p==='/api/admin/dashboard'){
      const today=localStamp().date,{orders,todayOrders,archiveOrders,todayFinancialOrders}=dashboardOrderGroups(today);const accepted=todayFinancialOrders.filter(o=>!['cancelled','awaiting_payment'].includes(o.status));const revenue=accepted.reduce((n,o)=>n+o.total,0);const count=accepted.length;const jobs=db.prepare('SELECT j.*,o.customer,ts.table_number FROM print_jobs j LEFT JOIN orders o ON o.id=j.order_id LEFT JOIN table_sessions ts ON ts.id=j.table_session_id ORDER BY j.id DESC LIMIT 80').all();const service=currentService();const settings=allSettings();return json(res,200,{orders,todayOrders,archiveOrders,products:catalogOut(db.prepare('SELECT * FROM products ORDER BY active DESC,period,category,id').all()),settings,specialDates:specialDates(),calendar:calendarDays(Number(today.slice(0,4)),Number(today.slice(5,7)),settings,specialDates()),payment:{infinitePayConfigured:infinitePayReady(settings.infinitePayHandle)},appDownloadAvailable:fs.existsSync(appInstaller),coupons:db.prepare('SELECT * FROM coupons ORDER BY code').all(),jobs,tables:tableDashboard(req),tableHistory:tableHistory(),metrics:{todayOrders:count,revenue,average:count?Math.round(revenue/count):0,active:todayOrders.filter(o=>!['delivered','cancelled'].includes(o.status)).length,printErrors:jobs.filter(j=>j.status==='error').length},period:service.period,localTime:service.localTime,localDate:service.localDate,nextTransitionMs:service.nextTransitionMs,nextOpeningMs:service.nextOpeningMs});
    }
    if(req.method==='GET'&&p==='/api/admin/calendar'){
      const ym=url.searchParams.get('month')||localStamp().date.slice(0,7);
      if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym))return fail(res,400,'Mês inválido.');
      return json(res,200,{month:ym,days:calendarDays(Number(ym.slice(0,4)),Number(ym.slice(5,7)),allSettings(),specialDates()),specialDates:specialDates()});
    }
    if(req.method==='PUT'&&p==='/api/admin/calendar'){
      const b=await body(req),date=clean(b.date),name=clean(b.name),kind=clean(b.kind);
      if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(Date.parse(date+'T12:00:00Z'))||new Date(date+'T12:00:00Z').toISOString().slice(0,10)!==date||!['holiday','regular','open','breakfast','dinner','closed'].includes(kind)||name.length<2)return fail(res,400,'Data, nome ou tipo inválido.');
      db.prepare('INSERT INTO special_dates(date,name,kind) VALUES(?,?,?) ON CONFLICT(date) DO UPDATE SET name=excluded.name,kind=excluded.kind').run(date,name.slice(0,90),kind);
      return json(res,200,{ok:true});
    }
    if(req.method==='DELETE'&&p==='/api/admin/calendar'){
      const date=url.searchParams.get('date');if(!/^\d{4}-\d{2}-\d{2}$/.test(date||''))return fail(res,400,'Data inválida.');
      db.prepare('DELETE FROM special_dates WHERE date=?').run(date);return json(res,200,{ok:true});
    }
    if(req.method==='PUT'&&p==='/api/admin/time-blocks'){
      const input=await body(req);let blocks;
      try{blocks=addTimeBlock(allSettings().timeBlocks,input,randomBytes(8).toString('hex'));}catch(error){return fail(res,400,error.message);}
      db.prepare("INSERT INTO settings(key,value) VALUES('timeBlocks',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(blocks);
      return json(res,200,{timeBlocks:JSON.parse(blocks)});
    }
    if(req.method==='DELETE'&&p==='/api/admin/time-blocks'){
      let blocks;try{blocks=removeTimeBlock(allSettings().timeBlocks,url.searchParams.get('id')||'');}catch(error){return fail(res,404,error.message);}
      db.prepare("INSERT INTO settings(key,value) VALUES('timeBlocks',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(blocks);
      return json(res,200,{timeBlocks:JSON.parse(blocks)});
    }
    const hideOrderPath=p.match(/^\/api\/admin\/orders\/(\d+)$/);
    if(req.method==='DELETE'&&hideOrderPath){const id=Number(hideOrderPath[1]);const hidden=db.prepare("UPDATE orders SET panel_hidden_at=? WHERE id=? AND COALESCE(panel_hidden_at,'')='' RETURNING id").get(now(),id);if(!hidden)return fail(res,404,'Pedido não encontrado nas listas.');event(id,'panel_hidden','Pedido removido das listas administrativas; registro financeiro preservado.');return json(res,200,{ok:true,id});}
    const statusRoute=p.match(/^\/api\/admin\/orders\/(\d+)\/status$/);
    if(req.method==='PATCH'&&statusRoute){const b=await body(req),status=clean(b.status);if(!['preparing','ready','on_the_way','delivered','cancelled'].includes(status))return fail(res,400,'Status inválido.');const id=Number(statusRoute[1]);const o=db.prepare('SELECT * FROM orders WHERE id=?').get(id);if(!o)return fail(res,404,'Pedido não encontrado.');if(['InfinitePay','InfinitePay Demo'].includes(o.payment)&&!['paid','demo_paid'].includes(o.payment_status)&&status!=='cancelled')return fail(res,409,'Aguarde a confirmação do pagamento.');if(status===o.status)return json(res,200,{ok:true});const next={received:['preparing'],preparing:[o.fulfillment==='delivery'?'on_the_way':'ready'],ready:['delivered']};if(status!=='cancelled'&&!next[o.status]?.includes(status))return fail(res,409,'Conclua a etapa atual antes de avançar o pedido.');if(status==='cancelled'&&['delivered','cancelled'].includes(o.status))return fail(res,409,'Este pedido já foi finalizado.');const stamp=now();db.prepare('UPDATE orders SET status=?,dispatched_at=?,updated_at=? WHERE id=?').run(status,status==='on_the_way'?stamp:o.dispatched_at||'',stamp,id);event(id,'status',status);return json(res,200,{ok:true});}
    const reprint=p.match(/^\/api\/admin\/orders\/(\d+)\/reprint$/);
    if(req.method==='POST'&&reprint){const id=Number(reprint[1]);const o=db.prepare('SELECT payment,payment_status FROM orders WHERE id=?').get(id);if(!o)return fail(res,404,'Pedido não encontrado.');if(['InfinitePay','InfinitePay Demo'].includes(o.payment)&&!['paid','demo_paid'].includes(o.payment_status))return fail(res,409,'Aguarde a confirmação do pagamento antes de imprimir.');return json(res,201,{jobId:enqueuePrint(id,'reimpressao')});}
    const receipt=p.match(/^\/api\/admin\/orders\/(\d+)\/receipt$/);
    if(req.method==='GET'&&receipt){const o=orderOut(db.prepare('SELECT * FROM orders WHERE id=?').get(Number(receipt[1])),true);if(!o)return fail(res,404,'Pedido não encontrado.');const r=buildReceipt(o,url.searchParams.get('width')||allSettings().receiptWidth,'Visualização');return url.searchParams.get('format')==='json'?json(res,200,r):text(res,200,receiptText(r));}
    if(req.method==='GET'&&p==='/api/admin/receipt/sample'){const order=sampleOrder(),r=buildReceipt(order,url.searchParams.get('width')||allSettings().receiptWidth,'Exemplo de impressão');return json(res,200,{...r,sampleAt:order.created_at});}
    if(req.method==='POST'&&p==='/api/admin/prints/test'){
      const b=await body(req),width=clean(b.width),sampleAt=clean(b.sampleAt),stamp=Date.parse(sampleAt);
      if(!['58','80'].includes(width)||!Number.isFinite(stamp)||Math.abs(Date.now()-stamp)>86_400_000)return fail(res,400,'Atualize a prévia da comanda e escolha uma largura válida.');
      const result=db.prepare("INSERT INTO print_jobs(order_id,kind,status,receipt_width,sample_at,created_at) VALUES(0,'teste','pending',?,?,?)").run(width,new Date(stamp).toISOString(),now());
      queueMicrotask(processPrintQueue);
      return json(res,201,{jobId:Number(result.lastInsertRowid),status:'pending'});
    }
    if(req.method==='GET'&&p==='/api/admin/export'){const csv=exportCsv();res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="yume-pedidos.csv"'});return res.end(csv);}
    if(req.method==='GET'&&p==='/api/admin/printers'){
      if(process.platform!=='win32')return json(res,200,{printers:[]});
      const tmp=path.join(dataDir,'list-printers.ps1');fs.writeFileSync(tmp,'Add-Type -AssemblyName System.Drawing; [System.Drawing.Printing.PrinterSettings]::InstalledPrinters | Sort-Object -Unique | ConvertTo-Json -Compress','utf8');const result=await new Promise(resolve=>{const c=spawn('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',tmp],{windowsHide:true});let out='',err='';c.stdout.on('data',b=>out+=b);c.stderr.on('data',b=>err+=b);c.on('close',code=>resolve({code,out,err}));c.on('error',e=>resolve({code:1,out:'',err:e.message}));});if(result.code!==0)return json(res,200,{printers:[],error:result.err.trim()});let names=[];try{const value=JSON.parse(result.out.trim());names=Array.isArray(value)?value:[value];}catch{}return json(res,200,{printers:names});
    }
    if(req.method==='PUT'&&p==='/api/admin/settings'){
      const b=await body(req),allow=['breakfastStart','breakfastEnd','holidayBreakfastStart','holidayBreakfastEnd','dinnerStart','dinnerEnd','periodOverride','deliveryFeeNear','deliveryFeeMiddle','deliveryFeeFar','estimatedMinutes','openOrders','banner','printMode','printerName','receiptWidth','infinitePayHandle','menuCategoryOrder','whatsappPickupTemplate','whatsappDeliveryTemplate'];
      const proposed={...allSettings()};
      for(const k of allow){if(!(k in b))continue;const v=clean(b[k]);
        if((k.endsWith('Start')||k.endsWith('End'))&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(v))return fail(res,400,'Horário inválido.');
        if(k==='periodOverride'&&!['auto','breakfast','dinner','closed'].includes(v))return fail(res,400,'Período inválido.');
        if(k==='printMode'&&!['simulation','windows','browser'].includes(v))return fail(res,400,'Modo de impressão inválido.');
        if(k==='receiptWidth'&&!['58','80'].includes(v))return fail(res,400,'Largura inválida.');
        if(k==='infinitePayHandle'&&!/^[a-z0-9][a-z0-9._-]{2,79}$/i.test(v.replace(/^\$/,'')))return fail(res,400,'InfiniteTag inválida.');
        if(k==='menuCategoryOrder'&&!validCategoryOrder(v,db.prepare('SELECT DISTINCT category FROM products').all().map(row=>row.category)))return fail(res,400,'Atualize o painel e confira as categorias antes de salvar a ordem.');
        if(k.startsWith('whatsapp')&&(!v||v.length>800))return fail(res,400,'A mensagem do WhatsApp deve ter entre 1 e 800 caracteres.');
        if(['deliveryFeeNear','deliveryFeeMiddle','deliveryFeeFar','estimatedMinutes'].includes(k)&&(!/^\d+$/.test(v)||Number(v)>100000))return fail(res,400,'Valor inválido.');
        proposed[k]=k==='infinitePayHandle'?v.replace(/^\$/,''):v;
      }
      if(!(proposed.breakfastStart<proposed.breakfastEnd&&proposed.holidayBreakfastStart<proposed.holidayBreakfastEnd&&proposed.dinnerStart<proposed.dinnerEnd&&proposed.breakfastEnd<=proposed.dinnerStart&&proposed.holidayBreakfastEnd<=proposed.dinnerStart))return fail(res,400,'Os horários devem estar em ordem, sem sobreposição.');
      db.exec('BEGIN');try{for(const k of allow)if(k in b)putSetting.run(k,proposed[k]);db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');throw error;}
      queueMicrotask(processPrintQueue);return json(res,200,{settings:allSettings()});
    }
    if(req.method==='PUT'&&p==='/api/admin/combos'){
      const b=await body(req),id=Number(b.id)||0,ingredients=db.prepare("SELECT * FROM products WHERE combo_items='[]'").all();
      let combo;try{combo=validateComboInput(b,ingredients);}catch(error){return fail(res,400,error.message);}
      const values=[combo.name,combo.description,combo.price,'Combos promocionais',combo.period,combo.image,'Oferta da casa',b.popular?1:0,b.active?1:0,'[]',combo.images,0,JSON.stringify(combo.items)];
      if(id){const r=db.prepare("UPDATE products SET name=?,description=?,price=?,category=?,period=?,image=?,badge=?,popular=?,active=?,extras=?,images=?,quote_only=?,combo_items=? WHERE id=? AND combo_items<>'[]'").run(...values,id);return r.changes?json(res,200,{id,originalPrice:combo.originalPrice}):fail(res,404,'Combo não encontrado.');}
      const r=db.prepare('INSERT INTO products(name,description,price,category,period,image,badge,popular,active,extras,images,quote_only,combo_items) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run(...values);
      return json(res,201,{id:Number(r.lastInsertRowid),originalPrice:combo.originalPrice});
    }
    if(req.method==='PUT'&&p==='/api/admin/products'){
      const b=await body(req),id=Number(b.id),price=Number(b.price);
      if(!clean(b.name)||!Number.isInteger(price)||price<0||!['breakfast','dinner','both'].includes(b.period))return fail(res,400,'Produto inválido.');
      if(b.extras!==undefined&&!Array.isArray(b.extras))return fail(res,400,'Opções do produto inválidas.');
      const rawExtras=b.extras||[];
      if(rawExtras.length>30||rawExtras.some(extra=>!extra||!clean(extra.id)||!clean(extra.name)||!Number.isInteger(Number(extra.price))||Number(extra.price)<0||Number(extra.price)>100000))return fail(res,400,'Opções do produto inválidas.');
      const extras=rawExtras.map(extra=>({id:clean(extra.id).slice(0,50),name:clean(extra.name).slice(0,80),price:Number(extra.price),...(clean(extra.requiredGroup)?{requiredGroup:clean(extra.requiredGroup).slice(0,60)}:{})}));
      if(new Set(extras.map(extra=>extra.id)).size!==extras.length)return fail(res,400,'Cada opção precisa ter um código diferente.');
      const groups=[...new Set(extras.map(extra=>extra.requiredGroup).filter(Boolean))];
      if(groups.some(group=>extras.filter(extra=>extra.requiredGroup===group).length<2))return fail(res,400,'Cada escolha obrigatória precisa de pelo menos duas opções.');
      let image,images;try{({image,images}=validateProductPhotos(b));}catch(error){return fail(res,400,error.message);}
      const values=[clean(b.name).slice(0,100),clean(b.description).slice(0,350),price,clean(b.category).slice(0,60),b.period,image,clean(b.badge).slice(0,50),b.popular?1:0,b.active?1:0,JSON.stringify(extras),JSON.stringify(images),b.quoteOnly?1:0];
      if(id){const r=db.prepare("UPDATE products SET name=?,description=?,price=?,category=?,period=?,image=?,badge=?,popular=?,active=?,extras=?,images=?,quote_only=? WHERE id=? AND combo_items='[]'").run(...values,id);return r.changes?json(res,200,{id}):fail(res,404,'Produto não encontrado.');}
      const r=db.prepare('INSERT INTO products (name,description,price,category,period,image,badge,popular,active,extras,images,quote_only) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(...values);return json(res,201,{id:Number(r.lastInsertRowid)});
    }
    const productPath=p.match(/^\/api\/admin\/products\/(\d+)$/);
    if(req.method==='PATCH'&&productPath){const b=await body(req);if(typeof b.active!=='boolean')return fail(res,400,'Informe se o produto está ativo.');const r=db.prepare('UPDATE products SET active=? WHERE id=?').run(b.active?1:0,Number(productPath[1]));return r.changes?json(res,200,{id:Number(productPath[1]),active:b.active}):fail(res,404,'Produto não encontrado.');}
    if(req.method==='DELETE'&&productPath){const r=db.prepare('DELETE FROM products WHERE id=?').run(Number(productPath[1]));return r.changes?json(res,200,{deleted:true,id:Number(productPath[1])}):fail(res,404,'Produto não encontrado.');}
    if(req.method==='PUT'&&p==='/api/admin/coupons'){const b=await body(req),code=clean(b.code).toUpperCase(),percent=Number(b.percent);if(!/^[A-Z0-9]{3,16}$/.test(code)||!Number.isInteger(percent)||percent<1||percent>50)return fail(res,400,'Cupom inválido.');db.prepare('INSERT INTO coupons(code,percent,active) VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET percent=excluded.percent,active=excluded.active').run(code,percent,b.active?1:0);return json(res,200,{ok:true});}
    if(req.method==='POST'&&p==='/api/admin/prints/claim'){
      const input=await body(req),width=clean(input.width);
      if(allSettings().printMode!=='browser')return fail(res,409,'Ative o modo de impressão pelo site no painel.');
      if(!['58','80'].includes(width))return fail(res,400,'Escolha papel de 58 ou 80 mm.');
      const job=db.prepare("UPDATE print_jobs SET status='printing',attempts=attempts+1,printer='Estação web',claimed_at=?,error='' WHERE id=(SELECT id FROM print_jobs WHERE status IN ('pending','awaiting_printer') ORDER BY id LIMIT 1) RETURNING *").get(now());
      if(!job)return json(res,200,{job:null});
      const isTest=job.kind==='teste',isBill=['conta_mesa','reimpressao_conta','conta_individual'].includes(job.kind);
      const source=isTest?sampleOrder(job.sample_at):isBill?db.prepare('SELECT * FROM table_sessions WHERE id=?').get(job.table_session_id):orderOut(db.prepare('SELECT * FROM orders WHERE id=?').get(job.order_id),true);
      if(!source){db.prepare("UPDATE print_jobs SET status='error',error='Pedido ou conta não encontrado.' WHERE id=?").run(job.id);return fail(res,404,'Pedido ou conta não encontrado.');}
      if(isBill&&source.status==='open'&&job.kind!=='conta_individual'){db.prepare("UPDATE print_jobs SET status='cancelled',error='Conta reaberta antes do pagamento.' WHERE id=?").run(job.id);return json(res,200,{job:null});}
      const receipt=job.kind==='conta_individual'?personBill(source,JSON.parse(job.bill_snapshot||'{}'),width):isBill?tableBill(source,width):buildReceipt(source,isTest?job.receipt_width:width,isTest?'Exemplo de impressão':job.kind==='reimpressao'?'Reimpressão':'Primeira via');
      return json(res,200,{job,receipt});
    }
    const complete=p.match(/^\/api\/admin\/prints\/(\d+)\/complete$/);
    if(req.method==='POST'&&complete){
      const input=await body(req),status=input.success===true?'printed':input.printerUnavailable===true?'awaiting_printer':'error';
      const job=db.prepare("UPDATE print_jobs SET status=?,error=?,printed_at=? WHERE id=? AND status='printing' AND printer='Estação web' RETURNING order_id,kind").get(status,status==='printed'?'':clean(input.error).slice(0,500),status==='printed'?now():'',Number(complete[1]));
      if(!job)return fail(res,409,'Esta comanda não está em impressão. Confira a fila.');
      if(job.order_id&&job.kind!=='teste')event(job.order_id,status==='printed'?'printed':status==='error'?'print_error':'printer_unavailable',status==='printed'?'Estação web':clean(input.error).slice(0,200));
      return json(res,200,{ok:true,status});
    }
    const retry=p.match(/^\/api\/admin\/prints\/(\d+)\/retry$/);if(req.method==='POST'&&retry){const j=db.prepare('SELECT * FROM print_jobs WHERE id=?').get(Number(retry[1]));if(!j)return fail(res,404,'Impressão não encontrada.');db.prepare("UPDATE print_jobs SET status='pending',attempts=0,error='' WHERE id=?").run(j.id);queueMicrotask(processPrintQueue);return json(res,200,{ok:true});}
    return fail(res,404,'Rota não encontrada.');
  }
  if(req.method==='GET'&&p==='/pagamento-demo')return serveFile(res,'payment-demo.html');
  if(req.method==='GET'&&p==='/download-app'){
    try { const stat=fs.statSync(appInstaller);res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':stat.size,'Content-Disposition':'attachment; filename="Yume-Estacao-Instalador.exe"','Cache-Control':'no-store'});return fs.createReadStream(appInstaller).pipe(res); }
    catch { return fail(res,404,'Instalador ainda não empacotado.'); }
  }
  if(req.method==='GET'&&(p==='/cardapio-02'||p==='/cardapio-02/')){res.writeHead(302,{Location:`/cardapio${url.search}`});return res.end();}
  if(req.method==='GET'&&p==='/admin.html'){res.writeHead(302,{Location:'/admin','Cache-Control':'no-store'});return res.end();}
  if(req.method==='GET'&&(p==='/'||p==='/admin'||p==='/admin/'||p==='/estacao-web'||p==='/estacao-web/'||p==='/cardapio'||p==='/cardapio/'||p==='/pagamento/retorno'))return serveFile(res,p.startsWith('/admin')?(signedIn(req)?'admin.html':'admin-login.html'):p.startsWith('/estacao-web')?'web-station.html':p==='/pagamento/retorno'?'payment-return.html':p==='/'?'index.html':'menu.html');
  if(req.method==='GET'&&p.startsWith('/assets/'))return serveFile(res,p.slice(1));
  if(req.method==='GET'&&['/style.css','/web-station.css','/payment-return.css','/app.js','/admin.js','/admin-login.js','/web-station.js','/usb-receipt.js','/payment-demo.js','/payment-return.js','/manifest.webmanifest','/admin-manifest.webmanifest','/sw.js','/gsap.min.js','/icon.svg','/favicon.ico','/apple-touch-icon.png'].includes(p))return serveFile(res,p.slice(1));
  return fail(res,404,'Página não encontrada.');
}
const server=http.createServer((req,res)=>{handle(req,res).catch(e=>{console.error(e);if(!res.headersSent)fail(res,500,e instanceof SyntaxError?'JSON inválido.':'Erro interno.');});});
server.listen(port,'127.0.0.1',()=>console.log(`Yume demo: http://localhost:${port}`));
