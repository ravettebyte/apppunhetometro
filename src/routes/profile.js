'use strict';

const express = require('express');
const { randomUUID } = require('node:crypto');
const { z } = require('zod');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { isProfileColorInUse } = require('../services/profile-colors');

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const user = await db.read(state => {
      const account = state.users.find(item => item.id === req.user.id);
      const profile = state.profiles.find(item => item.userId === req.user.id);
      if (!account || !profile) return null;
      return {
        id: account.id, email: account.email, username: account.username,
        displayName: account.displayName, role: account.role,
        color: profile.color, tags: profile.tags,
        avatarObjectKey: profile.avatarObjectKey
      };
    });
    res.json({ profile: {
      id: user.id,
      email: user.email,
      username: user.username,
      displayName: user.displayName,
      role: user.role,
      color: user.color,
      tags: user.tags,
      avatarObjectKey: user.avatarObjectKey
    } });
  } catch (error) {
    next(error);
  }
});

router.patch('/', async (req, res, next) => {
  const parsed = z.object({
    displayName: z.string().trim().min(1).max(40).optional(),
    username: z.string().trim().min(3).max(24).regex(/^[a-zA-Z0-9_.]+$/).transform(value => value.toLowerCase()).optional(),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).transform(value => value.toLowerCase()).optional(),
    tags: z.array(z.string().trim().min(1).max(16)).max(5).optional(),
    avatarObjectKey: z.string().max(512).nullable().optional()
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Dados inválidos.' });

  try {
    const updated = await db.update(state => {
      const user = state.users.find(item => item.id === req.user.id);
      const profile = state.profiles.find(item => item.userId === req.user.id);
      if (!user || !profile) return false;
      if (parsed.data.username !== undefined && state.users.some(item =>
        item.id !== user.id && item.username === parsed.data.username
      )) {
        const conflict = new Error('Nome de usuário já está em uso.');
        conflict.status = 409;
        throw conflict;
      }
      if (parsed.data.color !== undefined && isProfileColorInUse(state, user.id, parsed.data.color)) {
        const conflict = new Error('Essa cor já está sendo usada por outra pessoa do grupo.');
        conflict.status = 409;
        throw conflict;
      }
      if (parsed.data.displayName !== undefined) user.displayName = parsed.data.displayName;
      if (parsed.data.username !== undefined) user.username = parsed.data.username;
      user.updatedAt = new Date().toISOString();
      if (parsed.data.color !== undefined) profile.color = parsed.data.color;
      if (parsed.data.tags !== undefined) profile.tags = parsed.data.tags;
      if (parsed.data.avatarObjectKey !== undefined) profile.avatarObjectKey = parsed.data.avatarObjectKey;
      profile.updatedAt = new Date().toISOString();
      return true;
    });
    if (!updated) return res.status(404).json({ error: 'Perfil não encontrado.' });
    res.json({ message: 'Perfil atualizado.' });
  } catch (error) {
    if (error.status === 409) return res.status(409).json({ error: error.message });
    next(error);
  }
});

router.post('/import', async (req, res, next) => {
  const parsed = z.object({
    name: z.string().trim().max(40).optional(),
    username: z.string().trim().min(3).max(24).regex(/^[a-zA-Z0-9_.]+$/).transform(value => value.toLowerCase()).optional(),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).transform(value => value.toLowerCase()).optional(),
    tags: z.array(z.string().trim().max(16)).max(5).optional(),
    regs: z.array(z.object({
      q: z.string().min(10).max(32),
      t: z.enum(['so', 'alguem', 'video']),
      g: z.enum(['pouco', 'muito']).optional(),
      link: z.string().max(2048).optional(),
      obs: z.string().max(5000).optional(),
      ex: z.boolean().optional()
    })).max(10000).optional()
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Dados locais inválidos.' });

  try {
    const importedCount = await db.update(state => {
      if (state.legacyImports.some(item => item.userId === req.user.id)) {
        const conflict = new Error('Os dados locais já foram importados.');
        conflict.status = 409;
        conflict.code = 'LEGACY_IMPORT_ALREADY_DONE';
        throw conflict;
      }
      const user = state.users.find(item => item.id === req.user.id);
      const profile = state.profiles.find(item => item.userId === req.user.id);
      if (!user || !profile) throw new Error('Perfil não encontrado.');
      if (parsed.data.color !== undefined && isProfileColorInUse(state, user.id, parsed.data.color)) {
        const conflict = new Error('Essa cor já está sendo usada por outra pessoa do grupo.');
        conflict.status = 409;
        throw conflict;
      }
      if (parsed.data.name !== undefined) user.displayName = parsed.data.name;
      if (parsed.data.username !== undefined && state.users.some(item =>
        item.id !== user.id && item.username === parsed.data.username
      )) {
        const conflict = new Error('Nome de usuário já está em uso.');
        conflict.status = 409;
        conflict.code = 'USERNAME_TAKEN';
        throw conflict;
      }
      if (parsed.data.username !== undefined) user.username = parsed.data.username;
      if (parsed.data.color !== undefined) profile.color = parsed.data.color;
      if (parsed.data.tags !== undefined) profile.tags = parsed.data.tags;
      user.updatedAt = profile.updatedAt = new Date().toISOString();

      const activeMembership = state.groupMembers.find(item =>
        item.userId === user.id && item.status === 'active'
      );
      let count = 0;
      for (const record of parsed.data.regs || []) {
        if (record.ex) continue;
        const occurredAt = new Date(record.q);
        if (!Number.isFinite(occurredAt.getTime())) continue;
        state.activities.push({
          id: randomUUID(), ownerId: user.id,
          groupId: activeMembership?.groupId || null,
          occurredAt: occurredAt.toISOString(), kind: record.t,
          orgasmLevel: record.g || null, privateLink: record.link || null,
          privateNote: record.obs || null, createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        });
        count += 1;
      }
      state.legacyImports.push({
        userId: user.id, importedAt: new Date().toISOString(), importedActivityCount: count
      });
      return count;
    });
    res.status(201).json({ importedActivityCount: importedCount });
  } catch (error) {
    if (error.status === 409) {
      return res.status(409).json({
        ...(error.code ? { code: error.code } : {}),
        error: error.message
      });
    }
    next(error);
  }
});

module.exports = router;
