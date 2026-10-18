import { writeFileSync } from 'node:fs';

const size = 64;
const pixels = Buffer.alloc(size * size * 4);
function put(x, y, r, g, b, a = 255) {
  if (x < 0 || x >= size || y < 0 || y >= size) return;
  const offset = (y * size + x) * 4;
  pixels.set([r, g, b, a], offset);
}
for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
  const edge = Math.min(x, y, size - 1 - x, size - 1 - y);
  if (edge < 10 && x + y < 10 || edge < 10 && x + (size - 1 - y) < 10 ||
      edge < 10 && (size - 1 - x) + y < 10 || edge < 10 && (size - 1 - x) + (size - 1 - y) < 10) continue;
  const border = edge < 3 || x + y < 17 || x + (size - 1 - y) < 17 ||
    (size - 1 - x) + y < 17 || (size - 1 - x) + (size - 1 - y) < 17;
  put(x, y, ...(border ? [255, 176, 32] : [23 + Math.floor(y / 16), 26 + Math.floor(y / 16), 30 + Math.floor(y / 16)]));
}
const amber = [255, 176, 32];
for (let y = 16; y < 23; y++) for (let x = 23; x < 43; x++) put(x, y, ...amber);
for (let y = 22; y < 31; y++) for (let x = 18; x < 25; x++) put(x, y, ...amber);
for (let y = 29; y < 36; y++) for (let x = 23; x < 41; x++) put(x, y, ...amber);
for (let y = 35; y < 43; y++) for (let x = 40; x < 47; x++) put(x, y, ...amber);
for (let y = 42; y < 49; y++) for (let x = 22; x < 42; x++) put(x, y, ...amber);

const pixelBytes = size * size * 4;
const maskStride = Math.ceil(size / 32) * 4;
const dib = Buffer.alloc(40 + pixelBytes + size * maskStride);
dib.writeUInt32LE(40, 0);
dib.writeInt32LE(size, 4);
dib.writeInt32LE(size * 2, 8);
dib.writeUInt16LE(1, 12);
dib.writeUInt16LE(32, 14);
dib.writeUInt32LE(pixelBytes, 20);
for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
  const source = (y * size + x) * 4;
  const bottomRow = size - 1 - y;
  const target = 40 + (bottomRow * size + x) * 4;
  dib[target] = pixels[source + 2];
  dib[target + 1] = pixels[source + 1];
  dib[target + 2] = pixels[source];
  dib[target + 3] = pixels[source + 3];
  if (!pixels[source + 3]) dib[40 + pixelBytes + bottomRow * maskStride + Math.floor(x / 8)] |= 1 << (7 - x % 8);
}
const icoHeader = Buffer.alloc(22);
icoHeader.writeUInt16LE(1, 2);
icoHeader.writeUInt16LE(1, 4);
icoHeader[6] = size;
icoHeader[7] = size;
icoHeader.writeUInt16LE(1, 10);
icoHeader.writeUInt16LE(32, 12);
icoHeader.writeUInt32LE(dib.length, 14);
icoHeader.writeUInt32LE(22, 18);
writeFileSync('desktop/Strongroom.Desktop/strongroom.ico', Buffer.concat([icoHeader, dib]));
