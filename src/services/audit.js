'use strict';

const { createHmac, randomUUID } = require('node:crypto');
const config = require('../config');
const db = require('../db');

async function auditEvent(req, eventType, targetUserId = null, details = {}) {
  const ipFingerprint = req.ip
    ? createHmac('sha256', config.RATE_LIMIT_SECRET).update(req.ip).digest('hex')
    : null;
  await db.update(state => {
    state.securityAuditEvents.push({
      id: randomUUID(),
      actorUserId: req.user?.id || null,
      targetUserId,
      eventType,
      ipFingerprint,
      details,
      createdAt: new Date().toISOString()
    });
  });
}

module.exports = { auditEvent };
