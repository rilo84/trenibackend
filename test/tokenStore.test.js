import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { FileTokenStore } from '../src/integrations/fitnesssyncer/tokenStore.js';

let dir;

before(() => {
  dir = mkdtempSync(join(tmpdir(), 'treni-tokens-'));
});

after(() => {
  rmSync(dir, { recursive: true, force: true });
});

const sample = {
  accessToken: 'access-123',
  refreshToken: 'refresh-456',
  expiresAt: Date.now() + 3600_000,
};

test('persists tokens across instances (plaintext)', async () => {
  const path = join(dir, 'plain.json');
  const a = new FileTokenStore({ path });
  await a.set('me', sample);

  const b = new FileTokenStore({ path });
  assert.deepEqual(await b.get('me'), sample);

  // Sanity: unencrypted file really is readable JSON with the token in it.
  assert.match(readFileSync(path, 'utf8'), /access-123/);
});

test('encrypts at rest when a key is provided', async () => {
  const path = join(dir, 'enc.json');
  const encryptionKey = randomBytes(32).toString('hex');

  const a = new FileTokenStore({ path, encryptionKey });
  await a.set('me', sample);

  const onDisk = readFileSync(path, 'utf8');
  assert.doesNotMatch(onDisk, /access-123/);
  assert.doesNotMatch(onDisk, /refresh-456/);

  const b = new FileTokenStore({ path, encryptionKey });
  assert.deepEqual(await b.get('me'), sample);
});

test('delete removes a user and survives reload', async () => {
  const path = join(dir, 'del.json');
  const a = new FileTokenStore({ path });
  await a.set('me', sample);
  await a.delete('me');

  const b = new FileTokenStore({ path });
  assert.equal(await b.get('me'), null);
});

test('missing file starts empty', async () => {
  const path = join(dir, 'nope.json');
  const store = new FileTokenStore({ path });
  assert.equal(await store.get('me'), null);
  assert.equal(existsSync(path), false);
});
