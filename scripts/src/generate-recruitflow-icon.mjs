// Code-drawn app icon. No external image generation or provider credits.
import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const size = 1024;
const background = [23, 60, 51];
const accent = [196, 227, 79];
const polygons = [
  [[280, 280], [440, 512], [280, 744], [395, 744], [555, 512], [395, 280]],
  [[490, 280], [650, 512], [490, 744], [605, 744], [765, 512], [605, 280]],
];
function inside(x, y, polygon) {
  let contained = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i], [xj, yj] = polygon[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) contained = !contained;
  }
  return contained;
}
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const content = Buffer.concat([Buffer.from(type), data]);
  const length = Buffer.alloc(4), crc = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  crc.writeUInt32BE(crc32(content));
  return Buffer.concat([length, content, crc]);
}
const rows = Buffer.alloc((size * 3 + 1) * size);
for (let y = 0; y < size; y++) {
  for (let x = 0; x < size; x++) {
    const color = polygons.some(polygon => inside(x + 0.5, y + 0.5, polygon)) ? accent : background;
    const offset = y * (size * 3 + 1) + 1 + x * 3;
    rows.set(color, offset);
  }
}
const header = Buffer.alloc(13);
header.writeUInt32BE(size, 0);
header.writeUInt32BE(size, 4);
header[8] = 8;
header[9] = 2;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
writeFileSync(fileURLToPath(new URL("../../artifacts/mobile/assets/images/icon.png", import.meta.url)), png);
process.stdout.write("Created the RecruitFlow double-chevron app icon locally.\n");
