import type { Express } from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { parseConfig } from '../src/config.js';
import { MAX_WRONG, WINDOW_MS } from '../src/passcode.js';

const app = createApp(parseConfig({ PILOT_PASSCODE: 'test-passcode' }));

describe('GET /api/health', () => {
  it('works without a passcode and reports the database state', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, db: false });
  });
});

describe('passcode guard', () => {
  it('rejects a missing passcode', async () => {
    expect((await request(app).get('/api/ping')).status).toBe(401);
  });

  it('rejects a wrong passcode', async () => {
    const res = await request(app).get('/api/ping').set('x-pilot-passcode', 'nope');
    expect(res.status).toBe(401);
  });

  it('accepts the right passcode', async () => {
    const res = await request(app).get('/api/ping').set('x-pilot-passcode', 'test-passcode');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it('covers unknown /api routes too', async () => {
    expect((await request(app).get('/api/anything')).status).toBe(401);
  });

  it('stays locked when no passcode is configured', async () => {
    const locked = createApp(parseConfig({}));
    const res = await request(locked).get('/api/ping').set('x-pilot-passcode', '');
    expect(res.status).toBe(401);
  });
});

describe('wrong passcode limit', () => {
  const fresh = () => createApp(parseConfig({ PILOT_PASSCODE: 'test-passcode' }));
  // As Azure sends it: whatever the caller claimed, then the real address and port.
  const ping = (target: Express, passcode: string, from: string) =>
    request(target)
      .get('/api/ping')
      .set('x-pilot-passcode', passcode)
      .set('x-forwarded-for', from);

  it('shuts an address out after too many guesses, whatever it claims or connects from', async () => {
    const target = fresh();
    for (let i = 0; i < MAX_WRONG; i++) {
      const res = await ping(target, 'guess', `10.0.0.${i}, 203.0.113.7:${5000 + i}`);
      expect(res.status).toBe(401);
    }
    const res = await ping(target, 'test-passcode', '203.0.113.7:6000');
    expect(res.status).toBe(429);
    expect(res.body.lockedOut).toBe(true);
    expect((await ping(target, 'test-passcode', '198.51.100.2:6000')).status).toBe(200);
  });

  it('lets the address back in after the window', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const target = fresh();
      for (let i = 0; i < MAX_WRONG; i++) await ping(target, 'guess', '203.0.113.7:1');
      vi.advanceTimersByTime(WINDOW_MS);
      expect((await ping(target, 'test-passcode', '203.0.113.7:2')).status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not count requests without a passcode', async () => {
    const target = fresh();
    for (let i = 0; i <= MAX_WRONG; i++) await request(target).get('/api/ping');
    const res = await request(target).get('/api/ping').set('x-pilot-passcode', 'test-passcode');
    expect(res.status).toBe(200);
  });
});

describe('CORS', () => {
  it('only ever allows WEB_ORIGIN', async () => {
    const res = await request(app).get('/api/health').set('Origin', 'http://evil.example');
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:4200');
  });

  it('lets the preflight through without a passcode', async () => {
    const res = await request(app)
      .options('/api/ping')
      .set('Origin', 'http://localhost:4200')
      .set('Access-Control-Request-Method', 'GET')
      .set('Access-Control-Request-Headers', 'x-pilot-passcode');
    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-headers']).toContain('x-pilot-passcode');
  });
});
