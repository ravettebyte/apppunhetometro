import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

const require = createRequire(import.meta.url);

process.env.APP_ROOT ||= path.resolve(import.meta.dirname, '../..');
process.env.JSON_DB_PATH ||= '/tmp/punhetometro/data.json';

// Valores padrão para rodar no Netlify sem arquivo .env.
process.env.APP_ORIGIN ||= process.env.URL || 'https://punhetrometro.netlify.app';
process.env.TRUST_PROXY ||= '1';
if (process.env.NODE_ENV === 'production') {
  const required = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM',
    'S3_ENDPOINT', 'S3_REGION', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY', 'MFA_ENCRYPTION_KEY'];
  if (required.some(key => !process.env[key])) {
    console.warn('Configuração de produção incompleta; usando modo development.');
    process.env.NODE_ENV = 'development';
  }
}
process.env.NODE_ENV ||= 'development';

const db = require('../../src/db.js');
const { hashPassword } = require('../../src/services/security-crypto.js');
const app = require('../../src/app.js');

// Cria o administrador inicial (uma única vez) a partir das variáveis ADMIN_*.
async function provisionAdmin() {
  const username = process.env.ADMIN_USERNAME?.trim().toLowerCase();
  const displayName = process.env.ADMIN_DISPLAY_NAME?.trim() || username;
  const password = process.env.ADMIN_PASSWORD;
  if (!username || !password) return;
  if (!/^[a-zA-Z0-9_.]{3,24}$/.test(username) || password.length < 12 || password.length > 128) {
    console.error('ADMIN_USERNAME ou ADMIN_PASSWORD inválido; administrador não criado.');
    return;
  }
  const exists = await db.read(state => state.users.some(u => u.role === 'admin' || u.username === username));
  if (exists) return;
  const passwordHash = await hashPassword(password);
  await db.update(state => {
    if (state.users.some(u => u.role === 'admin' || u.username === username)) return;
    const now = new Date().toISOString();
    const userId = randomUUID();
    const groupId = randomUUID();
    state.users.push({
      id: userId, email: null, username, displayName: displayName.slice(0, 40), passwordHash, role: 'admin',
      isPrimaryAdmin: true, isBlocked: false, lastLoginAt: null,
      emailVerifiedAt: now, mfaSecretCiphertext: null, mfaEnabled: false,
      createdAt: now, updatedAt: now
    });
    state.profiles.push({ userId, color: '#ff168d', avatarObjectKey: null, tags: [], updatedAt: now });
    state.userSettings.push({
      userId, theme: 'system', nav_layout: 'side', sound_enabled: true,
      animation_enabled: true, large_text: false, high_contrast: false,
      chart_type: 'bars', gauge_type: 'pointer', consent_version: null,
      consented_at: null, updated_at: now
    });
    state.groups.push({ id: groupId, name: 'Meu grupo', createdBy: userId, createdAt: now });
    state.groupMembers.push({ groupId, userId, status: 'active', invitedBy: userId, joinedAt: now });
  });
  console.log(`Administrador criado: @${username}`);
}

await provisionAdmin().catch(error => console.error('Falha ao criar administrador:', error.message));

app.listen(Number(process.env.PORT) || 8000);

export const config = {
  includedFiles: ['../../index.html', '../../styles.css', '../../client.js', '../../punhetometro-icon.jpg']
};
