'use strict';

const { randomBytes, randomUUID } = require('node:crypto');
const express = require('express');
const { z } = require('zod');
const { requireAdmin, requireAuth } = require('../middleware/auth');
const { databaseRateLimit } = require('../middleware/rate-limit');
const db = require('../db');
const { auditEvent } = require('../services/audit');
const { sendAccountEmail } = require('../services/email');
const { hashOpaqueToken, hashPassword, makeOpaqueToken } = require('../services/security-crypto');
const { deletePrivateObjects } = require('../services/private-storage');
const { nextAvailableProfileColor } = require('../services/profile-colors');
const config = require('../config');

const router = express.Router();
const emailSchema = z.string().trim().email().max(254).transform(value => value.toLowerCase());
const usernameSchema = z.string().trim().min(3).max(24).regex(/^[a-zA-Z0-9_.]+$/).transform(value => value.toLowerCase());
const passwordSchema = z.string().min(12).max(128);
const optionalEmailSchema = z.preprocess(
  value => value === '' ? null : value,
  z.string().trim().email().max(254).transform(value => value.toLowerCase()).nullable().optional()
);
router.use(requireAuth, requireAdmin);

function invalid(res, parsed) {
  return res.status(400).json({
    error: 'Dados inválidos.',
    fields: parsed.error.issues.map(issue => ({ field: issue.path.join('.'), message: issue.message }))
  });
}

function accountSummary(user, isPrimaryAdmin = false) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    email: user.email || null,
    role: user.role,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt || null,
    isBlocked: Boolean(user.isBlocked),
    isPrimaryAdmin
  };
}

function routeError(res, error, next) {
  if (error.status) return res.status(error.status).json({ error: error.message });
  return next(error);
}

router.get('/users', async (req, res, next) => {
  try {
    const users = await db.read(state => {
      const admins = state.users.filter(user => user.role === 'admin');
      return state.users
        .map(user => accountSummary(
          user,
          user.role === 'admin' && admins.length === 1 && user.isPrimaryAdmin !== false
        ))
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    });
    res.json({ users });
  } catch (error) {
    next(error);
  }
});

router.post('/users', databaseRateLimit({ limit: 10, windowSeconds: 3600, scope: 'admin-create-user' }), async (req, res, next) => {
  const parsed = z.object({
    username: usernameSchema,
    displayName: z.string().trim().min(1).max(40),
    password: passwordSchema,
    email: optionalEmailSchema
  }).safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed);
  try {
    const passwordHash = await hashPassword(parsed.data.password);
    const createdUser = await db.update(state => {
      const group = state.groups.find(item => item.createdBy === req.user.id);
      if (!group) {
        const conflict = new Error('O administrador não possui um grupo ativo.');
        conflict.status = 409;
        throw conflict;
      }
      const email = parsed.data.email || null;
      if (state.users.some(item =>
        item.username.toLowerCase() === parsed.data.username ||
        (email && item.email?.toLowerCase() === email)
      )) {
        const conflict = new Error('Nome de usuário ou e-mail já está em uso.');
        conflict.status = 409;
        throw conflict;
      }
      const now = new Date().toISOString();
      const user = {
        id: randomUUID(),
        email,
        username: parsed.data.username,
        displayName: parsed.data.displayName,
        passwordHash,
        role: 'member',
        isPrimaryAdmin: false,
        isBlocked: false,
        lastLoginAt: null,
        emailVerifiedAt: now,
        mfaSecretCiphertext: null,
        mfaEnabled: false,
        createdAt: now,
        updatedAt: now
      };
      state.users.push(user);
      state.profiles.push({
        userId: user.id, color: nextAvailableProfileColor(state, group.id),
        avatarObjectKey: null, tags: [], updatedAt: now
      });
      state.userSettings.push({
        userId: user.id, theme: 'system', nav_layout: 'side', sound_enabled: true,
        animation_enabled: true, large_text: false, high_contrast: false,
        chart_type: 'bars', gauge_type: 'pointer', consent_version: null,
        consented_at: null, updated_at: now
      });
      state.groupMembers.push({
        groupId: group.id, userId: user.id, status: 'active',
        invitedBy: req.user.id, joinedAt: now
      });
      return accountSummary(user);
    });
    await auditEvent(req, 'admin_user_created', createdUser.id);
    res.status(201).json({ user: createdUser });
  } catch (error) {
    routeError(res, error, next);
  }
});

