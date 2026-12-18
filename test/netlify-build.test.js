'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validateBackend } = require('../scripts/build-netlify');

test('Netlify deployment rejects a missing backend before publishing', async () => {
  const originalBackendUrl = process.env.BACKEND_URL;
  delete process.env.BACKEND_URL;
  try {
    await assert.rejects(validateBackend(), /Defina BACKEND_URL/);
  } finally {
    if (originalBackendUrl !== undefined) process.env.BACKEND_URL = originalBackendUrl;
  }
});

test('Netlify preflight requires the backend readiness endpoint', async () => {
  const originalBackendUrl = process.env.BACKEND_URL;
  const originalFetch = global.fetch;
  let healthUrl;
  process.env.BACKEND_URL = 'https://api.example.com';
  global.fetch = async url => {
    healthUrl = String(url);
    return new Response('{"status":"ready"}', {
      status: 200,
      headers: { 'content-type': 'application/json' }
    });
  };
  try {
    await validateBackend();
    assert.equal(healthUrl, 'https://api.example.com/health/ready');
  } finally {
    global.fetch = originalFetch;
    if (originalBackendUrl === undefined) delete process.env.BACKEND_URL;
    else process.env.BACKEND_URL = originalBackendUrl;
  }
});

test('Netlify preflight prevents deploy while the backend is unavailable', async () => {
  const originalBackendUrl = process.env.BACKEND_URL;
  const originalFetch = global.fetch;
  process.env.BACKEND_URL = 'https://api.example.com';
  global.fetch = async () => new Response('{"status":"unavailable"}', {
    status: 503,
    headers: { 'content-type': 'application/json' }
  });
  try {
    await assert.rejects(validateBackend(), /Backend não está pronto/);
  } finally {
    global.fetch = originalFetch;
    if (originalBackendUrl === undefined) delete process.env.BACKEND_URL;
    else process.env.BACKEND_URL = originalBackendUrl;
  }
});
