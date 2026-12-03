/**
 * Generate extension icons as PNG files using Node.js Canvas-free approach.
 * Outputs minimal valid PNG files with the Uniq Pitch logo.
 *
 * Run:  node icons/generate-icons.js
 */

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

function createPNG(size) {
  const pixels = Buffer.alloc(size * size * 4); // RGBA

  // Draw a rounded-rect background (#1a1a2e) with a music-note accent (#e94560)
  const bg = [0x1a, 0x1a, 0x2e, 0xff];
  const accent = [0xe9, 0x45, 0x60, 0xff];
  const white = [0xe0, 0xe0, 0xe0, 0xff];
  const radius = Math.floor(size * 0.18);

  function setPixel(x, y, rgba) {
    if (x < 0 || x >= size || y < 0 || y >= size) return;
    const i = (y * size + x) * 4;
    pixels[i]     = rgba[0];
    pixels[i + 1] = rgba[1];
    pixels[i + 2] = rgba[2];
    pixels[i + 3] = rgba[3];
  }

  function inRoundedRect(x, y) {
    if (x < radius && y < radius) {
      return (x - radius) ** 2 + (y - radius) ** 2 <= radius ** 2;
    }
    if (x >= size - radius && y < radius) {
      return (x - (size - radius - 1)) ** 2 + (y - radius) ** 2 <= radius ** 2;
    }
    if (x < radius && y >= size - radius) {
      return (x - radius) ** 2 + (y - (size - radius - 1)) ** 2 <= radius ** 2;
    }
    if (x >= size - radius && y >= size - radius) {
      return (x - (size - radius - 1)) ** 2 + (y - (size - radius - 1)) ** 2 <= radius ** 2;
    }
    return true;
  }

  // Fill background
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (inRoundedRect(x, y)) {
        setPixel(x, y, bg);
      } else {
        setPixel(x, y, [0, 0, 0, 0]);
      }
    }
  }

  // Draw a "♪" shape: stem + note head + up/down arrows
  const cx = Math.floor(size / 2);
  const cy = Math.floor(size / 2);
  const s = size / 48; // scale factor based on 48px reference

  // Up arrow (▲) – top portion
  const arrowTipY = Math.floor(cy - 14 * s);
  const arrowBaseY = Math.floor(cy - 6 * s);
  const arrowHalfW = Math.floor(8 * s);
  for (let y = arrowTipY; y <= arrowBaseY; y++) {
    const progress = (y - arrowTipY) / (arrowBaseY - arrowTipY);
    const halfW = Math.floor(progress * arrowHalfW);
    for (let x = cx - halfW; x <= cx + halfW; x++) {
      if (inRoundedRect(x, y)) setPixel(x, y, accent);
    }
  }

  // Down arrow (▼) – bottom portion
  const downTipY = Math.floor(cy + 14 * s);
  const downBaseY = Math.floor(cy + 6 * s);
  for (let y = downBaseY; y <= downTipY; y++) {
    const progress = 1 - (y - downBaseY) / (downTipY - downBaseY);
    const halfW = Math.floor(progress * arrowHalfW);
    for (let x = cx - halfW; x <= cx + halfW; x++) {
      if (inRoundedRect(x, y)) setPixel(x, y, accent);
    }
  }

  // Horizontal bar in the middle
  const barH = Math.max(2, Math.floor(3 * s));
  const barW = Math.floor(8 * s);
  for (let y = cy - Math.floor(barH / 2); y <= cy + Math.floor(barH / 2); y++) {
    for (let x = cx - barW; x <= cx + barW; x++) {
      if (inRoundedRect(x, y)) setPixel(x, y, white);
    }
  }

  // Encode as PNG
  return encodePNG(pixels, size, size);
}

function encodePNG(pixels, width, height) {
  // Build raw image data with filter byte per row
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + width * 4)] = 0; // no filter
    pixels.copy(raw, y * (1 + width * 4) + 1, y * width * 4, (y + 1) * width * 4);
  }

  const compressed = zlib.deflateSync(raw);

  const chunks = [];

  // Signature
  chunks.push(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));

  // IHDR
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // color type: RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  chunks.push(makeChunk("IHDR", ihdr));

  // IDAT
  chunks.push(makeChunk("IDAT", compressed));

  // IEND
  chunks.push(makeChunk("IEND", Buffer.alloc(0)));

  return Buffer.concat(chunks);
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeB = Buffer.from(type, "ascii");
  const crc = crc32(Buffer.concat([typeB, data]));
  const crcB = Buffer.alloc(4);
  crcB.writeUInt32BE(crc, 0);
  return Buffer.concat([len, typeB, data, crcB]);
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// Generate all three sizes
for (const size of [16, 48, 128]) {
  const png = createPNG(size);
  const outPath = path.join(__dirname, `icon${size}.png`);
  fs.writeFileSync(outPath, png);
  console.log(`Created ${outPath} (${png.length} bytes)`);
}
