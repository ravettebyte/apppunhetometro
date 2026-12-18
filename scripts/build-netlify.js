'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const output = path.join(root, 'dist');
const publicFiles = [
  'index.html',
  'styles.css',
  'client.js',
  'punhetometro-icon.jpg'
];

async function validateBackend() {
  const configuredUrl = process.env.BACKEND_URL;
  if (!configuredUrl) {
    throw new Error('Defina BACKEND_URL nas variáveis do Netlify antes de publicar.');
  }

  let backend;
  try {
    backend = new URL(configuredUrl);
  } catch {
    throw new Error('BACKEND_URL precisa ser uma origem HTTPS válida.');
  }
  if (backend.protocol !== 'https:' || backend.pathname !== '/' ||
      backend.search || backend.hash || backend.username || backend.password) {
    throw new Error('BACKEND_URL precisa ser a origem HTTPS do backend, sem caminho ou credenciais.');
  }

  let response;
  try {
    response = await fetch(new URL('/health/ready', backend.origin), {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(10000)
    });
  } catch (error) {
    throw new Error(`Backend indisponível em BACKEND_URL: ${error.message}`);
  }

  let health;
  try {
    health = await response.json();
  } catch {
    throw new Error('O endpoint /health/ready do backend não retornou JSON válido.');
  }
  if (!response.ok || health.status !== 'ready') {
    throw new Error(`Backend não está pronto (/health/ready retornou HTTP ${response.status}).`);
  }
}

async function build() {
  if (process.env.NETLIFY === 'true' && process.env.CONTEXT !== 'dev') {
    await validateBackend();
  }
  await fs.mkdir(output, { recursive: true });
  await Promise.all(publicFiles.map(file =>
    fs.copyFile(path.join(root, file), path.join(output, file))
  ));
}

if (require.main === module) {
  build().catch(error => {
    console.error('Falha ao preparar os arquivos para o Netlify:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { build, validateBackend };
