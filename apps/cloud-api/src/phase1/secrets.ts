import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';
import { fail } from './runtime.ts';

const work = { N: 1 << 17, r: 8, p: 1, maxmem: 160 * 1024 * 1024 };
const dummy = `scrypt-v1.${Buffer.alloc(16).toString('base64url')}.${Buffer.alloc(32).toString('base64url')}`;
let activePasswordJobs = 0;
let passwordJobLimit = 2;

export function restrictPasswordConcurrency() {
  passwordJobLimit = 1;
}

export const newSecret = () => randomBytes(32).toString('base64url');
export const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');

export function mac(key: Buffer, purpose: string, value: string) {
  return createHmac('sha256', key)
    .update(purpose)
    .update('\0')
    .update(value)
    .digest('hex');
}

export function equals(first: string, second: string) {
  const a = Buffer.from(first);
  const b = Buffer.from(second);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function passwordKey(password: string, salt: Buffer): Promise<Buffer> {
  if (activePasswordJobs >= passwordJobLimit)
    fail(429, 'RATE_LIMITED', 'Authentication capacity reached. Retry shortly');
  activePasswordJobs += 1;
  try {
    return await new Promise((resolve, reject) => {
      scrypt(password, salt, 32, work, (error, value) => {
        if (error) reject(error);
        else resolve(value);
      });
    });
  } finally {
    activePasswordJobs -= 1;
  }
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await passwordKey(password, salt);
  return `scrypt-v1.${salt.toString('base64url')}.${key.toString('base64url')}`;
}

export async function checkPassword(password: string, stored?: string | null) {
  const [version, salt, expected] = (stored ?? dummy).split('.');
  if (version !== 'scrypt-v1' || !salt || !expected) return false;
  const result = await passwordKey(password, Buffer.from(salt, 'base64url'));
  const matches = equals(result.toString('base64url'), expected);
  return Boolean(stored) && matches;
}

export function seal(key: Buffer, purpose: string, value: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(purpose));
  const bytes = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return ['v1', nonce, cipher.getAuthTag(), bytes]
    .map((part) =>
      typeof part === 'string' ? part : part.toString('base64url'),
    )
    .join('.');
}

export function unseal(key: Buffer, purpose: string, sealed: string) {
  const [version, nonce, tag, bytes] = sealed.split('.');
  if (version !== 'v1' || !nonce || !tag || !bytes)
    throw new Error('Encrypted record has an invalid format');
  const decipher = createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(nonce, 'base64url'),
    { authTagLength: 16 },
  );
  decipher.setAAD(Buffer.from(purpose));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(bytes, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}
