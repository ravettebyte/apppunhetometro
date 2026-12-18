'use strict';

const { randomUUID } = require('node:crypto');
const db = require('../src/db');
const { hashPassword } = require('../src/services/security-crypto');

async function provisionAdmin() {
  const username = process.env.ADMIN_USERNAME?.trim().toLowerCase();
  const displayName = process.env.ADMIN_DISPLAY_NAME?.trim();
  const password = process.env.ADMIN_PASSWORD;

  if (!username || !displayName || !password) {
    throw new Error('Defina ADMIN_USERNAME, ADMIN_DISPLAY_NAME e ADMIN_PASSWORD.');
  }
  if (!/^[a-zA-Z0-9_.]{3,24}$/.test(username)) throw new Error('ADMIN_USERNAME inválido.');
  if (displayName.length > 40) throw new Error('ADMIN_DISPLAY_NAME inválido.');
  if (password.length < 12 || password.length > 128) throw new Error('ADMIN_PASSWORD deve ter 12 a 128 caracteres.');

  const passwordHash = await hashPassword(password);
  const created = await db.update(state => {
    if (state.users.some(user => user.role === 'admin')) return false;
    if (state.users.some(user => user.username === username)) {
      throw new Error('Nome de usuário já está em uso.');
    }
    const now = new Date().toISOString();
    const userId = randomUUID();
    const groupId = randomUUID();
    state.users.push({
      id: userId, email: null, username, displayName, passwordHash, role: 'admin',
      isPrimaryAdmin: true, isBlocked: false, lastLoginAt: null,
      emailVerifiedAt: now, mfaSecretCiphertext: null, mfaEnabled: false,
      createdAt: now, updatedAt: now
    });
    state.profiles.push({
      userId, color: '#ff168d', avatarObjectKey: null, tags: [], updatedAt: now
    });
    state.userSettings.push({
      userId, theme: 'system', nav_layout: 'side', sound_enabled: true,
      animation_enabled: true, large_text: false, high_contrast: false,
      chart_type: 'bars', gauge_type: 'pointer', consent_version: null,
      consented_at: null, updated_at: now
    });
    state.groups.push({ id: groupId, name: 'Meu grupo', createdBy: userId, createdAt: now });
    state.groupMembers.push({
      groupId, userId, status: 'active', invitedBy: userId, joinedAt: now
    });
    return true;
  });
  return { created, username };
}

if (require.main === module) {
  provisionAdmin()
    .then(({ created, username }) => {
      console.log(created
        ? `Administrador criado: @${username}`
        : 'Já existe um administrador; nenhuma alteração foi feita.');
    })
    .catch(error => {
      console.error(error.message);
      process.exitCode = 1;
    })
    .finally(() => db.end());
}

module.exports = provisionAdmin;
