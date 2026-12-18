'use strict';

const app = require('./app');
const config = require('./config');
const db = require('./db');
const provisionAdmin = require('../scripts/provision-admin');

async function start() {
  const adminConfigured = [
    process.env.ADMIN_USERNAME,
    process.env.ADMIN_DISPLAY_NAME,
    process.env.ADMIN_PASSWORD
  ].some(value => value && value.trim());

  if (adminConfigured) {
    const result = await provisionAdmin();
    if (result.created) console.log(`Administrador inicial criado: @${result.username}`);
  }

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
}

start().catch(error => {
  console.error('Falha ao preparar o servidor:', error.message);
  process.exitCode = 1;
});
