import { describe, it, expect } from 'vitest';
import bcrypt from 'bcrypt';
import { hashPassword, verifyPassword, passwordPolicy } from './passwords.js';
describe('password handling', () => {
 it('enforces new password policy', () => {
   expect(passwordPolicy.safeParse('abc!12').success).toBe(true);
   expect(passwordPolicy.safeParse('abc!1').success).toBe(false);
   expect(passwordPolicy.safeParse('abcdef').success).toBe(false);
 });
 it('uses cost 10, distinct salts and full long passwords', async () => {
   process.env.PASSWORD_PEPPER = 'test-only-secret-'.repeat(4);
   const value = 'a'.repeat(100) + '!';
   const hash = await hashPassword(value);
   expect(hash).toContain('$2b$10$');
   expect(await hashPassword(value)).not.toBe(hash);
   expect(await verifyPassword(value, hash)).toBe(true);
   expect(await verifyPassword(value + 'x', hash)).toBe(false);
 });
 it('accepts legacy bcrypt hashes', async () => {
   const hash = await bcrypt.hash('old-passphrase-value', 10);
   expect(await verifyPassword('old-passphrase-value', hash)).toBe(true);
   expect(await verifyPassword('wrong', hash)).toBe(false);
 });
});
