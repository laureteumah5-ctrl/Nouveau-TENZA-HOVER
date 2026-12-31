import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { attachAdmin } from '../server/admin';
import { FileStore } from '../server/accounts';

const KEY = 'test-admin-key-long-enough';
const app = express();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenza-admin-test-'));
const store = new FileStore(dir);
attachAdmin(app, Promise.resolve({ store }), KEY, []);

const server = http.createServer(app);
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/admin/test-access`;

try {
  const denied = await fetch(base);
  assert.equal(denied.status, 401);

  const allowed = await fetch(base, { headers: { 'X-Admin-Key': KEY } });
  assert.equal(allowed.status, 200);
  assert.deepEqual(await allowed.json(), { ok: true });
  console.log('  ✓ la zone de test refuse les visiteurs et accepte une preuve admin validée');
} finally {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  fs.rmSync(dir, { recursive: true, force: true });
}
