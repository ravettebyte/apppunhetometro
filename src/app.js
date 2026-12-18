'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const config = require('./config');
const db = require('./db');
const { csrfProtection, csrfToken } = require('./middleware/csrf');
const { databaseRateLimit } = require('./middleware/rate-limit');

const app = express();
const projectRoot = process.env.APP_ROOT || path.resolve(__dirname, '..');
const indexPath = path.join(projectRoot, 'index.html');
const iconPath = path.join(projectRoot, 'punhetometro-icon.jpg');

app.disable('x-powered-by');
if (config.trustProxy) app.set('trust proxy', 1);
app.locals.appOrigin = config.APP_ORIGIN;

app.use((req, res, next) => {
  if (!config.isProduction || req.secure) return next();
  const destination = new URL(req.originalUrl, config.APP_ORIGIN);
  if (destination.origin !== config.APP_ORIGIN) return res.status(400).end();
  return res.redirect(308, destination.href);
});
app.use((req, res, next) => {
  res.locals.cspNonce = crypto.randomBytes(18).toString('base64');
  next();
});
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      scriptSrc: ["'self'", (req, res) => `'nonce-${res.locals.cspNonce}'`],
      scriptSrcAttr: ["'none'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
      imgSrc: ["'self'", 'data:', 'https:'],
      connectSrc: ["'self'"],
      ...(config.isProduction ? { upgradeInsecureRequests: [] } : {})
    }
  },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  strictTransportSecurity: config.isProduction ? undefined : false
}));
app.use(express.json({ limit: '32kb', strict: true }));
app.use(express.urlencoded({ extended: false, limit: '8kb' }));
class JsonSessionStore extends session.Store {
  get(sid, callback) {
    db.getSession(sid).then(value => callback?.(null, value || null), error => callback?.(error));
  }

  set(sid, sess, callback) {
    db.setSession(sid, sess).then(() => callback?.(null), error => callback?.(error));
  }

  touch(sid, sess, callback) {
    db.touchSession(sid, sess).then(() => callback?.(null), error => callback?.(error));
  }

  destroy(sid, callback) {
    db.destroySession(sid).then(() => callback?.(null), error => callback?.(error));
  }
}
app.use(session({
  name: config.isProduction ? '__Host-punhe.sid' : 'punhe.sid',
  secret: config.SESSION_SECRET,
  store: new JsonSessionStore(),
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    httpOnly: true,
    secure: config.isProduction,
    sameSite: 'lax',
    path: '/',
    maxAge: 8 * 60 * 60 * 1000
  }
}));
app.use('/api', csrfProtection);
app.use('/api', databaseRateLimit({ limit: 120, windowSeconds: 60, scope: 'api' }));

app.get('/health/live', (req, res) => res.json({ status: 'live' }));
app.get('/health/ready', async (req, res) => {
  try {
    await db.read();
    res.json({ status: 'ready' });
  } catch (error) {
    console.error('Health check do arquivo JSON falhou:', error.message);
    res.status(503).json({ status: 'unavailable' });
  }
});
app.get('/api/csrf', csrfToken);

async function sendApplication(req, res, next) {
  try {
    const html = await fs.readFile(indexPath, 'utf8');
    if (!html.includes('<script>')) throw new Error('Script principal não encontrado no documento.');
    res.set({
      'Cache-Control': 'no-store',
      'Content-Type': 'text/html; charset=utf-8'
    });
    res.send(html.replace('<script>', `<script nonce="${res.locals.cspNonce}">`));
  } catch (error) {
    next(error);
  }
}
app.get(['/', '/index.html'], sendApplication);
app.get('/styles.css', (req, res, next) => {
  res.set('Cache-Control', 'no-cache');
  res.sendFile(path.join(projectRoot, 'styles.css'), error => {
    if (error) next(error);
  });
});
app.get('/client.js', (req, res, next) => {
  res.set('Cache-Control', 'no-cache');
  res.type('application/javascript');
  res.sendFile(path.join(projectRoot, 'client.js'), error => {
    if (error) next(error);
  });
});
app.get('/punhetometro-icon.jpg', (req, res, next) => {
  res.set('Cache-Control', 'public, max-age=86400');
  res.sendFile(iconPath, error => {
    if (error) next(error);
  });
});

app.use('/api/auth', require('./routes/auth'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/profile', require('./routes/profile'));
app.use('/api/settings', require('./routes/settings'));
app.use('/api/groups', require('./routes/groups'));
app.use('/api/activities', require('./routes/activities'));
app.use('/api/uploads', require('./routes/uploads'));

app.use('/api', (req, res) => res.status(404).json({ error: 'Rota da API não encontrada.' }));
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  console.error('Erro de requisição:', error.message);
  if (req.path.startsWith('/api/')) return res.status(500).json({ error: 'Erro interno do servidor.' });
  res.status(500).type('text/plain').send('Erro interno do servidor.');
});

module.exports = app;
