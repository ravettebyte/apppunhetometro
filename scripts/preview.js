'use strict';

const http = require('node:http');
const fs = require('node:fs');
const { execFile } = require('node:child_process');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const host = '127.0.0.1';
const port = 80;

const server = http.createServer((req, res) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, `http://${host}`).pathname);
  } catch {
    res.writeHead(400);
    res.end('Requisicao invalida.');
    return;
  }

  if (pathname === '/') pathname = '/index.html';
  const relativePath = pathname.replace(/^\/+/, '');
  const filePath = path.resolve(root, relativePath);
  if (filePath !== root && !filePath.startsWith(`${root}${path.sep}`)) {
    res.writeHead(403);
    res.end('Acesso negado.');
    return;
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      res.writeHead(error.code === 'ENOENT' ? 404 : 500);
      res.end(error.code === 'ENOENT' ? 'Nao encontrado.' : 'Erro interno.');
      return;
    }
    const extension = path.extname(filePath).toLowerCase();
    const contentType = extension === '.css'
      ? 'text/css; charset=utf-8'
      : extension === '.js'
        ? 'text/javascript; charset=utf-8'
        : extension === '.jpg' || extension === '.jpeg'
          ? 'image/jpeg'
        : 'text/html; charset=utf-8';
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-store'
    });
    res.end(content);
  });
});

server.on('error', error => {
  if (error.code === 'EADDRINUSE') {
    console.error('A porta 80 ja esta em uso. Use http://localhost.');
  } else {
    console.error(`Falha ao iniciar o servidor: ${error.message}`);
  }
  process.exitCode = 1;
});

server.listen(port, host, () => {
  console.log('Servidor iniciado em http://localhost');
  if (process.platform === 'win32') {
    execFile('cmd.exe', ['/d', '/c', 'start', '', 'http://localhost'], {
      windowsHide: true
    }, () => {});
  }
});
