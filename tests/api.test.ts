import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http, { type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createApp } from '../src/app.js';

describe('devcraft-backend API & Central Auth verification', () => {
  let server: Server;
  let jwksServer: Server;
  let baseUrl: string;
  let signToken: (claims: {
    sub: string;
    roles: string[];
    scope?: string;
    expOffsetSec?: number;
  }) => Promise<string>;

  before(async () => {
    process.env.NODE_ENV = 'test';
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = await exportJWK(publicKey);
    jwk.kid = 'test-key-1';
    jwk.use = 'sig';
    jwk.alg = 'RS256';

    await new Promise<void>((resolve) => {
      jwksServer = http.createServer((_req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ keys: [jwk] }));
      });
      jwksServer.listen(0, '127.0.0.1', () => resolve());
    });
    const jwksPort = (jwksServer.address() as AddressInfo).port;
    process.env.AUTH_ISSUER = 'https://auth.devcraft.test';
    process.env.AUTH_AUDIENCE = 'devcraft-arena';
    process.env.AUTH_JWKS_URL = `http://127.0.0.1:${jwksPort}/.well-known/jwks.json`;

    signToken = async ({ sub, roles, scope = 'arena:play', expOffsetSec = 300 }) => {
      const now = Math.floor(Date.now() / 1000);
      return new SignJWT({ roles, scope })
        .setProtectedHeader({ alg: 'RS256', kid: 'test-key-1' })
        .setSubject(sub)
        .setIssuer(process.env.AUTH_ISSUER!)
        .setAudience(process.env.AUTH_AUDIENCE!)
        .setIssuedAt(now)
        .setExpirationTime(now + expOffsetSec)
        .sign(privateKey);
    };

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
    await new Promise<void>((resolve, reject) => {
      jwksServer.close((err) => (err ? reject(err) : resolve()));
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

  it('rejects unauthenticated requests to protected routes with 401', async () => {
    const [walletRes, rewardsRes, mentorMeRes] = await Promise.all([
      fetch(`${baseUrl}/api/wallet`),
      fetch(`${baseUrl}/api/rewards`),
      fetch(`${baseUrl}/api/mentors/me`),
    ]);
    assert.equal(walletRes.status, 401);
    assert.equal(rewardsRes.status, 401);
    assert.equal(mentorMeRes.status, 401);
  });

  it('rejects expired RS256 tokens with 401', async () => {
    const expiredToken = await signToken({
      sub: 'user-expired',
      roles: ['student'],
      expOffsetSec: -60,
    });
    const res = await fetch(`${baseUrl}/api/wallet`, {
      headers: { Authorization: `Bearer ${expiredToken}` },
    });
    assert.equal(res.status, 401);
  });

  it('allows valid Student token on rewards & wallet but denies mentor-only route with 403', async () => {
    const studentToken = await signToken({ sub: 'student-sub-1', roles: ['student'] });
    const [rewardsRes, walletRes, mentorRes] = await Promise.all([
      fetch(`${baseUrl}/api/rewards?xp=1500&rank=5`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      }),
      fetch(`${baseUrl}/api/wallet`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      }),
      fetch(`${baseUrl}/api/mentors/me`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      }),
    ]);

    assert.equal(rewardsRes.status, 200);
    const rewards = (await rewardsRes.json()) as { xp: number; rank: number; tierDiscountPct: number };
    assert.equal(rewards.xp, 1500);
    assert.equal(rewards.rank, 5);
    assert.equal(rewards.tierDiscountPct, 25);

    assert.equal(walletRes.status, 200);
    assert.equal(mentorRes.status, 403);
  });

  it('allows valid Mentor token on /api/mentors/me and denies Admin-only token on student/mentor routes', async () => {
    const mentorToken = await signToken({ sub: 'mentor-sub-1', roles: ['mentor'] });
    const adminToken = await signToken({ sub: 'admin-sub-1', roles: ['admin'] });

    const [mentorRes, adminWalletRes] = await Promise.all([
      fetch(`${baseUrl}/api/mentors/me`, {
        headers: { Authorization: `Bearer ${mentorToken}` },
      }),
      fetch(`${baseUrl}/api/wallet`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
    ]);

    assert.equal(mentorRes.status, 200);
    const mentorData = (await mentorRes.json()) as { mentor: { id: string } };
    assert.ok(mentorData.mentor.id);
    assert.equal(adminWalletRes.status, 403);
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
