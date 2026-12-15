import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig, parseConfig } from '../src/config.js';
import { DAILY_LIMITS, takeDailyUse, Usage } from '../src/usage.js';

// Needs MONGODB_URI from api/.env and works in its own database. Azure is never called.
const create = vi.fn();
vi.mock('../src/ai/client.js', () => ({
  getAzureClient: () => ({ chat: { completions: { create } } }),
}));

const TEST_DB = 'expense-copilot-test-usage';
const { MONGODB_URI } = loadConfig();
const app = createApp(
  parseConfig({ PILOT_PASSCODE: 'test-passcode', AZURE_OPENAI_CHAT_DEPLOYMENT: 'chat' }),
);
const as = (test: request.Test) => test.set('x-pilot-passcode', 'test-passcode');
const chat = () =>
  as(request(app).post('/api/chat')).send({ messages: [{ role: 'user', content: 'Food?' }] });
const upload = () =>
  as(request(app).post('/api/statements')).attach(
    'file',
    fileURLToPath(new URL('../../samples/Kaveri_Bank_Savings_Oct_2026.pdf', import.meta.url)),
  );

describe.skipIf(!MONGODB_URI)('daily limit', () => {
  beforeAll(async () => {
    await mongoose.connect(MONGODB_URI, { dbName: TEST_DB });
    expect(mongoose.connection.name).toBe(TEST_DB);
  }, 30_000);

  beforeEach(async () => {
    create.mockReset();
    await mongoose.connection.dropDatabase();
  });

  afterAll(async () => {
    if (mongoose.connection.name === TEST_DB) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it('allows exactly the limit, even when requests arrive together', async () => {
    const taken = await Promise.all(
      Array.from({ length: DAILY_LIMITS.upload + 3 }, () => takeDailyUse('upload')),
    );
    expect(taken.filter(Boolean)).toHaveLength(DAILY_LIMITS.upload);
    expect(await takeDailyUse('chat')).toBe(true);
  }, 30_000);

  it('starts again the next day in India', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-11-30T18:00:00Z')); // 23:30 IST
      for (let i = 0; i < DAILY_LIMITS.upload; i++) await takeDailyUse('upload');
      expect(await takeDailyUse('upload')).toBe(false);
      vi.setSystemTime(new Date('2026-11-30T18:31:00Z')); // 00:01 IST
      expect(await takeDailyUse('upload')).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  }, 30_000);

  it('answers 429 without calling the model, and Reset data does not clear it', async () => {
    for (const kind of ['chat', 'upload'] as const) {
      for (let i = 0; i < DAILY_LIMITS[kind]; i++) await takeDailyUse(kind);
    }
    expect((await as(request(app).delete('/api/data'))).status).toBe(200);

    for (const res of [await chat(), await upload()]) {
      expect(res.status).toBe(429);
      expect(res.body.error).toMatch(/^Daily limit reached/);
    }
    expect(create).not.toHaveBeenCalled();
    expect(await Usage.countDocuments()).toBe(2);
  }, 60_000);
});