router.patch('/users/:id', async (req, res, next) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const parsed = z.object({
    username: usernameSchema.optional(),
    displayName: z.string().trim().min(1).max(40).optional(),
    email: optionalEmailSchema
  }).refine(value => Object.values(value).some(item => item !== undefined), 'Informe algum campo para alterar.')
    .safeParse(req.body);
  if (!id.success || !parsed.success) return res.status(400).json({ error: 'Dados inválidos.' });
  try {
    const updatedUser = await db.update(state => {
      const user = state.users.find(item => item.id === id.data);
      if (!user) return null;
      if (user.role === 'admin') {
        const denied = new Error('A conta do administrador principal não pode ser alterada por este painel.');
        denied.status = 403;
        throw denied;
      }
      const username = parsed.data.username ?? user.username;
      const email = Object.hasOwn(parsed.data, 'email') ? parsed.data.email || null : user.email || null;
      if (state.users.some(item => item.id !== user.id && (
        item.username.toLowerCase() === username ||
        (email && item.email?.toLowerCase() === email)
      ))) {
        const conflict = new Error('Nome de usuário ou e-mail já está em uso.');
        conflict.status = 409;
        throw conflict;
      }
      if (parsed.data.username !== undefined) user.username = parsed.data.username;
      if (parsed.data.displayName !== undefined) user.displayName = parsed.data.displayName;
      if (Object.hasOwn(parsed.data, 'email')) {
        user.email = email;
        user.emailVerifiedAt = new Date().toISOString();
      }
      user.updatedAt = new Date().toISOString();
      return accountSummary(user);
    });
    if (!updatedUser) return res.status(404).json({ error: 'Usuário não encontrado.' });
    await auditEvent(req, 'admin_user_updated', id.data, { fields: Object.keys(parsed.data) });
    res.json({ user: updatedUser });
  } catch (error) {
    routeError(res, error, next);
  }
});

router.patch('/users/:id/status', async (req, res, next) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const parsed = z.object({ isBlocked: z.boolean() }).safeParse(req.body);
  if (!id.success || !parsed.success) return res.status(400).json({ error: 'Dados inválidos.' });
  try {
    const updatedUser = await db.update(state => {
      const user = state.users.find(item => item.id === id.data);
      if (!user) return null;
      if (user.role === 'admin') {
        const denied = new Error('O administrador principal não pode ser bloqueado.');
        denied.status = 403;
        throw denied;
      }
      user.isBlocked = parsed.data.isBlocked;
      user.updatedAt = new Date().toISOString();
      if (user.isBlocked) {
        state.sessions = state.sessions.filter(item => item.sess.userId !== user.id);
      }
      return accountSummary(user);
    });
    if (!updatedUser) return res.status(404).json({ error: 'Usuário não encontrado.' });
    await auditEvent(req, parsed.data.isBlocked ? 'admin_user_blocked' : 'admin_user_unblocked', id.data);
    res.json({ user: updatedUser });
  } catch (error) {
    routeError(res, error, next);
  }
});

