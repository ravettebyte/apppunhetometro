'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { randomBytes, randomUUID } = require('node:crypto');

const databasePath = path.join(os.tmpdir(), `punhetometro-test-${randomUUID()}.json`);
process.env.NODE_ENV = 'test';
process.env.APP_ORIGIN ||= 'http://127.0.0.1';
process.env.SESSION_SECRET ||= 'test-session-secret-32-characters-long';
process.env.RATE_LIMIT_SECRET ||= 'test-rate-limit-secret-32-chars-long';
process.env.JSON_DB_PATH = databasePath;

const db = require('../src/db');

function findRouteHandler(router, routePath, method) {
  const layer = router.stack.find(item =>
    item.route && item.route.path === routePath && item.route.methods[method]
  );
  assert.ok(layer, `${method.toUpperCase()} ${routePath} is registered`);
  return layer.route.stack[layer.route.stack.length - 1].handle;
}

function invokeHandler(handler, req) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = callback => value => {
      if (settled) return;
      settled = true;
      callback(value);
    };
    const complete = finish(resolve);
    const fail = finish(reject);
    const res = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        complete({ status: this.statusCode, body, req });
        return this;
      },
      send(body) {
        complete({ status: this.statusCode, body, req });
        return this;
      },
      end() {
        complete({ status: this.statusCode, req });
        return this;
      },
      set() {
        return this;
      }
    };
    const next = error => error ? fail(error) : complete({ status: 200, req });
    Promise.resolve(handler(req, res, next)).catch(next);
  });
}

test.after(async () => {
  await db.end();
  await fs.rm(databasePath, { force: true });
  const files = await fs.readdir(path.dirname(databasePath));
  await Promise.all(files
    .filter(file => file.startsWith(`${path.basename(databasePath)}.`) && file.endsWith('.tmp'))
    .map(file => fs.rm(path.join(path.dirname(databasePath), file), { force: true })));
});

test('JSON guarda alterações de forma serializada e persistente', async () => {
  await Promise.all(Array.from({ length: 20 }, (_, index) =>
    db.update(state => {
      state.securityAuditEvents.push({ id: String(index) });
    })
  ));
  const state = await db.read();
  assert.equal(state.securityAuditEvents.length, 20);
  assert.equal(state.version, 1);
  assert.equal(JSON.parse(await fs.readFile(databasePath, 'utf8')).securityAuditEvents.length, 20);
});

test('sessões ficam salvas no arquivo e podem ser invalidadas', async () => {
  await db.setSession('session-id', { userId: 'user-id', cookie: {} });
  assert.deepEqual(await db.getSession('session-id'), { userId: 'user-id', cookie: {} });
  assert.ok(Number.isFinite(await db.read(state =>
    state.sessions.find(item => item.sid === 'session-id').lastSeenAt
  )));
  await db.destroyUserSessions('user-id');
  assert.equal(await db.getSession('session-id'), null);
});

test('rate limit persiste contadores sem depender de SQL', async () => {
  const { databaseRateLimit } = require('../src/middleware/rate-limit');
  const limit = databaseRateLimit({ limit: 1, windowSeconds: 60, scope: 'test' });
  let allowed = 0;
  let blocked = 0;
  const request = { ip: '127.0.0.1', body: { email: 'test@example.com' } };
  const response = {
    set() {},
    status(code) {
      this.code = code;
      return this;
    },
    json() {
      blocked += 1;
    }
  };
  await limit(request, response, () => { allowed += 1; });
  await limit(request, response, () => { allowed += 1; });
  assert.equal(allowed, 1);
  assert.equal(blocked, 1);
  assert.equal(response.code, 429);
});

test('cores repetidas no mesmo grupo são substituídas por cores exclusivas', async () => {
  const userIds = [randomUUID(), randomUUID()];
  const groupId = randomUUID();
  const now = new Date().toISOString();
  await db.update(state => {
    state.users.push(...userIds.map((id, index) => ({
      id, username: `coloruser${index}`, displayName: `Color User ${index}`, createdAt: now
    })));
    state.profiles.push(...userIds.map(userId => ({
      userId, color: '#ff168d', avatarObjectKey: null, tags: [], updatedAt: now
    })));
    state.groups.push({ id: groupId, name: 'Color Group' });
    state.groupMembers.push(...userIds.map(userId => ({
      groupId, userId, status: 'active', joinedAt: now
    })));
  });

  try {
    const colors = await db.read(state => state.profiles
      .filter(profile => userIds.includes(profile.userId))
      .map(profile => profile.color));
    assert.equal(colors.length, 2);
    assert.equal(new Set(colors).size, 2);
  } finally {
    await db.update(state => {
      state.users = state.users.filter(user => !userIds.includes(user.id));
      state.profiles = state.profiles.filter(profile => !userIds.includes(profile.userId));
      state.groupMembers = state.groupMembers.filter(item => item.groupId !== groupId);
      state.groups = state.groups.filter(item => item.id !== groupId);
    });
  }
});

