'use strict';

const { createHmac } = require('node:crypto');
const config = require('../config');
const db = require('../db');

function fingerprint(value) {
  return createHmac('sha256', config.RATE_LIMIT_SECRET).update(String(value)).digest('hex').slice(0, 40);
}

function databaseRateLimit({ limit, windowSeconds, scope }) {
  return async function rateLimit(req, res, next) {
    const identity = req.body && (req.body.email || req.body.username || req.body.identity);
    const bucket = `${scope}:${fingerprint(req.ip)}:${identity ? fingerprint(String(identity).trim().toLowerCase()) : 'all'}`;
    try {
      const current = await db.update(state => {
        const now = Date.now();
        const windowStart = Math.floor(now / (windowSeconds * 1000)) * windowSeconds * 1000;
        let record = state.rateLimitWindows.find(item => item.bucketKey === bucket);
        if (!record) {
          record = { bucketKey: bucket, windowStart, requestCount: 0 };
          state.rateLimitWindows.push(record);
        }
        if (record.windowStart !== windowStart) {
          record.windowStart = windowStart;
          record.requestCount = 0;
        }
        record.requestCount += 1;
        return { ...record };
      });
      if (current.requestCount > limit) {
        const retryAfter = Math.max(1, Math.ceil((current.windowStart + windowSeconds * 1000 - Date.now()) / 1000));
        res.set('Retry-After', String(retryAfter));
        return res.status(429).json({ error: 'Muitas requisições. Tente novamente mais tarde.' });
      }
      next();
    } catch (error) {
      console.error('Rate limiter indisponível:', error.message);
      res.status(503).json({ error: 'Serviço temporariamente indisponível.' });
    }
  };
}

module.exports = { databaseRateLimit };
