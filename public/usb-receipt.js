// ESC/POS raster rows. Small strips keep USB transfers manageable on thermal printers.
export function rasterStrips(imageData, width, height, rowsPerStrip = 64) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 8 || width > 2048 || height < 1 || height > 20000) throw new Error('Tamanho de comanda inválido.');
  if (!Number.isInteger(rowsPerStrip) || rowsPerStrip < 1 || rowsPerStrip > 255) throw new Error('Faixa de impressão inválida.');
  if (!imageData || imageData.length !== width * height * 4) throw new Error('Imagem da comanda incompleta.');
  const bytesPerRow = Math.ceil(width / 8);
  const strips = [];
  for (let top = 0; top < height; top += rowsPerStrip) {
    const rows = Math.min(rowsPerStrip, height - top);
    const data = new Uint8Array(8 + bytesPerRow * rows);
    data.set([29, 118, 48, 0, bytesPerRow & 255, bytesPerRow >> 8, rows & 255, rows >> 8]);
    for (let y = 0; y < rows; y++) for (let x = 0; x < width; x++) {
      const pixel = ((top + y) * width + x) * 4;
      const gray = (imageData[pixel] * 299 + imageData[pixel + 1] * 587 + imageData[pixel + 2] * 114) / 1000;
      if (imageData[pixel + 3] > 64 && gray < 180) data[8 + y * bytesPerRow + (x >> 3)] |= 128 >> (x & 7);
    }
    strips.push(data);
  }
  return strips;
}

export async function receiptCanvas(receipt, logoUrl = '/assets/logo-horizontal.png') {
  const width = Number(receipt.width) === 58 ? 384 : 576;
  const margin = width === 384 ? 17 : 20;
  const fontSize = width === 384 ? 18 : 20;
  const lineHeight = width === 384 ? 25 : 28;
  const lines = receipt.lines.slice(Math.max(0, receipt.lines.findIndex(line => line.text === 'COMANDA DE PRODUÇÃO' || line.text === 'CONTA DE CONSUMO · NÃO FISCAL')));
  const logo = new Image();
  logo.src = logoUrl;
  try { await logo.decode(); } catch { /* The textual brand remains available if the image fails. */ }
  const hasLogo = logo.naturalWidth > 0;
  const logoHeight = hasLogo ? Math.min(110, Math.round(logo.naturalHeight * Math.min((width - margin * 2) / logo.naturalWidth, 110 / logo.naturalHeight))) : 42;
  const lineSizes = lines.map(line => line.style === 'order' ? 43 : line.style === 'total' ? 39 : lineHeight);
  const height = margin + logoHeight + 15 + lineSizes.reduce((sum, value) => sum + value, 0) + 65;
  if (height > 20000) throw new Error('Comanda extensa demais para enviar por USB. Revise este trabalho na fila.');
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#000';
  if (hasLogo) {
    const logoWidth = Math.min(width - margin * 2, Math.round(logo.naturalWidth * logoHeight / logo.naturalHeight));
    ctx.drawImage(logo, (width - logoWidth) / 2, margin, logoWidth, logoHeight);
  } else {
    ctx.font = 'bold 34px Arial, sans-serif'; ctx.fillText('YUME', margin, margin + 34);
  }
  let top = margin + logoHeight + 15;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const style = line.style || 'body';
    const size = lineSizes[i];
    if (style === 'total') { ctx.fillRect(margin, top + 2, width - margin * 2, 2); top += 7; }
    if (style === 'order') ctx.font = 'bold 31px Arial, sans-serif';
    else if (style === 'subtitle' || style === 'footer') ctx.font = `bold ${fontSize - 3}px "Courier New", monospace`;
    else ctx.font = `${['tag', 'section', 'item', 'note', 'summary', 'total'].includes(style) ? 'bold ' : ''}${fontSize}px "Courier New", monospace`;
    ctx.fillStyle = '#000';
    let x = margin;
    if (style === 'footer') x = Math.max(margin, (width - ctx.measureText(line.text).width) / 2);
    ctx.fillText(line.text || ' ', x, top + size - 5, width - margin * 2);
    top += size;
  }
  return canvas;
}
