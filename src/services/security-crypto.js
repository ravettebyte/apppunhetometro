'use strict';

const {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  scrypt,
  timingSafeEqual
} = require('node:crypto');
const { promisify } = require('node:util');
const config = require('../config');

const scryptAsync = promisify(scrypt);
const SCRYPT_OPTIONS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEY_BYTES = 64;

async function hashPassword(password) {
  const salt = randomBytes(16);
  const derived = await scryptAsync(password, salt, KEY_BYTES, SCRYPT_OPTIONS);
  return `$scrypt$${SCRYPT_OPTIONS.N}$${SCRYPT_OPTIONS.r}$${SCRYPT_OPTIONS.p}$${salt.toString('base64url')}$${derived.toString('base64url')}`;
}

async function verifyPassword(password, encoded) {
  const parts = String(encoded || '').split('$');
  if (parts.length !== 7 || parts[1] !== 'scrypt' ||
      parts[2] !== String(SCRYPT_OPTIONS.N) ||
      parts[3] !== String(SCRYPT_OPTIONS.r) ||
      parts[4] !== String(SCRYPT_OPTIONS.p)) return false;
  try {
    const salt = Buffer.from(parts[5], 'base64url');
    const expected = Buffer.from(parts[6], 'base64url');
    if (salt.length !== 16 || expected.length !== KEY_BYTES) return false;
    const actual = await scryptAsync(password, salt, KEY_BYTES, SCRYPT_OPTIONS);
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function hashOpaqueToken(token) {
  return createHash('sha256').update(token).digest();
}

function makeOpaqueToken() {
  return randomBytes(32).toString('base64url');
}

function mfaKey() {
  return config.MFA_ENCRYPTION_KEY
    ? Buffer.from(config.MFA_ENCRYPTION_KEY, 'base64')
    : createHash('sha256').update(config.SESSION_SECRET).digest();
}

function encryptMfaSecret(secret) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', mfaKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64');
}

function decryptMfaSecret(encoded) {
  const packed = Buffer.from(encoded, 'base64');
  if (packed.length < 29) throw new Error('Segredo MFA inválido.');
  const decipher = createDecipheriv('aes-256-gcm', mfaKey(), packed.subarray(0, 12));
  decipher.setAuthTag(packed.subarray(12, 28));
  return Buffer.concat([decipher.update(packed.subarray(28)), decipher.final()]).toString('utf8');
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function toBase32(bytes) {
  let bits = 0, value = 0, output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits) output += BASE32[(value << (5 - bits)) & 31];
  return output;
}

function fromBase32(text) {
  let bits = 0, value = 0;
  const output = [];
  for (const char of text.replace(/=+$/g, '').toUpperCase()) {
    const digit = BASE32.indexOf(char);
    if (digit < 0) throw new Error('Segredo MFA inválido.');
    value = (value << 5) | digit;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

function generateTotpSecret() {
  return toBase32(randomBytes(20));
}

function totpAt(secret, counter) {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', fromBase32(secret)).update(message).digest();
  const offset = digest[digest.length - 1] & 15;
  const code = (digest.readUInt32BE(offset) & 0x7fffffff) % 1000000;
  return String(code).padStart(6, '0');
}

function verifyTotp(secret, token, now = Date.now()) {
  if (!/^\d{6}$/.test(String(token))) return false;
  const counter = Math.floor(now / 30000);
  const supplied = Buffer.from(String(token));
  for (let drift = -1; drift <= 1; drift += 1) {
    if (timingSafeEqual(supplied, Buffer.from(totpAt(secret, counter + drift)))) return true;
  }
  return false;
}

module.exports = {
  decryptMfaSecret,
  encryptMfaSecret,
  generateTotpSecret,
  hashOpaqueToken,
  hashPassword,
  makeOpaqueToken,
  verifyPassword,
  verifyTotp
};