test('perfil rejeita cor já usada por outra pessoa do mesmo grupo', async () => {
  const profileRouter = require('../src/routes/profile');
  const userIds = [randomUUID(), randomUUID()];
  const groupId = randomUUID();
  const now = new Date().toISOString();
  await db.update(state => {
    state.users.push(...userIds.map((id, index) => ({
      id, username: `uniqueuser${index}`, displayName: `Unique User ${index}`, createdAt: now
    })));
    state.profiles.push(
      { userId: userIds[0], color: '#ff168d', avatarObjectKey: null, tags: [], updatedAt: now },
      { userId: userIds[1], color: '#ff4d9d', avatarObjectKey: null, tags: [], updatedAt: now }
    );
    state.groups.push({ id: groupId, name: 'Unique Color Group' });
    state.groupMembers.push(...userIds.map(userId => ({
      groupId, userId, status: 'active', joinedAt: now
    })));
  });

  try {
    const patchProfile = findRouteHandler(profileRouter, '/', 'patch');
    const conflict = await invokeHandler(patchProfile, {
      user: { id: userIds[0] }, body: { color: '#FF4D9D' }
    });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body.error, 'Essa cor já está sendo usada por outra pessoa do grupo.');

    const updated = await invokeHandler(patchProfile, {
      user: { id: userIds[0] }, body: { color: '#34a7db' }
    });
    assert.equal(updated.status, 200);
    assert.equal(await db.read(state => state.profiles.find(profile =>
      profile.userId === userIds[0]
    ).color), '#34a7db');

    const importConflict = await invokeHandler(findRouteHandler(profileRouter, '/import', 'post'), {
      user: { id: userIds[0] }, body: { color: '#FF4D9D' }
    });
    assert.equal(importConflict.status, 409);
    assert.equal(await db.read(state => state.profiles.find(profile =>
      profile.userId === userIds[0]
    ).color), '#34a7db');
  } finally {
    await db.update(state => {
      state.users = state.users.filter(user => !userIds.includes(user.id));
      state.profiles = state.profiles.filter(profile => !userIds.includes(profile.userId));
      state.groupMembers = state.groupMembers.filter(item => item.groupId !== groupId);
      state.groups = state.groups.filter(item => item.id !== groupId);
    });
  }
});

test('CSRF aceita a origem atual em desenvolvimento e rejeita origens cruzadas', async () => {
  const { csrfProtection } = require('../src/middleware/csrf');
  const token = 'csrf-test-token';
  const makeRequest = origin => ({
    method: 'POST',
    protocol: 'http',
    session: { csrfToken: token },
    app: { locals: { appOrigin: 'http://127.0.0.1:8000' } },
    get(name) {
      return {
        origin,
        host: '192.168.0.5:8000',
        'x-csrf-token': token
      }[name.toLowerCase()];
    }
  });

  assert.equal((await invokeHandler(csrfProtection, makeRequest('http://192.168.0.5:8000'))).status, 200);
  assert.equal((await invokeHandler(csrfProtection, makeRequest('https://attacker.example'))).status, 403);
});

