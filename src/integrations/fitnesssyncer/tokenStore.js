import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from 'node:crypto';
import {
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { config } from '../../config/index.js';
import { logger } from '../../lib/logger.js';

/**
 * Token persistence.
 *
 * FitnessSyncer OAuth gives us a short-lived access_token and a long-lived
 * refresh_token per connected user. These are secrets: server-side only, never
 * logged, never sent to the browser.
 *
 * Interface (all async):
 *   get(userId)         -> { accessToken, refreshToken, expiresAt } | null
 *   set(userId, tokens) -> void
 *   delete(userId)      -> void
 *
 * `FileTokenStore` writes a JSON file (default `data/tokens.json`) so a
 * connected account survives restarts — you authorize once, not every boot. If
 * `TOKEN_ENCRYPTION_KEY` is set the file contents are AES-256-GCM encrypted;
 * otherwise they are plaintext and a warning is logged.
 *
 * Tests use the in-memory variant so they never touch disk.
 */

export class InMemoryTokenStore {
  #tokens = new Map();

  async get(userId) {
    return this.#tokens.get(userId) ?? null;
  }

  async set(userId, tokens) {
    this.#tokens.set(userId, tokens);
  }

  async delete(userId) {
    this.#tokens.delete(userId);
  }
}

export class FileTokenStore {
  #path;
  #key;
  #cache;

  constructor({ path, encryptionKey }) {
    this.#path = resolve(process.cwd(), path);
    this.#key = encryptionKey ? Buffer.from(encryptionKey, 'hex') : null;
    this.#cache = this.#load();

    if (!this.#key) {
      logger.warn(
        { path: this.#path },
        'token store is unencrypted — set TOKEN_ENCRYPTION_KEY for encryption at rest',
      );
    }
  }

  #load() {
    let raw;
    try {
      raw = readFileSync(this.#path, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return new Map();
      throw err;
    }

    const parsed = JSON.parse(raw);
    const plain = parsed.enc ? this.#decrypt(parsed) : parsed.records;
    return new Map(Object.entries(plain ?? {}));
  }

  #persist() {
    const records = Object.fromEntries(this.#cache);
    const payload = this.#key
      ? { enc: true, ...this.#encrypt(records) }
      : { enc: false, records };

    mkdirSync(dirname(this.#path), { recursive: true });
    // Atomic write: never leave a half-written token file behind.
    const tmp = `${this.#path}.${randomBytes(6).toString('hex')}.tmp`;
    writeFileSync(tmp, JSON.stringify(payload, null, 2), { mode: 0o600 });
    renameSync(tmp, this.#path);
  }

  #encrypt(obj) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.#key, iv);
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(obj), 'utf8'),
      cipher.final(),
    ]);
    return {
      iv: iv.toString('hex'),
      tag: cipher.getAuthTag().toString('hex'),
      data: ciphertext.toString('hex'),
    };
  }

  #decrypt({ iv, tag, data }) {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.#key,
      Buffer.from(iv, 'hex'),
    );
    decipher.setAuthTag(Buffer.from(tag, 'hex'));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(data, 'hex')),
      decipher.final(),
    ]);
    return JSON.parse(plaintext.toString('utf8'));
  }

  async get(userId) {
    return this.#cache.get(userId) ?? null;
  }

  async set(userId, tokens) {
    this.#cache.set(userId, tokens);
    this.#persist();
    logger.debug({ userId }, 'persisted FitnessSyncer tokens');
  }

  async delete(userId) {
    this.#cache.delete(userId);
    this.#persist();
  }
}

export const tokenStore = config.isTest
  ? new InMemoryTokenStore()
  : new FileTokenStore({
      path: config.tokens.storePath,
      encryptionKey: config.tokens.encryptionKey,
    });
