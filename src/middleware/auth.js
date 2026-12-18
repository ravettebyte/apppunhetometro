'use strict';

const db = require('../db');

async function requireAuth(req, res, next) {
  const userId = req.session.userId;
  if (!userId) return res.status(401).json({ error: 'Autenticação necessária.' });
  try {
    const user = await db.read(state => {
      const account = state.users.find(item => item.id === userId);
      const profile = state.profiles.find(item => item.userId === userId);
      if (!account || !profile) return null;
      const isPrimaryAdmin = account.role === 'admin' &&
        state.users.filter(item => item.role === 'admin').length === 1 &&
        account.isPrimaryAdmin !== false;
      return {
        id: account.id,
        email: account.email,
        username: account.username,
        display_name: account.displayName,
        role: account.role,
        email_verified_at: account.emailVerifiedAt,
        mfa_enabled: account.mfaEnabled,
        is_blocked: Boolean(account.isBlocked),
        is_primary_admin: isPrimaryAdmin,
        color: profile.color,
        avatar_object_key: profile.avatarObjectKey,
        tags: profile.tags
      };
    });
    if (!user || !user.email_verified_at || user.is_blocked) {
      req.session.destroy(() => {});
      return res.status(401).json({ error: 'Autenticação necessária.' });
    }
    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}

function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin' || !req.user.is_primary_admin) {
    return res.status(403).json({ error: 'Permissão administrativa necessária.' });
  }
  next();
}

module.exports = { requireAdmin, requireAuth };
