import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createApp } from '../src/app.js';

describe('devcraft-backend API', () => {
  let server: Server;
  let baseUrl: string;

  before(async () => {
    process.env.NODE_ENV = 'test';
    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('GET /api/health returns service status', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const data = (await res.json()) as { status: string; service: string };
    assert.equal(data.status, 'ok');
    assert.equal(data.service, 'devcraft-mentorship-backend');
  });

  it('GET /api/mentors returns mentors array', async () => {
    const res = await fetch(`${baseUrl}/api/mentors`);
    assert.equal(res.status, 200);
    const data = (await res.json()) as { mentors: unknown[] };
    assert.ok(Array.isArray(data.mentors));
  });

  it('GET /api/rewards calculates tier discount from live rank', async () => {
    const res = await fetch(`${baseUrl}/api/rewards?userId=test-user&xp=1500&rank=5`);
    assert.equal(res.status, 200);
    const data = (await res.json()) as {
      xp: number;
      rank: number;
      tierDiscountPct: number;
    };
    assert.equal(data.xp, 1500);
    assert.equal(data.rank, 5);
    assert.equal(data.tierDiscountPct, 25);
  });

  it('GET /api/wallet returns wallet summary and coin packages', async () => {
    const res = await fetch(`${baseUrl}/api/wallet`);
    assert.equal(res.status, 200);
    const data = (await res.json()) as {
      wallet: { available: number };
      packages: unknown[];
    };
    assert.equal(typeof data.wallet.available, 'number');
    assert.ok(Array.isArray(data.packages));
  });

  it('POST /api/auth/login validates missing credentials', async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(res.status, 401);
  });
});
