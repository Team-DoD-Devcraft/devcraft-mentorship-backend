import assert from 'node:assert/strict';
import test from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.ts';

test('GET /api/health returns service status', async () => {
  const app = createApp();
  const res = await request(app).get('/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'ok');
  assert.equal(res.body.service, 'devcraft-mentorship-backend');
});

test('GET /api/mentors and GET /api/sessions return mock listings', async () => {
  const app = createApp();
  const mentorsRes = await request(app).get('/api/mentors');
  assert.equal(mentorsRes.status, 200);
  assert.ok(Array.isArray(mentorsRes.body.mentors));

  const sessionsRes = await request(app).get('/api/sessions');
  assert.equal(sessionsRes.status, 200);
  assert.ok(Array.isArray(sessionsRes.body.sessions));
});

test('POST /api/book-mentor validates required fields and unknown mentors', async () => {
  const app = createApp();
  const badRes = await request(app).post('/api/book-mentor').send({});
  assert.equal(badRes.status, 400);

  const missingRes = await request(app).post('/api/book-mentor').send({
    mentorId: 'nonexistent-mentor',
    date: '2026-12-20',
    time: '10:00',
    topic: 'Architecture review',
  });
  assert.equal(missingRes.status, 404);
});
