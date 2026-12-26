import bcrypt from 'bcrypt';
import { createHmac } from 'node:crypto';
import { z } from 'zod';
export const passwordPolicy = z.string().refine(v => Array.from(v).length >= 6 && /[^\p{L}\p{N}\s]/u.test(v), 'Use at least 6 characters including a special character.');
const prefix = 'hmac-sha384-v1:';
function prepare(value: string) {
 const pepper = process.env.PASSWORD_PEPPER;
 if (!pepper || pepper.length < 32) throw Error('Configure persistent PASSWORD_PEPPER');
 return createHmac('sha384', pepper).update(value).digest('base64');
}
export async function hashPassword(value: string) { return prefix + await bcrypt.hash(prepare(value), 10); }
export async function verifyPassword(value: string, hash: string) {
 if (hash.startsWith(prefix)) return bcrypt.compare(prepare(value), hash.slice(prefix.length));
 if (Buffer.byteLength(value) > 72) return false;
 return bcrypt.compare(value, hash);
}
