// AES-256-GCM with a 32-byte key (base64 in CHECK_KEY). Batches and results only ever travel encrypted.
import crypto from 'node:crypto';
const key = () => { const k = Buffer.from(process.env.CHECK_KEY ?? '', 'base64'); if (k.length !== 32) throw new Error('CHECK_KEY missing or wrong length'); return k; };
export function seal(obj) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}
export function open(text) {
  const b = Buffer.from(text.trim(), 'base64'), d = crypto.createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'));
}
