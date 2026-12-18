'use strict';

const { randomBytes, timingSafeEqual } = require('node:crypto');
const config = require('../config');

function csrfToken(req, res) {
  if (!req.session.csrfToken) {
    req.session.csrfToken = randomBytes(32).toString('base64url');
  }
  res.set('Cache-Control', 'no-store');
  res.json({ csrfToken: req.session.csrfToken });
}

function csrfProtection(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();

  const origin = req.get('origin');
  const requestOrigin = `${req.protocol}://${req.get('host')}`;
  if (origin && origin !== req.app.locals.appOrigin &&
      (config.isProduction || origin !== requestOrigin)) {
    return res.status(403).json({ error: 'Origem não permitida.' });
  }

  const supplied = req.get('x-csrf-token');
  const expected = req.session.csrfToken;
  if (!supplied || !expected) return res.status(403).json({ error: 'Token CSRF ausente ou inválido.' });

  const suppliedBuffer = Buffer.from(supplied);
  const expectedBuffer = Buffer.from(expected);
  if (suppliedBuffer.length !== expectedBuffer.length || !timingSafeEqual(suppliedBuffer, expectedBuffer)) {
    return res.status(403).json({ error: 'Token CSRF ausente ou inválido.' });
  }
  next();
}

module.exports = { csrfProtection, csrfToken };
