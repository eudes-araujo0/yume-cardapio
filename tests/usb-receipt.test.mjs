import assert from 'node:assert/strict';
import { rasterStrips } from '../public/usb-receipt.js';

const width = 9, height = 3;
const pixels = new Uint8ClampedArray(width * height * 4).fill(255);
for (const [x, y] of [[0, 0], [8, 0], [7, 2]]) {
  const position = (y * width + x) * 4;
  pixels[position] = pixels[position + 1] = pixels[position + 2] = 0;
}
const [first, second] = rasterStrips(pixels, width, height, 2);
assert.deepEqual([...first.slice(0, 8)], [29, 118, 48, 0, 2, 0, 2, 0]);
assert.deepEqual([...first.slice(8)], [128, 128, 0, 0]);
assert.deepEqual([...second.slice(0, 8)], [29, 118, 48, 0, 2, 0, 1, 0]);
assert.deepEqual([...second.slice(8)], [1, 0]);
assert.throws(() => rasterStrips(pixels, width, height + 1), /incompleta/);
console.log('ESC/POS raster: largura, bits e faixas OK');
