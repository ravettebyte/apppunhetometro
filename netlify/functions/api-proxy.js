'use strict';

function jsonResponse(statusCode, error) {
  return {
    statusCode,
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ error })
  };
}

function getBackendOrigin() {
  const configuredUrl = process.env.BACKEND_URL;
  if (!configuredUrl) return null;

  const backend = new URL(configuredUrl);
  if (backend.protocol !== 'https:' || backend.pathname !== '/' ||
      backend.search || backend.hash || backend.username || backend.password) {
    throw new Error('BACKEND_URL precisa ser a origem HTTPS do backend, sem caminho ou credenciais.');
  }
  return backend.origin;
}

exports.handler = async event => {
  let backendOrigin;
  try {
    backendOrigin = getBackendOrigin();
  } catch (error) {
    console.error('Configuração do proxy Netlify inválida:', error.message);
    return jsonResponse(500, 'A configuração da API no Netlify é inválida.');
  }
  if (!backendOrigin) {
    return jsonResponse(503, 'A API não está configurada. Defina BACKEND_URL no Netlify.');
  }

  const requestUrl = new URL(event.rawUrl || `https://netlify.local${event.path}`);
  const functionPrefix = '/.netlify/functions/api-proxy';
  const apiPath = requestUrl.pathname.startsWith(functionPrefix)
    ? requestUrl.pathname.slice(functionPrefix.length)
    : requestUrl.pathname.startsWith('/api/')
      ? requestUrl.pathname
      : '';
  if (!apiPath.startsWith('/api/')) {
    return jsonResponse(404, 'Rota da API não encontrada.');
  }

  const headers = {};
  for (const name of ['accept', 'content-type', 'cookie', 'origin', 'x-csrf-token']) {
    const value = event.headers?.[name] || event.headers?.[name.toUpperCase()];
    if (value) headers[name] = value;
  }

  const body = event.body
    ? Buffer.from(event.body, event.isBase64Encoded ? 'base64' : 'utf8')
    : undefined;
  const target = new URL(apiPath + requestUrl.search, backendOrigin);
  let upstream;
  try {
    upstream = await fetch(target, {
      method: event.httpMethod,
      headers,
      body: ['GET', 'HEAD'].includes(event.httpMethod) ? undefined : body,
      redirect: 'manual'
    });
  } catch (error) {
    console.error('Falha ao encaminhar requisição para a API:', error.message);
    return jsonResponse(502, 'Não foi possível conectar à API. Verifique BACKEND_URL.');
  }

  const responseHeaders = {};
  for (const name of ['cache-control', 'content-disposition', 'content-type', 'etag', 'location', 'retry-after']) {
    const value = upstream.headers.get(name);
    if (value) responseHeaders[name] = value;
  }
  const cookies = upstream.headers.getSetCookie();
  const payload = Buffer.from(await upstream.arrayBuffer());

  return {
    statusCode: upstream.status,
    headers: responseHeaders,
    ...(cookies.length ? { multiValueHeaders: { 'set-cookie': cookies } } : {}),
    body: payload.toString('base64'),
    isBase64Encoded: true
  };
};
