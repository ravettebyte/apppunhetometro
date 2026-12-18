'use strict';

const { z } = require('zod');

const optional = schema => z.preprocess(value => value === '' ? undefined : value, schema.optional());
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8000),
  HOST: z.string().default('127.0.0.1'),
  APP_ORIGIN: z.string().url(),
  JSON_DB_PATH: z.string().min(1).default('database/data.json'),
  SESSION_SECRET: z.string().min(32),
  RATE_LIMIT_SECRET: z.string().min(32),
  TRUST_PROXY: z.enum(['0', '1']).default('0'),
  SMTP_HOST: optional(z.string()),
  SMTP_PORT: optional(z.coerce.number().int().min(1).max(65535)),
  SMTP_USER: optional(z.string()),
  SMTP_PASSWORD: optional(z.string()),
  SMTP_FROM: optional(z.string()),
  S3_ENDPOINT: optional(z.string().url()),
  S3_REGION: optional(z.string()),
  S3_BUCKET: optional(z.string()),
  S3_ACCESS_KEY_ID: optional(z.string()),
  S3_SECRET_ACCESS_KEY: optional(z.string()),
  MFA_ENCRYPTION_KEY: optional(z.string())
});

const result = schema.safeParse(process.env);
if (!result.success) {
  const issues = result.error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`).join('; ');
  throw new Error(`Configuração inválida: ${issues}`);
}

const config = {
  ...result.data,
  jsonDbPath: require('node:path').resolve(process.cwd(), result.data.JSON_DB_PATH),
  isProduction: result.data.NODE_ENV === 'production',
  trustProxy: result.data.TRUST_PROXY === '1'
};

if (new URL(config.APP_ORIGIN).origin !== config.APP_ORIGIN) {
  throw new Error('APP_ORIGIN precisa conter somente a origem, sem caminho ou barra final.');
}
if (config.isProduction) {
  if (new URL(config.APP_ORIGIN).protocol !== 'https:') {
    throw new Error('APP_ORIGIN precisa usar HTTPS em produção.');
  }
  const requiredProduction = [
    'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM',
    'S3_ENDPOINT', 'S3_REGION', 'S3_BUCKET', 'S3_ACCESS_KEY_ID',
    'S3_SECRET_ACCESS_KEY', 'MFA_ENCRYPTION_KEY'
  ];
  const missing = requiredProduction.filter(key => !config[key]);
  if (missing.length) {
    throw new Error(`Configuração de produção incompleta: ${missing.join(', ')}`);
  }
  const mfaKey = Buffer.from(config.MFA_ENCRYPTION_KEY, 'base64');
  if (mfaKey.length !== 32) throw new Error('MFA_ENCRYPTION_KEY precisa ser uma chave base64 de 32 bytes.');
}

module.exports = config;
