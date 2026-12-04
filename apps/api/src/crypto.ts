import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Cifrado de datos sensibles en la base de datos (tokens de Garmin), con el mismo
 * formato que el backend de MapRide: AES-256-GCM, clave = SHA-256 del secreto, y el
 * contexto (p. ej. "garmin:<userId>") autenticado para que un valor copiado a otra
 * fila no sirva. Blob = versión (1 byte) + nonce (12) + texto cifrado + tag (16), en base64.
 */
const VERSION = 1;

export class Cipher {
  private readonly key: Buffer;

  constructor(secret: string) {
    if (secret.length < 32) throw new Error("El secreto de cifrado debe tener al menos 32 caracteres");
    this.key = createHash("sha256").update(secret, "utf8").digest();
  }

  encrypt(plaintext: string, context: string): string {
    const nonce = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", this.key, nonce);
    c.setAAD(Buffer.from(context, "utf8"));
    const ct = Buffer.concat([c.update(plaintext, "utf8"), c.final()]);
    return Buffer.concat([Buffer.from([VERSION]), nonce, ct, c.getAuthTag()]).toString("base64");
  }

  decrypt(blob: string, context: string): string {
    const raw = Buffer.from(blob, "base64");
    if (raw.length < 29 || raw[0] !== VERSION) throw new Error("Formato cifrado desconocido");
    const nonce = raw.subarray(1, 13);
    const tag = raw.subarray(raw.length - 16);
    const d = createDecipheriv("aes-256-gcm", this.key, nonce);
    d.setAAD(Buffer.from(context, "utf8"));
    d.setAuthTag(tag);
    return Buffer.concat([d.update(raw.subarray(13, raw.length - 16)), d.final()]).toString("utf8");
  }
}
