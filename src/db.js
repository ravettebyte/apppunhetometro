'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const config = require('./config');
const { normalizeProfileColors } = require('./services/profile-colors');

const emptyState = () => ({
  version: 1,
  users: [],
  groups: [],
  groupMembers: [],
  profiles: [],
  userSettings: [],
  activities: [],
  activityParticipants: [],
  emailVerificationTokens: [],
  passwordResetTokens: [],
  securityAuditEvents: [],
  storedUploads: [],
  rateLimitWindows: [],
  legacyImports: [],
  sessions: []
});

const databasePath = config.jsonDbPath;
const useBlobs = Boolean(process.env.NETLIFY || process.env.NETLIFY_BLOBS_CONTEXT);
const blobKey = 'data.json';
let blobStore;
function store() {
  if (!blobStore) {
    const { getStore } = require('@netlify/blobs');
    blobStore = getStore({ name: 'punhetometro-db', consistency: 'strong' });
  }
  return blobStore;
}
let writes = Promise.resolve();

async function readText() {
  if (!useBlobs) return fs.readFile(databasePath, 'utf8');
  const text = await store().get(blobKey, { type: 'text' });
  if (text === null) throw Object.assign(new Error('not found'), { code: 'ENOENT' });
  return text;
}

async function load() {
  try {
    const text = await readText();
    const parsed = JSON.parse(text);
    if (!parsed || parsed.version !== 1) {
      throw new Error('O arquivo JSON contém uma versão de banco incompatível.');
    }
    const defaults = emptyState();
    for (const key of Object.keys(defaults)) {
      if (key !== 'version' && !Array.isArray(parsed[key])) {
        throw new Error(`O arquivo JSON está incompleto ou inválido (${key}).`);
      }
    }
    return parsed;
  } catch (error) {
    if (error.code === 'ENOENT') return emptyState();
    throw error;
  }
}

async function save(state) {
  if (useBlobs) {
    await store().set(blobKey, JSON.stringify(state));
    return;
  }
  await fs.mkdir(path.dirname(databasePath), { recursive: true });
  const temporaryPath = `${databasePath}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporaryPath, `${JSON.stringify(state, null, 2)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
      flag: 'wx'
    });
    await fs.rename(temporaryPath, databasePath);
  } catch (error) {
    await fs.rm(temporaryPath, { force: true }).catch(() => {});
    throw error;
  }
}

async function read(select) {
  await writes;
  const state = await load();
  return select ? select(state) : state;
}

function update(change) {
  const operation = writes.then(async () => {
    const state = await load();
    const result = await change(state);
    normalizeProfileColors(state);
    await save(state);
    return result;
  });
  writes = operation.catch(() => {});
  return operation;
}

function getSession(sid) {
  return read(state => {
    const record = state.sessions.find(item => item.sid === sid);
    if (!record || record.expire <= Date.now()) return null;
    return record.sess;
  });
}

function setSession(sid, sess) {
  return update(state => {
    const expire = sess.cookie && sess.cookie.expires
      ? new Date(sess.cookie.expires).getTime()
      : Date.now() + 8 * 60 * 60 * 1000;
    const existing = state.sessions.find(item => item.sid === sid);
    const lastSeenAt = Date.now();
    if (existing) Object.assign(existing, { sess, expire, lastSeenAt });
    else state.sessions.push({ sid, sess, expire, lastSeenAt });
  });
}

function touchSession(sid, sess) {
  return setSession(sid, sess);
}

function destroySession(sid) {
  return update(state => {
    state.sessions = state.sessions.filter(item => item.sid !== sid);
  });
}

function destroyUserSessions(userId, exceptSid) {
  return update(state => {
    state.sessions = state.sessions.filter(item =>
      item.sess.userId !== userId || (exceptSid && item.sid === exceptSid)
    );
  });
}

module.exports = {
  read,
  update,
  getSession,
  setSession,
  touchSession,
  destroySession,
  destroyUserSessions,
  end: async () => writes
};