test('página de grupo informa presença recente sem marcar sessões expiradas como online', async () => {
  const groupsRouter = require('../src/routes/groups');
  const requesterId = randomUUID();
  const onlineId = randomUUID();
  const idleId = randomUUID();
  const expiredId = randomUUID();
  const groupId = randomUUID();
  const now = Date.now();
  const createdAt = new Date(now).toISOString();
  const userIds = [requesterId, onlineId, idleId, expiredId];
  await db.update(state => {
    state.users.push(...userIds.map((id, index) => ({
      id, username: `presence${index}`, displayName: `Presence ${index}`, createdAt
    })));
    state.profiles.push(...userIds.map((userId, index) => ({
      userId, color: ['#ff168d', '#ff6fb5', '#e74690', '#d94fd0'][index], tags: []
    })));
    state.groups.push({ id: groupId, name: 'Presence Group' });
    state.groupMembers.push(...userIds.map(userId => ({ groupId, userId, status: 'active' })));
    state.sessions.push(
      { sid: randomUUID(), sess: { userId: onlineId }, expire: now + 60_000, lastSeenAt: now },
      { sid: randomUUID(), sess: { userId: idleId }, expire: now + 60_000, lastSeenAt: now - 3 * 60_000 },
      { sid: randomUUID(), sess: { userId: expiredId }, expire: now - 1, lastSeenAt: now - 1 }
    );
  });

  try {
    const response = await invokeHandler(findRouteHandler(groupsRouter, '/mine', 'get'), {
      user: { id: requesterId }
    });
    const membersById = new Map(response.body.group.members.map(member => [member.id, member]));
    assert.equal(membersById.get(requesterId).isOnline, true);
    assert.equal(membersById.get(onlineId).isOnline, true);
    assert.equal(membersById.get(idleId).isOnline, false);
    assert.equal(membersById.get(expiredId).isOnline, false);
  } finally {
    await db.update(state => {
      state.users = state.users.filter(user => !userIds.includes(user.id));
      state.profiles = state.profiles.filter(profile => !userIds.includes(profile.userId));
      state.groupMembers = state.groupMembers.filter(item => item.groupId !== groupId);
      state.groups = state.groups.filter(item => item.id !== groupId);
      state.sessions = state.sessions.filter(session => !userIds.includes(session.sess.userId));
    });
  }
});

test('armazenamento de fotos local no modo de desenvolvimento é privado e persistente', async t => {
  const storage = require('../src/services/private-storage');
  if (storage.hasPrivateS3Storage()) {
    t.skip('O teste de armazenamento local não se aplica quando S3 está configurado.');
    return;
  }
  const userId = randomUUID();
  const key = `users/${userId}/${randomUUID()}`;
  const content = Buffer.from('imagem de teste privada');
  try {
    await storage.savePrivateObject(key, content, 'image/jpeg');
    assert.deepEqual(await storage.readPrivateObject(key), content);
    assert.equal(await storage.createPrivateObjectUrl(key, '/api/uploads/avatar/content'), '/api/uploads/avatar/content');
  } finally {
    await storage.deletePrivateObjects([key]);
    try {
      await fs.rmdir(path.join(os.tmpdir(), 'uploads', 'private', 'users', userId));
    } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ENOTEMPTY') throw error;
    }
  }
});

test('fotos locais só podem ser vistas pelo dono ou por membros do mesmo grupo', async t => {
  const storage = require('../src/services/private-storage');
  if (storage.hasPrivateS3Storage()) {
    t.skip('O teste de armazenamento local não se aplica quando S3 está configurado.');
    return;
  }
  const uploadRouter = require('../src/routes/uploads');
  const ownerId = randomUUID();
  const memberId = randomUUID();
  const outsiderId = randomUUID();
  const groupId = randomUUID();
  const now = new Date().toISOString();
  await db.update(state => {
    state.profiles.push(
      { userId: ownerId, color: '#ff168d', avatarObjectKey: null, tags: [], updatedAt: now },
      { userId: memberId, color: '#ff6fb5', avatarObjectKey: null, tags: [], updatedAt: now }
    );
    state.groupMembers.push(
      { groupId, userId: ownerId, status: 'active' },
      { groupId, userId: memberId, status: 'active' }
    );
  });
  let uploadId;
  try {
    const uploaded = await invokeHandler(findRouteHandler(uploadRouter, '/', 'post'), {
      user: { id: ownerId },
      headers: { 'content-type': 'image/jpeg' },
      body: Buffer.from('private-avatar')
    });
    assert.equal(uploaded.status, 201);
    const upload = await db.read(state => state.storedUploads.find(item =>
      item.ownerId === ownerId && item.objectKey === uploaded.body.objectKey
    ));
    uploadId = upload.id;

    const ownAvatar = await invokeHandler(findRouteHandler(uploadRouter, '/avatar', 'get'), {
      user: { id: ownerId }
    });
    assert.equal(ownAvatar.body.url, '/api/uploads/avatar/content');
    const ownContent = await invokeHandler(findRouteHandler(uploadRouter, '/avatar/content', 'get'), {
      user: { id: ownerId }
    });
    assert.deepEqual(ownContent.body, Buffer.from('private-avatar'));

    const groupAvatar = await invokeHandler(findRouteHandler(uploadRouter, '/members/:userId/avatar', 'get'), {
      user: { id: memberId }, params: { userId: ownerId }
    });
    assert.equal(groupAvatar.body.url, `/api/uploads/members/${ownerId}/avatar/content`);
    const groupContent = await invokeHandler(findRouteHandler(uploadRouter, '/members/:userId/avatar/content', 'get'), {
      user: { id: memberId }, params: { userId: ownerId }
    });
    assert.deepEqual(groupContent.body, Buffer.from('private-avatar'));
    const outsiderAvatar = await invokeHandler(findRouteHandler(uploadRouter, '/members/:userId/avatar', 'get'), {
      user: { id: outsiderId }, params: { userId: ownerId }
    });
    assert.equal(outsiderAvatar.status, 404);
    const outsiderContent = await invokeHandler(findRouteHandler(uploadRouter, '/members/:userId/avatar/content', 'get'), {
      user: { id: outsiderId }, params: { userId: ownerId }
    });
    assert.equal(outsiderContent.status, 404);

    const deleted = await invokeHandler(findRouteHandler(uploadRouter, '/:id', 'delete'), {
      user: { id: ownerId }, params: { id: uploadId }
    });
    assert.equal(deleted.status, 204);
    assert.equal(await db.read(state => state.storedUploads.some(item => item.id === uploadId)), false);
  } finally {
    if (uploadId) await storage.deletePrivateObjects(await db.read(state =>
      state.storedUploads.filter(item => item.ownerId === ownerId).map(item => item.objectKey)
    ));
    try {
      await fs.rmdir(path.join(os.tmpdir(), 'uploads', 'private', 'users', ownerId));
    } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ENOTEMPTY') throw error;
    }
  }
});

