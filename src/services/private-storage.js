'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const {
  S3Client, DeleteObjectCommand, PutObjectCommand, GetObjectCommand
} = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const config = require('../config');

const localStoragePath = path.join(path.dirname(config.jsonDbPath), 'uploads', 'private');
const s3SettingNames = ['S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'];

function hasPrivateS3Storage() {
  const configured = s3SettingNames.filter(name => Boolean(config[name])).length;
  if (configured !== 0 && configured !== s3SettingNames.length) {
    throw new Error('A configuração do armazenamento S3 está incompleta.');
  }
  return configured === s3SettingNames.length;
}

function createPrivateStorageClient() {
  if (!hasPrivateS3Storage()) {
    throw new Error('O armazenamento privado não está configurado.');
  }
  return new S3Client({
    endpoint: config.S3_ENDPOINT,
    region: config.S3_REGION || 'auto',
    forcePathStyle: true,
    credentials: {
      accessKeyId: config.S3_ACCESS_KEY_ID,
      secretAccessKey: config.S3_SECRET_ACCESS_KEY
    }
  });
}

function localObjectPath(objectKey) {
  if (typeof objectKey !== 'string' ||
      !/^users\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/i.test(objectKey)) {
    throw new Error('Identificador de arquivo inválido.');
  }
  const segments = objectKey.split(/[\\/]/);
  if (segments.some(segment => !segment || segment === '.' || segment === '..')) {
    throw new Error('Identificador de arquivo inválido.');
  }
  const base = path.resolve(localStoragePath);
  const resolved = path.resolve(base, ...segments);
  if (!resolved.startsWith(`${base}${path.sep}`)) {
    throw new Error('Identificador de arquivo inválido.');
  }
  return resolved;
}

async function savePrivateObject(objectKey, body, contentType) {
  if (hasPrivateS3Storage()) {
    const client = createPrivateStorageClient();
    try {
      await client.send(new PutObjectCommand({
        Bucket: config.S3_BUCKET,
        Key: objectKey,
        Body: body,
        ContentType: contentType,
        ServerSideEncryption: 'AES256',
        CacheControl: 'private, max-age=60',
        ContentDisposition: 'inline'
      }));
    } finally {
      client.destroy();
    }
    return;
  }
  const destination = localObjectPath(objectKey);
  await fs.mkdir(path.dirname(destination), { recursive: true, mode: 0o700 });
  await fs.chmod(localStoragePath, 0o700);
  await fs.chmod(path.dirname(destination), 0o700);
  await fs.writeFile(destination, body, { flag: 'wx', mode: 0o600 });
}

async function createPrivateObjectUrl(objectKey, localUrl) {
  if (!hasPrivateS3Storage()) return localUrl;
  const client = createPrivateStorageClient();
  try {
    return await getSignedUrl(client, new GetObjectCommand({
      Bucket: config.S3_BUCKET,
      Key: objectKey,
      ResponseCacheControl: 'private, max-age=60'
    }), { expiresIn: 300 });
  } finally {
    client.destroy();
  }
}

async function readPrivateObject(objectKey) {
  if (hasPrivateS3Storage()) {
    throw new Error('O conteúdo do armazenamento remoto deve ser acessado por URL assinada.');
  }
  return fs.readFile(localObjectPath(objectKey));
}

async function deletePrivateObjects(objectKeys) {
  if (!objectKeys.length) return;
  if (hasPrivateS3Storage()) {
    const client = createPrivateStorageClient();
    try {
      for (const objectKey of objectKeys) {
        await client.send(new DeleteObjectCommand({
          Bucket: config.S3_BUCKET,
          Key: objectKey
        }));
      }
    } finally {
      client.destroy();
    }
    return;
  }
  for (const objectKey of objectKeys) {
    try {
      await fs.rm(localObjectPath(objectKey), { force: true });
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
}

module.exports = {
  createPrivateStorageClient,
  createPrivateObjectUrl,
  deletePrivateObjects,
  hasPrivateS3Storage,
  readPrivateObject,
  savePrivateObject
};
