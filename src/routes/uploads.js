'use strict';

const express = require('express');
const crypto = require('node:crypto');
const { z } = require('zod');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const {
  createPrivateObjectUrl,
  deletePrivateObjects,
  hasPrivateS3Storage,
  readPrivateObject,
  savePrivateObject
} = require('../services/private-storage');

const router = express.Router();
router.use(requireAuth);
const allowedImageTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);

async function sendPrivateImage(objectKey, contentType, res) {
  if (hasPrivateS3Storage()) return res.status(404).json({ error: 'Arquivo não encontrado.' });
  const body = await readPrivateObject(objectKey);
  res.set({
    'Cache-Control': 'private, max-age=60',
    'Content-Type': allowedImageTypes.has(contentType) ? contentType : 'image/jpeg',
    'X-Content-Type-Options': 'nosniff'
  });
  return res.send(body);
}

router.post('/', express.raw({
  type: ['image/jpeg', 'image/png', 'image/webp'],
  limit: '5mb'
}), async (req, res, next) => {
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
    return res.status(400).json({ error: 'Envie uma imagem JPEG, PNG ou WebP.' });
  }
  const contentType = req.headers['content-type'];
  if (!allowedImageTypes.has(contentType)) return res.status(400).json({ error: 'Tipo de arquivo não permitido.' });
  try {
    const objectKey = `users/${req.user.id}/${crypto.randomUUID()}`;
    await savePrivateObject(objectKey, req.body, contentType);
    try {
      await db.update(state => {
        state.storedUploads.push({
          id: crypto.randomUUID(), ownerId: req.user.id, objectKey,
          contentType, byteSize: req.body.length, createdAt: new Date().toISOString()
        });
        const profile = state.profiles.find(item => item.userId === req.user.id);
        if (profile) {
          profile.avatarObjectKey = objectKey;
          profile.updatedAt = new Date().toISOString();
        }
      });
    } catch (error) {
      await deletePrivateObjects([objectKey]);
      throw error;
    }
    res.status(201).json({ objectKey });
  } catch (error) {
    next(error);
  }
});

router.get('/avatar', async (req, res, next) => {
  try {
    const avatar = await db.read(state => {
      const objectKey = state.profiles.find(item => item.userId === req.user.id)?.avatarObjectKey;
      const upload = state.storedUploads.find(item =>
        item.ownerId === req.user.id && item.objectKey === objectKey
      );
      return objectKey ? { objectKey, contentType: upload?.contentType || 'image/jpeg' } : null;
    });
    if (!avatar) return res.status(404).json({ error: 'Foto não encontrada.' });
    const url = await createPrivateObjectUrl(avatar.objectKey, '/api/uploads/avatar/content');
    res.json({ url, expiresIn: 300 });
  } catch (error) {
    next(error);
  }
});

router.get('/avatar/content', async (req, res, next) => {
  try {
    const avatar = await db.read(state => {
      const objectKey = state.profiles.find(item => item.userId === req.user.id)?.avatarObjectKey;
      const upload = state.storedUploads.find(item =>
        item.ownerId === req.user.id && item.objectKey === objectKey
      );
      return objectKey ? { objectKey, contentType: upload?.contentType || 'image/jpeg' } : null;
    });
    if (!avatar) return res.status(404).json({ error: 'Foto não encontrada.' });
    await sendPrivateImage(avatar.objectKey, avatar.contentType, res);
  } catch (error) {
    next(error);
  }
});

router.get('/members/:userId/avatar', async (req, res, next) => {
  const userId = z.string().uuid().safeParse(req.params.userId);
  if (!userId.success) return res.status(400).json({ error: 'Identificador inválido.' });
  try {
    const avatar = await db.read(state => {
      const requester = state.groupMembers.find(item =>
        item.userId === req.user.id && item.status === 'active'
      );
      const member = state.groupMembers.find(item =>
        item.userId === userId.data &&
        item.status === 'active' &&
        item.groupId === requester?.groupId
      );
      if (!requester || !member) return null;
      const objectKey = state.profiles.find(item => item.userId === userId.data)?.avatarObjectKey;
      const upload = state.storedUploads.find(item =>
        item.ownerId === userId.data && item.objectKey === objectKey
      );
      return objectKey ? { objectKey, contentType: upload?.contentType || 'image/jpeg' } : null;
    });
    if (!avatar) return res.status(404).json({ error: 'Foto não encontrada.' });
    const url = await createPrivateObjectUrl(
      avatar.objectKey,
      `/api/uploads/members/${encodeURIComponent(userId.data)}/avatar/content`
    );
    res.json({ url, expiresIn: 300 });
  } catch (error) {
    next(error);
  }
});

router.get('/members/:userId/avatar/content', async (req, res, next) => {
  const userId = z.string().uuid().safeParse(req.params.userId);
  if (!userId.success) return res.status(400).json({ error: 'Identificador inválido.' });
  try {
    const avatar = await db.read(state => {
      const requester = state.groupMembers.find(item =>
        item.userId === req.user.id && item.status === 'active'
      );
      const member = state.groupMembers.find(item =>
        item.userId === userId.data &&
        item.status === 'active' &&
        item.groupId === requester?.groupId
      );
      if (!requester || !member) return null;
      const objectKey = state.profiles.find(item => item.userId === userId.data)?.avatarObjectKey;
      const upload = state.storedUploads.find(item =>
        item.ownerId === userId.data && item.objectKey === objectKey
      );
      return objectKey ? { objectKey, contentType: upload?.contentType || 'image/jpeg' } : null;
    });
    if (!avatar) return res.status(404).json({ error: 'Foto não encontrada.' });
    await sendPrivateImage(avatar.objectKey, avatar.contentType, res);
  } catch (error) {
    next(error);
  }
});

router.get('/:id/content', async (req, res, next) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: 'Identificador inválido.' });
  try {
    const upload = await db.read(state => state.storedUploads.find(item =>
      item.id === id.data && item.ownerId === req.user.id
    ));
    if (!upload) return res.status(404).json({ error: 'Arquivo não encontrado.' });
    await sendPrivateImage(upload.objectKey, upload.contentType, res);
  } catch (error) {
    next(error);
  }
});

router.get('/:id/download', async (req, res, next) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: 'Identificador inválido.' });
  try {
    const upload = await db.read(state => state.storedUploads.find(item =>
      item.id === id.data && item.ownerId === req.user.id
    ));
    if (!upload) return res.status(404).json({ error: 'Arquivo não encontrado.' });
    const url = await createPrivateObjectUrl(upload.objectKey, `/api/uploads/${encodeURIComponent(upload.id)}/content`);
    res.json({ url, expiresIn: 300 });
  } catch (error) {
    next(error);
  }
});

router.delete('/:id', async (req, res, next) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: 'Identificador inválido.' });
  try {
    const objectKey = await db.update(state => {
      const index = state.storedUploads.findIndex(item =>
        item.id === id.data && item.ownerId === req.user.id
      );
      if (index < 0) return null;
      const [upload] = state.storedUploads.splice(index, 1);
      const profile = state.profiles.find(item =>
        item.userId === req.user.id && item.avatarObjectKey === upload.objectKey
      );
      if (profile) {
        profile.avatarObjectKey = null;
        profile.updatedAt = new Date().toISOString();
      }
      return upload.objectKey;
    });
    if (!objectKey) return res.status(404).json({ error: 'Arquivo não encontrado.' });
    await deletePrivateObjects([objectKey]);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

module.exports = router;
