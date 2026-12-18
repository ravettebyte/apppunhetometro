'use strict';

const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

router.get('/mine', async (req, res, next) => {
  try {
    const group = await db.read(state => {
      const now = Date.now();
      const onlineCutoff = now - 2 * 60 * 1000;
      const onlineUserIds = new Set(state.sessions
        .filter(session => session.expire > now && session.lastSeenAt > onlineCutoff)
        .map(session => session.sess?.userId)
        .filter(Boolean));
      const membership = state.groupMembers.find(item =>
        item.userId === req.user.id && item.status === 'active'
      );
      if (!membership) return null;
      const record = state.groups.find(item => item.id === membership.groupId);
      if (!record) return null;
      const members = state.groupMembers
        .filter(item => item.groupId === record.id)
        .map(item => {
          const user = state.users.find(account => account.id === item.userId);
          const profile = state.profiles.find(entry => entry.userId === item.userId);
          return user && profile ? {
            id: user.id, username: user.username, displayName: user.displayName,
            color: profile.color, tags: profile.tags,
            hasAvatar: Boolean(profile.avatarObjectKey), status: item.status,
            isOnline: user.id === req.user.id || onlineUserIds.has(user.id)
          } : null;
        })
        .filter(Boolean)
        .sort((left, right) => left.displayName.localeCompare(right.displayName));
      return { id: record.id, name: record.name, members };
    });
    res.json({ group });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
