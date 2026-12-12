import { deflateSync } from "node:zlib";
import jpeg from "jpeg-js";

/**
 * Icono redondo de la foto de perfil para la barra de pestañas de iOS: PNG cuadrado con
 * las esquinas transparentes (la barra no recorta las imágenes en círculo). Solo JPEG, que
 * es como suben la foto la web y la app; con otro formato devuelve null.
 */
export function avatarIcon(dataUrl: string, size = 90): string | null {
  const m = dataUrl.match(/^data:image\/jpeg;base64,(.+)$/);
  if (!m) return null;
  let img: { width: number; height: number; data: Uint8Array };
  try {
    img = jpeg.decode(Buffer.from(m[1]!, "base64"), { useTArray: true, formatAsRGBA: true, maxResolutionInMP: 4 });
  } catch {
    return null;
  }
  const side = Math.min(img.width, img.height);
  const ox = (img.width - side) / 2;
  const oy = (img.height - side) / 2;
  const step = side / size;
  const out = Buffer.alloc(size * size * 4);
  const r = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Media del bloque de origen (reducción sin dientes de sierra).
      const x0 = Math.floor(ox + x * step);
      const x1 = Math.max(x0 + 1, Math.floor(ox + (x + 1) * step));
      const y0 = Math.floor(oy + y * step);
      const y1 = Math.max(y0 + 1, Math.floor(oy + (y + 1) * step));
      let rs = 0, gs = 0, bs = 0, n = 0;
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const i = (sy * img.width + sx) * 4;
          rs += img.data[i]!;
          gs += img.data[i + 1]!;
          bs += img.data[i + 2]!;
          n++;
        }
      }
      // Borde del círculo suavizado: cobertura del píxel según su distancia al centro.
      const d = Math.hypot(x + 0.5 - r, y + 0.5 - r);
      const alpha = Math.max(0, Math.min(1, r - d + 0.5));
      const o = (y * size + x) * 4;
      out[o] = Math.round(rs / n);
      out[o + 1] = Math.round(gs / n);
      out[o + 2] = Math.round(bs / n);
      out[o + 3] = Math.round(alpha * 255);
    }
  }
  return `data:image/png;base64,${png(size, size, out).toString("base64")}`;
}

/** PNG RGBA de 8 bits mínimo. */
function png(width: number, height: number, rgba: Buffer): Buffer {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
