'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { handler } = require('../netlify/functions/api-proxy');

test('proxy Netlify encaminha API, sessão e CSRF ao backend', async () => {
  const originalFetch = global.fetch;
  const originalBackendUrl = process.env.BACKEND_URL;
  let request;
  process.env.BACKEND_URL = 'https://api.example.com';
  global.fetch = async (url, options) => {
    request = { url: String(url), options };
    const response = new Response(JSON.stringify({ csrfToken: 'token' }), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    });
    response.headers.append('set-cookie', 'session=abc; HttpOnly; Secure');
    return response;
  };

  try {
    const result = await handler({
      rawUrl: 'https://site.netlify.app/.netlify/functions/api-proxy/api/auth/login?next=%2F',
      path: '/.netlify/functions/api-proxy/api/auth/login',
      httpMethod: 'POST',
      headers: {
        origin: 'https://site.netlify.app',
        cookie: 'session=abc',
        'x-csrf-token': 'token',
        'content-type': 'application/json'
      },
      body: '{"username":"user","password":"password"}',
      isBase64Encoded: false
    });

    assert.equal(request.url, 'https://api.example.com/api/auth/login?next=%2F');
    assert.equal(request.options.headers.cookie, 'session=abc');
    assert.equal(request.options.headers.origin, 'https://site.netlify.app');
    assert.equal(request.options.headers['x-csrf-token'], 'token');
    assert.equal(request.options.body.toString(), '{"username":"user","password":"password"}');
    assert.equal(result.statusCode, 200);
    assert.deepEqual(result.multiValueHeaders['set-cookie'], ['session=abc; HttpOnly; Secure']);
    assert.equal(
      Buffer.from(result.body, 'base64').toString(),
      '{"csrfToken":"token"}'
    );
  } finally {
    global.fetch = originalFetch;
    if (originalBackendUrl === undefined) delete process.env.BACKEND_URL;
    else process.env.BACKEND_URL = originalBackendUrl;
  }
});

test('proxy informa quando BACKEND_URL não foi configurada', async () => {
  const originalBackendUrl = process.env.BACKEND_URL;
  delete process.env.BACKEND_URL;
  try {
    const result = await handler({
      rawUrl: 'https://site.netlify.app/.netlify/functions/api-proxy/api/csrf',
      path: '/.netlify/functions/api-proxy/api/csrf',
      httpMethod: 'GET',
      headers: {}
    });

    assert.equal(result.statusCode, 503);
    assert.equal(result.headers['content-type'], 'application/json; charset=utf-8');
    assert.match(JSON.parse(result.body).error, /BACKEND_URL/);
  } finally {
    if (originalBackendUrl !== undefined) process.env.BACKEND_URL = originalBackendUrl;
  }
});

test('proxy aceita o caminho original da requisição após uma rewrite', async () => {
  const originalFetch = global.fetch;
  const originalBackendUrl = process.env.BACKEND_URL;
  let targetUrl;
  process.env.BACKEND_URL = 'https://api.example.com';
  global.fetch = async url => {
    targetUrl = String(url);
    return new Response('{"ok":true}', {
      status: 200,
      headers: { 'content-type': 'application/json' }
    });
  };

  try {
    const result = await handler({
      rawUrl: 'https://site.netlify.app/api/auth/me?source=netlify',
      path: '/api/auth/me',
      httpMethod: 'GET',
      headers: {}
    });

    assert.equal(targetUrl, 'https://api.example.com/api/auth/me?source=netlify');
    assert.equal(result.statusCode, 200);
  } finally {
    global.fetch = originalFetch;
    if (originalBackendUrl === undefined) delete process.env.BACKEND_URL;
    else process.env.BACKEND_URL = originalBackendUrl;
  }
});
