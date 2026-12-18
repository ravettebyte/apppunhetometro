'use strict';

const app = require('./app');
const config = require('./config');
const db = require('./db');

const server = app.listen(config.PORT, config.HOST, () => {
  console.log(`Punhetômetro iniciado na porta ${config.PORT} (${config.NODE_ENV}).`);
});

server.on('error', error => {
  console.error('Falha ao iniciar o servidor:', error.message);
  process.exitCode = 1;
});

async function encerrar(signal) {
  console.log(`Recebido ${signal}; encerrando servidor.`);
  server.close(async error => {
    if (error) {
      console.error('Falha ao fechar servidor:', error.message);
      process.exitCode = 1;
    }
    await db.end();
    process.exit();
  });
}

process.on('SIGINT', () => encerrar('SIGINT'));
process.on('SIGTERM', () => encerrar('SIGTERM'));
