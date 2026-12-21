/**
 * Generates synthetic sample JPEGs (no external downloads) into demo-samples/,
 * including one GPS-tagged JPEG for testing EXIF extraction and stripping.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const sharp = require(path.resolve(process.cwd(), 'apps/api/node_modules/sharp'));

const outDir = path.resolve(process.cwd(), 'demo-samples');
fs.mkdirSync(outDir, { recursive: true });

async function buildGpsJpeg(filePath, rgb) {
  const base = await sharp({
    create: { width: 320, height: 240, channels: 3, background: rgb },
  })
    .jpeg({ quality: 90 })
    .toBuffer();

  // Minimal TIFF/EXIF APP1 containing 22°20'11.04"N, 77°15'54.36"E
  const tiff = Buffer.alloc(160);
  tiff.write('II', 0, 'ascii');
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(1, 8);
  tiff.writeUInt16LE(0x8825, 10);
  tiff.writeUInt16LE(4, 12);
  tiff.writeUInt32LE(1, 14);
  tiff.writeUInt32LE(26, 18);
  tiff.writeUInt32LE(0, 22);

  tiff.writeUInt16LE(4, 26);
  const valOff = 80;
  tiff.writeUInt16LE(1, 28); tiff.writeUInt16LE(2, 30); tiff.writeUInt32LE(2, 32); tiff.write('N\0', 36, 'ascii');
  tiff.writeUInt16LE(2, 40); tiff.writeUInt16LE(5, 42); tiff.writeUInt32LE(3, 44); tiff.writeUInt32LE(valOff, 48);
  tiff.writeUInt16LE(3, 52); tiff.writeUInt16LE(2, 54); tiff.writeUInt32LE(2, 56); tiff.write('E\0', 60, 'ascii');
  tiff.writeUInt16LE(4, 64); tiff.writeUInt16LE(5, 66); tiff.writeUInt32LE(3, 68); tiff.writeUInt32LE(valOff + 24, 72);

  const writeRat = (o, n, d) => { tiff.writeUInt32LE(n, o); tiff.writeUInt32LE(d, o + 4); };
  writeRat(valOff, 22, 1); writeRat(valOff + 8, 20, 1); writeRat(valOff + 16, 1104, 100);
  writeRat(valOff + 24, 77, 1); writeRat(valOff + 32, 15, 1); writeRat(valOff + 40, 5436, 100);

  const exif = Buffer.concat([Buffer.from('Exif\0\0', 'ascii'), tiff]);
  const app1 = Buffer.alloc(4);
  app1.writeUInt16BE(0xffe1, 0);
  app1.writeUInt16BE(exif.length + 2, 2);

  fs.writeFileSync(filePath, Buffer.concat([base.subarray(0, 2), app1, exif, base.subarray(2)]));
}

await buildGpsJpeg(path.join(outDir, 'sample-tiger-gps.jpg'), { r: 196, g: 120, b: 32 });
await buildGpsJpeg(path.join(outDir, 'sample-canopy-gps.jpg'), { r: 47, g: 107, b: 60 });
await sharp({ create: { width: 320, height: 240, channels: 3, background: { r: 28, g: 38, b: 54 } } })
  .jpeg({ quality: 90 })
  .toFile(path.join(outDir, 'sample-night-blank.jpg'));

console.log(`Generated 3 synthetic sample images in ${outDir}`);
