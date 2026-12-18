'use strict';

const { randomBytes } = require('node:crypto');
const express = require('express');
const { z } = require('zod');
const config = require('../config');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { databaseRateLimit } = require('../middleware/rate-limit');
const { auditEvent } = require('../services/audit');
const {
  decryptMfaSecret,
  encryptMfaSecret,
  generateTotpSecret,
  hashOpaqueToken,
  hashPassword,
  verifyPassword,
  verifyTotp
} = require('../services/security-crypto');

const router = express.Router();
const passwordSchema = z.string().min(12).max(128);
const dummyHash = `$scrypt$32768$8$1$${Buffer.alloc(16).toString('base64url')}$${Buffer.alloc(64).toString('base64url')}`;

function invalid(res, parsed) {
  return res.status(400).json({
    error: 'Dados inválidos.',
    fields: parsed.error.issues.map(issue => ({ field: issue.path.join('.'), message: issue.message }))
  });
}

function regenerateSession(req) {
  return new Promise((resolve, reject) => {
    req.session.regenerate(error => error ? reject(error) : resolve());
  });
}

function csrfForSession(req) {
  req.session.csrfToken = randomBytes(32).toString('base64url');
  return req.session.csrfToken;
}

async function completeLogin(req, res, user) {
  await db.update(state => {
    const account = state.users.find(item => item.id === user.id);
    if (account) account.lastLoginAt = new Date().toISOString();
  });
  await regenerateSession(req);
  csrfForSession(req);
  req.session.userId = user.id;
  req.user = user;
  await auditEvent(req, 'login_success', user.id);
  res.set('Cache-Control', 'no-store').json({
    user: {
      id: user.id, email: user.email, username: user.username,
      displayName: user.display_name, role: user.role,
      color: user.color, avatarObjectKey: user.avatar_object_key, tags: user.tags
    },
    csrfToken: req.session.csrfToken
  });
}

router.post('/login', databaseRateLimit({ limit: 8, windowSeconds: 900, scope: 'login' }), async (req, res, next) => {
  const parsed = z.object({
    username: z.string().trim().min(3).max(24).regex(/^[a-zA-Z0-9_.]+$/),
    password: z.string().min(1).max(128)
  }).safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed);
  try {
    const username = parsed.data.username.toLowerCase();
    const user = await db.read(state => {
      const account = state.users.find(item => item.username === username);
      if (!account) return null;
      const profile = state.profiles.find(item => item.userId === account.id);
      const isPrimaryAdmin = account.role === 'admin' &&
        state.users.filter(item => item.role === 'admin').length === 1 &&
        account.isPrimaryAdmin !== false;
      return {
        id: account.id, email: account.email, username: account.username,
        display_name: account.displayName, password_hash: account.passwordHash,
        role: account.role, email_verified_at: account.emailVerifiedAt,
        mfa_enabled: account.mfaEnabled, mfa_secret_ciphertext: account.mfaSecretCiphertext,
        is_blocked: Boolean(account.isBlocked),
        is_primary_admin: isPrimaryAdmin,
        color: profile?.color, avatar_object_key: profile?.avatarObjectKey, tags: profile?.tags || []
      };
    });
    const validPassword = await verifyPassword(parsed.data.password, user?.password_hash || dummyHash);
    if (!user || !validPassword || !user.email_verified_at || user.is_blocked ||
      (user.role === 'admin' && !user.is_primary_admin)) {
      await auditEvent(req, 'login_failed');
      return res.status(401).json({ error: 'Usuário ou senha inválidos, ou conta bloqueada.' });
    }

    await regenerateSession(req);
    csrfForSession(req);
    if (user.role === 'admin' && user.mfa_enabled) {
      req.session.pendingAdminMfaUserId = user.id;
      return res.status(428).json({
        code: 'ADMIN_MFA_REQUIRED',
        message: 'Digite o código do aplicativo autenticador.',
        csrfToken: req.session.csrfToken
      });
    }
    await completeLogin(req, res, user);
  } catch (error) {
    next(error);
  }
});

router.post('/mfa/login', databaseRateLimit({ limit: 8, windowSeconds: 900, scope: 'login-mfa' }), async (req, res, next) => {
  const parsed = z.object({ totp: z.string().regex(/^\d{6}$/) }).safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed);
  const userId = req.session.pendingAdminMfaUserId;
  if (!userId) return res.status(401).json({ error: 'Entre novamente para autenticar.' });
  try {
    const user = await db.read(state => {
      const account = state.users.find(item =>
        item.id === userId && item.role === 'admin' && item.mfaEnabled && !item.isBlocked &&
        state.users.filter(candidate => candidate.role === 'admin').length === 1 &&
        item.isPrimaryAdmin !== false
      );
      if (!account) return null;
      const profile = state.profiles.find(item => item.userId === account.id);
      return {
        id: account.id, email: account.email, username: account.username,
        display_name: account.displayName, role: account.role,
        email_verified_at: account.emailVerifiedAt, mfa_enabled: account.mfaEnabled,
        mfa_secret_ciphertext: account.mfaSecretCiphertext,
        color: profile?.color, avatar_object_key: profile?.avatarObjectKey, tags: profile?.tags || []
      };
    });
    let validMfa = false;
    try {
      validMfa = Boolean(user) &&
        verifyTotp(decryptMfaSecret(user.mfa_secret_ciphertext), parsed.data.totp);
    } catch {
      validMfa = false;
    }
    if (!validMfa) {
      await auditEvent(req, 'login_failed', userId, { reason: 'invalid_mfa' });
      return res.status(401).json({ error: 'Código de autenticação inválido.' });
    }
    await completeLogin(req, res, user);
  } catch (error) {
    next(error);
  }
});