test('provisionamento grava administrador somente como hash no JSON', async () => {
  const adminDatabasePath = path.join(os.tmpdir(), `punhetometro-admin-${randomUUID()}.json`);
  const projectPath = path.resolve(__dirname, '..');
  const password = 'test-password-that-is-never-saved';
  const result = require('node:child_process').spawnSync(
    process.execPath,
    [path.join(projectPath, 'scripts', 'provision-admin.js')],
    {
      cwd: projectPath,
      encoding: 'utf8',
      env: {
        ...process.env,
        NODE_ENV: 'test',
        APP_ORIGIN: 'http://127.0.0.1',
        SESSION_SECRET: 'test-session-secret-32-characters-long',
        RATE_LIMIT_SECRET: 'test-rate-limit-secret-32-chars-long',
        MFA_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
        JSON_DB_PATH: adminDatabasePath,
        ADMIN_USERNAME: 'admin',
        ADMIN_DISPLAY_NAME: 'Test Admin',
        ADMIN_PASSWORD: password
      }
    }
  );
  try {
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const state = JSON.parse(await fs.readFile(adminDatabasePath, 'utf8'));
    assert.equal(state.users.length, 1);
    assert.equal(state.users[0].role, 'admin');
    assert.equal(state.users[0].email, null);
    assert.equal(state.users[0].isPrimaryAdmin, true);
    assert.notEqual(state.users[0].passwordHash, password);
    assert.equal(state.groups.length, 1);
    assert.equal(state.groupMembers[0].status, 'active');

    const rerun = require('node:child_process').spawnSync(
      process.execPath,
      [path.join(projectPath, 'scripts', 'provision-admin.js')],
      {
        cwd: projectPath,
        encoding: 'utf8',
        env: {
          ...process.env,
          NODE_ENV: 'test',
          APP_ORIGIN: 'http://127.0.0.1',
          SESSION_SECRET: 'test-session-secret-32-characters-long',
          RATE_LIMIT_SECRET: 'test-rate-limit-secret-32-chars-long',
          MFA_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
          JSON_DB_PATH: adminDatabasePath,
          ADMIN_USERNAME: 'admin',
          ADMIN_DISPLAY_NAME: 'Test Admin',
          ADMIN_PASSWORD: 'another-test-password-not-stored'
        }
      }
    );
    assert.equal(rerun.status, 0, rerun.stderr || rerun.stdout);
    const unchanged = JSON.parse(await fs.readFile(adminDatabasePath, 'utf8'));
    assert.equal(unchanged.users.length, 1);
    assert.equal(unchanged.users[0].passwordHash, state.users[0].passwordHash);
  } finally {
    await fs.rm(adminDatabasePath, { force: true });
  }
});