router.post('/users/:id/password', databaseRateLimit({ limit: 5, windowSeconds: 3600, scope: 'admin-reset-user-password' }), async (req, res, next) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const parsed = z.object({ password: passwordSchema }).safeParse(req.body);
  if (!id.success || !parsed.success) return res.status(400).json({ error: 'Dados inválidos.' });
  try {
    const passwordHash = await hashPassword(parsed.data.password);
    const reset = await db.update(state => {
      const user = state.users.find(item => item.id === id.data);
      if (!user) return false;
      if (user.role === 'admin') {
        const denied = new Error('A senha do administrador principal não pode ser redefinida por este painel.');
        denied.status = 403;
        throw denied;
      }
      user.passwordHash = passwordHash;
      user.updatedAt = new Date().toISOString();
      for (const token of state.passwordResetTokens) {
        if (token.userId === user.id && !token.consumedAt) token.consumedAt = new Date().toISOString();
      }
      state.sessions = state.sessions.filter(item => item.sess.userId !== user.id);
      return true;
    });
    if (!reset) return res.status(404).json({ error: 'Usuário não encontrado.' });
    await auditEvent(req, 'admin_user_password_reset', id.data);
    res.json({ message: 'Senha redefinida. As sessões anteriores foram encerradas.' });
  } catch (error) {
    routeError(res, error, next);
  }
});

router.delete('/users/:id', async (req, res, next) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: 'Identificador inválido.' });
  try {
    const uploadKeys = await db.read(state => {
      const user = state.users.find(item => item.id === id.data);
      if (!user || user.role === 'admin') return null;
      return state.storedUploads
        .filter(item => item.ownerId === user.id)
        .map(item => item.objectKey);
    });
    if (!uploadKeys) {
      const userExists = await db.read(state => state.users.some(item => item.id === id.data));
      if (!userExists) return res.status(404).json({ error: 'Usuário não encontrado.' });
      return res.status(403).json({ error: 'O administrador principal não pode ser removido.' });
    }
    await deletePrivateObjects(uploadKeys);
    const deleted = await db.update(state => {
      const user = state.users.find(item => item.id === id.data);
      if (!user) return false;
      if (user.role === 'admin') {
        const denied = new Error('O administrador principal não pode ser removido.');
        denied.status = 403;
        throw denied;
      }
      const ownedGroupIds = new Set(state.groups
        .filter(group => group.createdBy === user.id)
        .map(group => group.id));
      const removedActivityIds = new Set(state.activities
        .filter(activity => activity.ownerId === user.id || ownedGroupIds.has(activity.groupId))
        .map(activity => activity.id));
      state.activities = state.activities.filter(activity => !removedActivityIds.has(activity.id));
      state.activityParticipants = state.activityParticipants.filter(item =>
        !removedActivityIds.has(item.activityId) && item.memberId !== user.id && item.invitedBy !== user.id
      );
      state.groups = state.groups.filter(group => !ownedGroupIds.has(group.id));
      state.groupMembers = state.groupMembers.filter(item =>
        item.userId !== user.id && !ownedGroupIds.has(item.groupId)
      );
      state.users = state.users.filter(item => item.id !== user.id);
      state.profiles = state.profiles.filter(item => item.userId !== user.id);
      state.userSettings = state.userSettings.filter(item => item.userId !== user.id);
      state.storedUploads = state.storedUploads.filter(item => item.ownerId !== user.id);
      state.passwordResetTokens = state.passwordResetTokens.filter(item => item.userId !== user.id);
      state.emailVerificationTokens = state.emailVerificationTokens.filter(item => item.userId !== user.id);
      state.sessions = state.sessions.filter(item => item.sess.userId !== user.id);
      state.legacyImports = state.legacyImports.filter(item => item.userId !== user.id);
      return true;
    });
    if (!deleted) return res.status(404).json({ error: 'Usuário não encontrado.' });
    await auditEvent(req, 'admin_user_deleted', id.data);
    res.status(204).end();
  } catch (error) {
    routeError(res, error, next);
  }
});

async function sendInvitation(user) {
  const token = makeOpaqueToken();
  await db.update(state => {
    for (const entry of state.passwordResetTokens) {
      if (entry.userId === user.id && !entry.consumedAt) entry.consumedAt = new Date().toISOString();
    }
    state.passwordResetTokens.push({
      id: randomUUID(),
      userId: user.id,
      tokenHash: hashOpaqueToken(token),
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
      consumedAt: null,
      createdAt: new Date().toISOString()
    });
  });
  const link = `${config.APP_ORIGIN}/?reset=${encodeURIComponent(token)}`;
  await sendAccountEmail({
    to: user.email,
    subject: 'Ative sua conta no Punhetômetro',
    text: `O administrador convidou você para o Punhetômetro. Defina uma senha e confirme seu e-mail neste link, válido por 24 horas:\n\n${link}\n\nSe você não esperava este convite, ignore esta mensagem.`
  });
}