router.post('/logout', async (req, res, next) => {
  const userId = req.session.userId;
  try {
    if (userId) await auditEvent(req, 'logout', userId);
    await new Promise((resolve, reject) => req.session.destroy(error => error ? reject(error) : resolve()));
    res.clearCookie(config.isProduction ? '__Host-punhe.sid' : 'punhe.sid', {
      httpOnly: true, secure: config.isProduction, sameSite: 'lax', path: '/'
    });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

router.get('/me', requireAuth, (req, res) => {
  res.set('Cache-Control', 'no-store').json({
    user: {
      id: req.user.id, email: req.user.email, username: req.user.username,
      displayName: req.user.display_name, role: req.user.role,
      color: req.user.color, avatarObjectKey: req.user.avatar_object_key, tags: req.user.tags
    }
  });
});

router.post('/password/reset', databaseRateLimit({ limit: 5, windowSeconds: 900, scope: 'password-reset' }), async (req, res, next) => {
  const parsed = z.object({ token: z.string().min(32).max(128), password: passwordSchema }).safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed);
  const passwordHash = await hashPassword(parsed.data.password);
  try {
    const userId = await db.update(state => {
      const token = state.passwordResetTokens.find(item =>
        item.tokenHash === hashOpaqueToken(parsed.data.token) &&
        !item.consumedAt && item.expiresAt > Date.now()
      );
      if (!token) return null;
      const user = state.users.find(item => item.id === token.userId);
      if (!user) return null;
      const now = new Date().toISOString();
      token.consumedAt = now;
      user.passwordHash = passwordHash;
      user.emailVerifiedAt ||= now;
      user.updatedAt = now;
      for (const membership of state.groupMembers) {
        if (membership.userId === user.id && membership.status === 'invited') {
          membership.status = 'active';
          membership.joinedAt = now;
        }
      }
      state.sessions = state.sessions.filter(item => item.sess.userId !== user.id);
      return user.id;
    });
    if (!userId) return res.status(400).json({ error: 'Link inválido ou expirado.' });
    await auditEvent(req, 'password_reset', userId);
    res.json({ message: 'Senha atualizada. Entre novamente.' });
  } catch (error) {
    next(error);
  }
});

router.post('/password/change', requireAuth, async (req, res, next) => {
  const parsed = z.object({
    currentPassword: z.string().min(1).max(128),
    password: passwordSchema
  }).safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed);
  try {
    const user = await db.read(state => state.users.find(item => item.id === req.user.id));
    if (!user || !await verifyPassword(parsed.data.currentPassword, user.passwordHash)) {
      return res.status(400).json({ error: 'A senha atual está incorreta.' });
    }
    const passwordHash = await hashPassword(parsed.data.password);
    await db.update(state => {
      const account = state.users.find(item => item.id === req.user.id);
      if (account) {
        account.passwordHash = passwordHash;
        account.updatedAt = new Date().toISOString();
      }
      state.sessions = state.sessions.filter(item =>
        item.sess.userId !== req.user.id || item.sid === req.sessionID
      );
    });
    await auditEvent(req, 'password_changed', req.user.id);
    res.json({ message: 'Senha alterada. As outras sessões foram encerradas.' });
  } catch (error) {
    next(error);
  }
});

router.post('/mfa/setup/start', async (req, res, next) => {
  const userId = req.session.pendingAdminMfaUserId;
  if (!userId) return res.status(401).json({ error: 'Autenticação administrativa pendente.' });
  try {
    const user = await db.read(state => state.users.find(item =>
      item.id === userId && item.role === 'admin' && item.isBlocked !== true &&
      item.isPrimaryAdmin !== false && state.users.filter(candidate => candidate.role === 'admin').length === 1
    ));
    if (!user) return res.status(401).json({ error: 'Autenticação administrativa pendente.' });
    const secret = generateTotpSecret();
    req.session.pendingMfaSecret = encryptMfaSecret(secret);
    const label = encodeURIComponent(`Punhetômetro:${user.username}`);
    const issuer = encodeURIComponent('Punhetômetro');
    res.set('Cache-Control', 'no-store').json({
      secret,
      otpauthUrl: `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`
    });
  } catch (error) {
    next(error);
  }
});

router.post('/mfa/setup/confirm', async (req, res, next) => {
  const parsed = z.object({ totp: z.string().regex(/^\d{6}$/) }).safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed);
  const userId = req.session.pendingAdminMfaUserId;
  if (!userId || !req.session.pendingMfaSecret) return res.status(401).json({ error: 'Inicie a configuração MFA novamente.' });
  try {
    const encryptedSecret = req.session.pendingMfaSecret;
    if (!verifyTotp(decryptMfaSecret(encryptedSecret), parsed.data.totp)) {
      return res.status(400).json({ error: 'Código inválido.' });
    }
    const enabled = await db.update(state => {
      const user = state.users.find(item =>
        item.id === userId && item.role === 'admin' && item.isBlocked !== true &&
        item.isPrimaryAdmin !== false && state.users.filter(candidate => candidate.role === 'admin').length === 1
      );
      if (!user) return false;
      user.mfaSecretCiphertext = encryptedSecret;
      user.mfaEnabled = true;
      user.updatedAt = new Date().toISOString();
      return true;
    });
    if (!enabled) return res.status(401).json({ error: 'Autenticação administrativa pendente.' });
    await regenerateSession(req);
    req.session.userId = userId;
    const csrfToken = csrfForSession(req);
    req.user = { id: userId };
    await auditEvent(req, 'admin_mfa_enabled', userId);
    res.json({ message: 'MFA ativado.', csrfToken });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
