import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig, parseConfig } from '../src/config.js';
import { Transaction } from '../src/statements/models.js';
import { previousMonth } from '../src/transactions/summary.js';

// Needs MONGODB_URI from api/.env. It works in its own database, so the pilot's data is never
// touched, and not the upload test's one, which runs at the same time. Skipped without a URI.
const TEST_DB = 'expense-copilot-test-summary';
const { MONGODB_URI } = loadConfig();

const app = createApp(parseConfig({ PILOT_PASSCODE: 'test-passcode' }));
const as = (test: request.Test) => test.set('x-pilot-passcode', 'test-passcode');
const get = (url: string) => as(request(app).get(url));

const row = (
  date: string,
  merchant: string,
  category: string,
  amountPaise: number,
  direction: 'debit' | 'credit' = 'debit',
) => ({
  statementId: new mongoose.Types.ObjectId(),
  date,
  description: `UPI/${merchant.toUpperCase()}`,
  merchant,
  amountPaise,
  direction,
  category,
  hash: new mongoose.Types.ObjectId().toString(),
});

const seed = [
  row('2026-09-30', 'Swiggy', 'Food', 99_900),
  row('2026-10-01', 'ACME', 'Income', 10_000_000, 'credit'),
  row('2026-10-05', 'Swiggy', 'Food', 20_000),
  row('2026-10-31', 'Landlord', 'Rent', 2_800_000),
  row('2026-11-01', 'ACME', 'Income', 14_500_000, 'credit'),
  row('2026-11-02', 'Swiggy', 'Food', 30_050),
  row('2026-11-03', 'Swiggy', 'Food', 19_950),
  row('2026-11-04', 'Amazon', 'Shopping', 500_000),
  row('2026-11-05', 'Amazon', 'Shopping', 100_000, 'credit'), // a refund
  row('2026-11-06', 'Card bill', 'Transfer', 9_000_000),
  row('2026-11-07', 'Priya', 'Transfer', 60_000, 'credit'),
  row('2026-11-08', 'Landlord', 'Rent', 2_800_000),
  row('2026-11-09', 'Uber', 'Travel', 40_000),
  row('2026-11-10', 'HPCL', 'Fuel', 30_000),
  row('2026-11-11', 'Netflix', 'Subscriptions', 20_000),
  row('2026-11-30', 'Chai (stall)', 'Food', 1_000),
];

it('finds the month before, across a year boundary', () => {
  expect(previousMonth('2026-11')).toBe('2026-10');
  expect(previousMonth('2026-01')).toBe('2025-12');
});

describe.skipIf(!MONGODB_URI)('summary and transactions', () => {
  beforeAll(async () => {
    await mongoose.connect(MONGODB_URI, { dbName: TEST_DB });
    expect(mongoose.connection.name).toBe(TEST_DB);
    await mongoose.connection.dropDatabase();
    await Transaction.init();
    await Transaction.insertMany(seed);
  }, 30_000);

  afterAll(async () => {
    if (mongoose.connection.name === TEST_DB) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it('totals a month and the one before, leaving out Income and Transfer', async () => {
    const res = await get('/api/summary?month=2026-11');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      month: '2026-11',
      totalSpendPaise: 3_341_000,
      totalIncomePaise: 14_500_000,
      byCategory: [
        { category: 'Rent', paise: 2_800_000 },
        { category: 'Shopping', paise: 400_000 },
        { category: 'Food', paise: 51_000 },
        { category: 'Travel', paise: 40_000 },
        { category: 'Fuel', paise: 30_000 },
        { category: 'Subscriptions', paise: 20_000 },
      ],
      topMerchants: [
        { merchant: 'Landlord', paise: 2_800_000 },
        { merchant: 'Amazon', paise: 400_000 },
        { merchant: 'Swiggy', paise: 50_000 },
        { merchant: 'Uber', paise: 40_000 },
        { merchant: 'HPCL', paise: 30_000 },
      ],
      previous: {
        month: '2026-10',
        totalSpendPaise: 2_820_000,
        totalIncomePaise: 10_000_000,
        byCategory: [
          { category: 'Rent', paise: 2_800_000 },
          { category: 'Food', paise: 20_000 },
        ],
        topMerchants: [
          { merchant: 'Landlord', paise: 2_800_000 },
          { merchant: 'Swiggy', paise: 20_000 },
        ],
      },
    });
  });

  it('returns zeroes for a month without data', async () => {
    const res = await get('/api/summary?month=2025-01');
    expect(res.body).toMatchObject({
      totalSpendPaise: 0,
      totalIncomePaise: 0,
      byCategory: [],
      topMerchants: [],
    });
  });

  it('refuses a missing or malformed month', async () => {
    for (const query of ['', '?month=2026-13', '?month=November']) {
      expect((await get(`/api/summary${query}`)).status).toBe(400);
    }
  });

  it('lists the months that have data, latest first', async () => {
    expect((await get('/api/months')).body).toEqual(['2026-11', '2026-10', '2026-09']);
  });

  it('pages transactions, newest first', async () => {
    const first = await get('/api/transactions?pageSize=2');
    expect(first.body).toMatchObject({ total: seed.length, page: 1, pageSize: 2 });
    expect(first.body.items.map((t: { date: string }) => t.date)).toEqual([
      '2026-11-30',
      '2026-11-11',
    ]);
    const last = await get('/api/transactions?pageSize=2&page=8');
    expect(last.body.items.map((t: { date: string }) => t.date)).toEqual([
      '2026-10-01',
      '2026-09-30',
    ]);
  });

  it('filters by month, category and search together', async () => {
    const res = await get('/api/transactions?month=2026-11&category=Food&search=swig');
    expect(res.body.total).toBe(2);
    // Search is plain text, not a pattern.
    expect((await get('/api/transactions?search=(stall)')).body.total).toBe(1);
    expect((await get('/api/transactions?search=.*')).body.total).toBe(0);
    // Filters that are not set arrive empty.
    const all = await get('/api/transactions?month=&category=&search=');
    expect(all.body.total).toBe(seed.length);
  });

  it('changes a category, and the summary follows', async () => {
    const found = await get('/api/transactions?search=uber');
    const id: string = found.body.items[0]._id;
    const patch = (url: string, body: object) => as(request(app).patch(url)).send(body);

    expect((await patch(`/api/transactions/${id}`, { category: 'Holidays' })).status).toBe(400);
    expect((await patch(`/api/transactions/${id}`, { amountPaise: 1 })).status).toBe(400);
    expect((await patch('/api/transactions/nope', { category: 'Food' })).status).toBe(404);
    const missing = new mongoose.Types.ObjectId().toString();
    expect((await patch(`/api/transactions/${missing}`, { category: 'Food' })).status).toBe(404);

    const res = await patch(`/api/transactions/${id}`, { category: 'Transfer' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ category: 'Transfer', amountPaise: 40_000 });
    expect((await get('/api/summary?month=2026-11')).body.totalSpendPaise).toBe(3_301_000);
  });
});
