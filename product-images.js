export const MAX_PRODUCT_IMAGE_BYTES=600_000;
export const productImagePath=id=>`/api/images/${id}`;
export const validProductImagePath=value=>typeof value==='string'&&(/^\/assets\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:png|jpe?g|webp)$/i.test(value)||/^\/api\/images\/[a-f0-9]{32}$/.test(value));

export function parseProductImage(dataUrl){
  const match=/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(dataUrl||''));
  if(!match)throw new Error('Envie uma imagem JPEG, PNG ou WebP.');
  const bytes=Buffer.from(match[2],'base64');
  if(bytes.length<12||bytes.length>MAX_PRODUCT_IMAGE_BYTES)throw new Error('A imagem deve ter até 600 KB.');
  const type=match[1];
  const valid=type==='jpeg'?bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff:
    type==='png'?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):
    bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';
  if(!valid)throw new Error('O arquivo não corresponde ao tipo de imagem informado.');
  return {mime:`image/${type}`,base64:bytes.toString('base64')};
}

export function validateProductPhotos(input){
  const image=String(input.image||'').trim();
  const images=Array.isArray(input.images)?input.images.map(value=>String(value||'').trim()).filter(Boolean):[];
  if(!validProductImagePath(image)||images.length>5||images.some(value=>!validProductImagePath(value)))throw new Error('Escolha até cinco fotos válidas para o produto.');
  return {image,images:[image,...images.filter(value=>value!==image)].slice(0,5)};
}