test('health live responde sem serviços externos', t => {
  let app;
  try {
    app = require('../src/app');
  } catch (error) {
    if (error.code === 'MODULE_NOT_FOUND') {
      t.skip('Dependências do servidor não instaladas.');
      return;
    }
    throw error;
  }
  const liveRoute = app.router.stack.find(layer =>
    layer.route && layer.route.path === '/health/live'
  );
  assert.ok(liveRoute, 'health live route is registered');
  const response = {
    json(value) {
      this.body = value;
      return this;
    }
  };
  liveRoute.route.stack[0].handle({}, response);
  assert.deepEqual(response.body, { status: 'live' });
});

test('administrador principal cria, edita, bloqueia, redefine e exclui usuários sem e-mail', async () => {
  const { hashPassword, verifyPassword } = require('../src/services/security-crypto');
  const adminRouter = require('../src/routes/admin');
  const authRouter = require('../src/routes/auth');
  const { requireAdmin, requireAuth } = require('../src/middleware/auth');
  const adminId = randomUUID();
  const groupId = randomUUID();
  const adminPassword = 'temporary-test-admin-password';
  const adminHash = await hashPassword(adminPassword);
  const now = new Date().toISOString();
  await db.update(state => {
    state.users.push({
      id: adminId, email: null, username: 'testadmin', displayName: 'Test Admin',
      passwordHash: adminHash, role: 'admin', isPrimaryAdmin: true,
      isBlocked: false, lastLoginAt: null, emailVerifiedAt: now,
      mfaSecretCiphertext: null, mfaEnabled: false, createdAt: now, updatedAt: now
    });
    state.profiles.push({
      userId: adminId, color: '#ff168d', avatarObjectKey: null, tags: [], updatedAt: now
    });
    state.groups.push({ id: groupId, name: 'Test group', createdBy: adminId, createdAt: now });
    state.groupMembers.push({
      groupId, userId: adminId, status: 'active', invitedBy: adminId, joinedAt: now
    });
    state.userSettings.push({
      userId: adminId, theme: 'system', nav_layout: 'side', sound_enabled: true,
      animation_enabled: true, large_text: false, high_contrast: false,
      chart_type: 'bars', gauge_type: 'pointer', updated_at: now
    });
  });
  const adminRequest = {
    user: { id: adminId, role: 'admin', mfa_enabled: true, is_primary_admin: true },
    ip: '127.0.0.1',
    params: {},
    body: {}
  };
  assert.equal(adminRouter.stack.some(layer => layer.route && layer.route.path === '/register'), false);
  assert.equal((await invokeHandler(requireAdmin, {
    user: { id: randomUUID(), role: 'admin', mfa_enabled: true, is_primary_admin: false }
  })).status, 403);
  assert.equal((await invokeHandler(requireAdmin, {
    user: { id: adminId, role: 'admin', mfa_enabled: false, is_primary_admin: true }
  })).status, 200);
  assert.equal((await invokeHandler(findRouteHandler(adminRouter, '/users', 'get'), adminRequest)).status, 200);
  assert.equal((await invokeHandler(findRouteHandler(adminRouter, '/users/:id', 'patch'), {
    ...adminRequest, params: { id: adminId }, body: { username: 'otheradmin' }
  })).status, 403);
  assert.equal((await invokeHandler(findRouteHandler(adminRouter, '/users/:id', 'delete'), {
    ...adminRequest, params: { id: adminId }
  })).status, 403);
  assert.equal((await invokeHandler(findRouteHandler(adminRouter, '/users/:id/status', 'patch'), {
    ...adminRequest, params: { id: adminId }, body: { isBlocked: true }
  })).status, 403);

  const createResponse = await invokeHandler(findRouteHandler(adminRouter, '/users', 'post'), {
    ...adminRequest,
    body: {
      username: 'groupuser', displayName: 'Group User',
      password: 'member-password-123', role: 'admin'
    }
  });
  assert.equal(createResponse.status, 201);
  const created = createResponse.body.user;
  assert.equal(created.email, null);
  assert.equal(created.isBlocked, false);
  assert.equal(created.role, 'member');
  assert.equal(Object.hasOwn(created, 'passwordHash'), false);
  assert.notEqual(await db.read(state => state.profiles.find(profile =>
    profile.userId === created.id
  ).color), '#ff168d');

  const login = async (username, password) => {
    const req = {
      body: { username, password },
      ip: '127.0.0.1',
      session: { regenerate(callback) { callback(null); } }
    };
    return invokeHandler(findRouteHandler(authRouter, '/login', 'post'), req);
  };
  const firstAdminLogin = await login('testadmin', adminPassword);
  assert.equal(firstAdminLogin.status, 200);
  assert.equal(firstAdminLogin.body.user.role, 'admin');
  let memberLogin = await login('groupuser', 'member-password-123');
  assert.equal(memberLogin.status, 200);
  assert.equal(memberLogin.body.user.email, null);
  assert.equal((await invokeHandler(requireAdmin, { user: memberLogin.req.user })).status, 403);
  assert.equal((await invokeHandler(requireAuth, {
    session: { userId: created.id, destroy(callback) { callback(null); } }
  })).status, 200);

  const editResponse = await invokeHandler(findRouteHandler(adminRouter, '/users/:id', 'patch'), {
    ...adminRequest,
    params: { id: created.id },
    body: { username: 'updateduser', displayName: 'Updated User', role: 'admin' }
  });
  assert.equal(editResponse.status, 200);

  const memberSid = `member-${randomUUID()}`;
  await db.setSession(memberSid, {
    userId: created.id,
    cookie: { expires: new Date(Date.now() + 60 * 60 * 1000).toISOString() }
  });
  const blockResponse = await invokeHandler(findRouteHandler(adminRouter, '/users/:id/status', 'patch'), {
    ...adminRequest,
    params: { id: created.id },
    body: { isBlocked: true }
  });
  assert.equal(blockResponse.status, 200);
  assert.equal(await db.getSession(memberSid), null);
  assert.equal((await invokeHandler(requireAuth, {
    session: { userId: created.id, destroy(callback) { callback(null); } }
  })).status, 401);
  assert.equal((await login('updateduser', 'member-password-123')).status, 401);

  assert.equal((await invokeHandler(findRouteHandler(adminRouter, '/users/:id/status', 'patch'), {
    ...adminRequest, params: { id: created.id }, body: { isBlocked: false }
  })).status, 200);
  memberLogin = await login('updateduser', 'member-password-123');
  assert.equal(memberLogin.status, 200);

  const newPassword = 'member-password-reset-456';
  const passwordSid = `password-${randomUUID()}`;
  await db.setSession(passwordSid, {
    userId: created.id,
    cookie: { expires: new Date(Date.now() + 60 * 60 * 1000).toISOString() }
  });
  const resetResponse = await invokeHandler(findRouteHandler(adminRouter, '/users/:id/password', 'post'), {
    ...adminRequest, params: { id: created.id }, body: { password: newPassword }
  });
  assert.equal(resetResponse.status, 200);
  assert.equal(await db.getSession(passwordSid), null);
  const memberAccount = await db.read(state => state.users.find(user => user.id === created.id));
  assert.equal(await verifyPassword(newPassword, memberAccount.passwordHash), true);
  assert.equal(memberAccount.passwordHash.includes(newPassword), false);
  assert.equal((await login('updateduser', newPassword)).status, 200);

  assert.equal((await invokeHandler(findRouteHandler(adminRouter, '/users/:id', 'delete'), {
    ...adminRequest, params: { id: created.id }
  })).status, 204);
  assert.equal((await db.read(state => state.users.some(user => user.id === created.id))), false);
  const auditEvents = await db.read(state =>
    state.securityAuditEvents.filter(event => event.targetUserId === created.id).map(event => event.eventType)
  );
  assert.deepEqual(auditEvents, [
    'admin_user_created',
    'login_success',
    'admin_user_updated',
    'admin_user_blocked',
    'admin_user_unblocked',
    'login_success',
    'admin_user_password_reset',
    'login_success',
    'admin_user_deleted'
  ]);
});

