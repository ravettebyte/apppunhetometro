'use strict';

const nodemailer = require('nodemailer');
const config = require('../config');

async function sendAccountEmail({ to, subject, text }) {
  if (!config.SMTP_HOST || !config.SMTP_FROM) {
    if (config.NODE_ENV === 'development') {
      console.info(`E-mail de desenvolvimento para ${to}\nAssunto: ${subject}\n\n${text}`);
      return;
    }
    throw new Error('O serviço de e-mail não está configurado.');
  }
  const transporter = nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT || 587,
    secure: config.SMTP_PORT === 465,
    requireTLS: config.SMTP_PORT !== 465,
    ...(config.SMTP_USER && config.SMTP_PASSWORD
      ? { auth: { user: config.SMTP_USER, pass: config.SMTP_PASSWORD } }
      : {})
  });
  await transporter.sendMail({ from: config.SMTP_FROM, to, subject, text });
}

module.exports = { sendAccountEmail };