router.get('/members', async (req, res, next) => {
  try {
    const members = await db.read(state => {
      const activeGroup = state.groupMembers.find(item =>
        item.userId === req.user.id && item.status === 'active'
      );
      const group = state.groups.find(item =>
        item.id === activeGroup?.groupId && item.createdBy === req.user.id
      );
      if (!group) return [];
      return state.groupMembers
        .filter(item => item.groupId === group.id && item.userId !== req.user.id)
        .map(membership => {
          const user = state.users.find(item => item.id === membership.userId);
          const profile = state.profiles.find(item => item.userId === membership.userId);
          if (!user || !profile) return null;
          return {
            id: user.id, username: user.username, display_name: user.displayName,
            email: user.email, email_verified_at: user.emailVerifiedAt,
            membership_status: membership.status, color: profile.color
          };
        })
        .filter(Boolean)
        .sort((left, right) => left.display_name.localeCompare(right.display_name));
    });
    res.json({ members });
  } catch (error) {
    next(error);
  }
});

router.post('/members', databaseRateLimit({ limit: 10, windowSeconds: 3600, scope: 'admin-create-member' }), async (req, res, next) => {
  const parsed = z.object({
    email: emailSchema,
    username: usernameSchema,
    displayName: z.string().trim().min(1).max(40)
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({
    error: 'Dados inválidos.',
    fields: parsed.error.issues.map(issue => ({ field: issue.path.join('.'), message: issue.message }))
  });

  let createdUser;
  try {
    createdUser = await db.update(async state => {
      const membership = state.groupMembers.find(item =>
        item.userId === req.user.id && item.status === 'active'
      );
      const group = state.groups.find(item =>
        item.id === membership?.groupId && item.createdBy === req.user.id
      );
      if (!group) {
        const conflict = new Error('O administrador não possui um grupo ativo.');
        conflict.status = 409;
        throw conflict;
      }
      if (state.users.some(item =>
        item.email === parsed.data.email || item.username === parsed.data.username
      )) {
        const conflict = new Error('E-mail ou nome de usuário já está em uso.');
        conflict.status = 409;
        throw conflict;
      }
      const now = new Date().toISOString();
      const user = {
        id: randomUUID(), email: parsed.data.email, username: parsed.data.username,
        displayName: parsed.data.displayName,
        passwordHash: await hashPassword(randomBytes(32).toString('base64url')),
        role: 'member', emailVerifiedAt: null, mfaSecretCiphertext: null,
        mfaEnabled: false, createdAt: now, updatedAt: now
      };
      state.users.push(user);
      state.profiles.push({
        userId: user.id, color: nextAvailableProfileColor(state, group.id),
        avatarObjectKey: null, tags: [], updatedAt: now
      });
      state.userSettings.push({
        userId: user.id, theme: 'system', nav_layout: 'side', sound_enabled: true,
        animation_enabled: true, large_text: false, high_contrast: false,
        chart_type: 'bars', gauge_type: 'pointer', consent_version: null,
        consented_at: null, updated_at: now
      });
      state.groupMembers.push({
        groupId: group.id, userId: user.id, status: 'invited',
        invitedBy: req.user.id, joinedAt: null
      });
      return { id: user.id, email: user.email, username: user.username, display_name: user.displayName };
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    return next(error);
  }

  try {
    await sendInvitation(createdUser);
    await auditEvent(req, 'admin_member_invited', createdUser.id);
    res.status(201).json({ member: createdUser, invitationSent: true });
  } catch (error) {
    console.error('Convite de membro criado, mas o envio falhou:', error.message);
    await auditEvent(req, 'admin_member_invitation_delivery_failed', createdUser.id);
    res.status(201).json({
      member: createdUser,
      invitationSent: false,
      message: 'A conta foi criada, mas o convite não foi enviado. Verifique o serviço de e-mail e tente reenviar.'
    });
  }
});

router.post('/members/:id/resend-invitation', databaseRateLimit({ limit: 5, windowSeconds: 3600, scope: 'admin-resend-invitation' }), async (req, res, next) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: 'Identificador inválido.' });
  try {
    const user = await db.read(state => {
      const membership = state.groupMembers.find(item =>
        item.userId === id.data && item.status === 'invited'
      );
      const group = state.groups.find(item =>
        item.id === membership?.groupId && item.createdBy === req.user.id
      );
      const account = state.users.find(item =>
        item.id === id.data && item.role === 'member' && !item.emailVerifiedAt
      );
      return group && account ? { id: account.id, email: account.email } : null;
    });
    if (!user) return res.status(404).json({ error: 'Convite pendente não encontrado.' });
    await sendInvitation(user);
    await auditEvent(req, 'admin_member_invitation_resent', user.id);
    res.status(202).json({ message: 'Convite reenviado.' });
  } catch (error) {
    next(error);
  }
});

router.post('/members/:id/reset-password', databaseRateLimit({ limit: 5, windowSeconds: 3600, scope: 'admin-reset-member-password' }), async (req, res, next) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: 'Identificador inválido.' });
  try {
    const user = await db.read(state => {
      const membership = state.groupMembers.find(item =>
        item.userId === id.data && item.status === 'active'
      );
      const group = state.groups.find(item =>
        item.id === membership?.groupId && item.createdBy === req.user.id
      );
      const account = state.users.find(item => item.id === id.data && item.role === 'member');
      return group && account ? { id: account.id, email: account.email } : null;
    });
    if (!user) return res.status(404).json({ error: 'Membro ativo não encontrado.' });

    const token = makeOpaqueToken();
    await db.update(state => {
      for (const entry of state.passwordResetTokens) {
        if (entry.userId === user.id && !entry.consumedAt) entry.consumedAt = new Date().toISOString();
      }
      state.passwordResetTokens.push({
        id: randomUUID(), userId: user.id, tokenHash: hashOpaqueToken(token),
        expiresAt: Date.now() + 60 * 60 * 1000, consumedAt: null,
        createdAt: new Date().toISOString()
      });
    });
    const link = `${config.APP_ORIGIN}/?reset=${encodeURIComponent(token)}`;
    await sendAccountEmail({
      to: user.email,
      subject: 'Redefina sua senha',
      text: `O administrador solicitou uma redefinição da sua senha. Defina uma nova senha neste link, válido por uma hora:\n\n${link}\n\nSe você não esperava esta mensagem, ignore-a.`
    });
    await auditEvent(req, 'admin_member_password_reset_requested', user.id);
    res.status(202).json({ message: 'Instruções de redefinição enviadas por e-mail.' });
  } catch (error) {
    next(error);
  }
});

router.delete('/members/:id', async (req, res, next) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: 'Identificador inválido.' });
  try {
    const revoked = await db.update(state => {
      const membershipIndex = state.groupMembers.findIndex(item =>
        item.userId === id.data && item.status === 'invited' &&
        state.groups.some(group => group.id === item.groupId && group.createdBy === req.user.id)
      );
      if (membershipIndex < 0) return false;
      state.groupMembers.splice(membershipIndex, 1);
      if (!state.groupMembers.some(item => item.userId === id.data)) {
        state.users = state.users.filter(item => item.id !== id.data);
        state.profiles = state.profiles.filter(item => item.userId !== id.data);
        state.userSettings = state.userSettings.filter(item => item.userId !== id.data);
      }
      return true;
    });
    if (!revoked) return res.status(404).json({ error: 'Convite pendente não encontrado.' });
    await auditEvent(req, 'admin_member_invitation_revoked', id.data);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

module.exports = router;