test('registros em grupo podem ser editados sem perder confirmações e mantêm os campos privados', async () => {
  const activityRouter = require('../src/routes/activities');
  const ownerId = randomUUID();
  const firstMemberId = randomUUID();
  const secondMemberId = randomUUID();
  const groupId = randomUUID();
  const now = new Date().toISOString();
  await db.update(state => {
    state.users.push(
      { id: ownerId, username: 'activityowner', displayName: 'Activity Owner' },
      { id: firstMemberId, username: 'firstmember', displayName: 'First Member' },
      { id: secondMemberId, username: 'secondmember', displayName: 'Second Member' }
    );
    state.groups.push({ id: groupId, name: 'Activity group', createdBy: ownerId, createdAt: now });
    state.groupMembers.push(
      { groupId, userId: ownerId, status: 'active' },
      { groupId, userId: firstMemberId, status: 'active' },
      { groupId, userId: secondMemberId, status: 'active' }
    );
  });

  const created = await invokeHandler(findRouteHandler(activityRouter, '/', 'post'), {
    user: { id: ownerId },
    body: {
      occurredAt: now,
      kinds: ['so', 'transou'],
      orgasmLevel: 'muito',
      privateLink: 'https://private.example/video',
      privateNote: 'nota privada',
      participantIds: [firstMemberId]
    }
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.activity.kind, 'so');
  assert.deepEqual(created.body.activity.kinds, ['so', 'transou']);
  const activityId = created.body.activity.id;

  const accepted = await invokeHandler(
    findRouteHandler(activityRouter, '/:id/participants/:memberId/respond', 'post'),
    {
      user: { id: firstMemberId },
      params: { id: activityId, memberId: firstMemberId },
      body: { status: 'accepted' }
    }
  );
  assert.equal(accepted.status, 200);

  const edited = await invokeHandler(findRouteHandler(activityRouter, '/:id', 'patch'), {
    user: { id: ownerId },
    params: { id: activityId },
    body: {
      kinds: ['so', 'transou'],
      privateNote: null,
      participantIds: [firstMemberId, secondMemberId]
    }
  });
  assert.equal(edited.status, 200);
  const persisted = await db.read(state => ({
    activity: state.activities.find(item => item.id === activityId),
    participants: state.activityParticipants.filter(item => item.activityId === activityId)
  }));
  assert.equal(persisted.activity.kind, 'so');
  assert.deepEqual(persisted.activity.kinds, ['so', 'transou']);
  assert.equal(persisted.activity.privateNote, null);
  assert.deepEqual(
    persisted.participants.map(item => [item.memberId, item.status]).sort(),
    [[firstMemberId, 'accepted'], [secondMemberId, 'pending']].sort()
  );

  const visibleToGroup = await invokeHandler(findRouteHandler(activityRouter, '/', 'get'), {
    user: { id: secondMemberId }
  });
  const sharedRecord = visibleToGroup.body.activities.find(item => item.id === activityId);
  assert.equal(sharedRecord.private_link, null);
  assert.equal(sharedRecord.private_note, null);
  assert.equal(sharedRecord.kind, 'so');
  assert.deepEqual(sharedRecord.kinds, ['so', 'transou']);
  assert.deepEqual(
    sharedRecord.participants.map(item => [item.memberId, item.status]).sort(),
    [[firstMemberId, 'accepted'], [secondMemberId, 'pending']].sort()
  );
  const visibleToParticipant = await invokeHandler(findRouteHandler(activityRouter, '/', 'get'), {
    user: { id: firstMemberId }
  });
  assert.ok(visibleToParticipant.body.activities.some(item => item.id === activityId));

  const secondAccepted = await invokeHandler(
    findRouteHandler(activityRouter, '/:id/participants/:memberId/respond', 'post'),
    {
      user: { id: secondMemberId },
      params: { id: activityId, memberId: secondMemberId },
      body: { status: 'accepted' }
    }
  );
  assert.equal(secondAccepted.status, 200);
  const sharedByThree = await invokeHandler(findRouteHandler(activityRouter, '/', 'get'), {
    user: { id: ownerId }
  });
  const groupActivity = sharedByThree.body.activities.find(item => item.id === activityId);
  assert.equal(groupActivity.kind, 'so');
  assert.deepEqual(groupActivity.kinds, ['so', 'transou', 'orgia']);

  const legacyActivityId = randomUUID();
  await db.update(state => {
    state.activities.push({
      id: legacyActivityId, ownerId, groupId, occurredAt: now, kind: 'alguem',
      orgasmLevel: null, privateLink: null, privateNote: null, createdAt: now, updatedAt: now
    });
  });
  const legacyVisible = await invokeHandler(findRouteHandler(activityRouter, '/', 'get'), {
    user: { id: ownerId }
  });
  const legacyRecord = legacyVisible.body.activities.find(item => item.id === legacyActivityId);
  assert.deepEqual(legacyRecord.kinds, ['alguem']);
});
