import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runTool, toolDefinitions } from '../src/agent/tools.js';
import { loadConfig } from '../src/config.js';
import { Transaction } from '../src/statements/models.js';

// Needs MONGODB_URI from api/.env, and works in its own database. Skipped without a URI.
const TEST_DB = 'expense-copilot-test-agent';
const { MONGODB_URI } = loadConfig();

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
  row('2026-10-05', 'Swiggy', 'Food', 20_000),
  row('2026-10-31', 'Landlord', 'Rent', 2_800_000),
  row('2026-11-01', 'ACME', 'Income', 14_500_000, 'credit'),
  row('2026-11-02', 'Swiggy', 'Food', 30_050),
  row('2026-11-03', 'Swiggy', 'Food', 19_950),
  row('2026-11-04', 'Swiggy Instamart', 'Groceries', 70_000),
  row('2026-11-05', 'Amazon', 'Shopping', 1_500_000),
  row('2026-11-06', 'Card bill', 'Transfer', 9_000_000),
];

it('describes every tool with a JSON schema', () => {
  expect(toolDefinitions.map((t) => t.function.name)).toEqual([
    'getSpendSummary',
    'listTransactions',
    'compareMonths',
    'getTopMerchants',
  ]);
  expect(toolDefinitions[1]!.function.parameters).toMatchObject({
    type: 'object',
    properties: { limit: { maximum: 25 } },
  });
});

it('returns an error for bad arguments instead of querying', async () => {
  for (const [name, args] of [
    ['getSpendSummary', { month: 'November', groupBy: 'category' }],
    ['listTransactions', { limit: 26 }],
    ['getTopMerchants', null],
    ['deleteEverything', {}],
  ] as const) {
    expect(await runTool(name, args)).toHaveProperty('error');
  }
});

describe.skipIf(!MONGODB_URI)('agent tools', () => {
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

  it('summarises a month by category, in rupees', async () => {
    expect(await runTool('getSpendSummary', { month: '2026-11', groupBy: 'category' })).toEqual({
      month: '2026-11',
      hasData: true,
      totalSpend: 'Rs 16,200',
      totalIncome: 'Rs 1,45,000',
      groups: [
        { category: 'Shopping', spend: 'Rs 15,000' },
        { category: 'Groceries', spend: 'Rs 700' },
        { category: 'Food', spend: 'Rs 500' },
      ],
    });
  });

  it('says when a month has no data', async () => {
    const empty = { month: '2025-01', hasData: false, availableMonths: ['2026-11', '2026-10'] };
    const month = '2025-01';
    expect(await runTool('getSpendSummary', { month, groupBy: 'merchant' })).toEqual(empty);
    expect(await runTool('getTopMerchants', { month })).toEqual(empty);
    expect(await runTool('listTransactions', { month })).toEqual(empty);
    expect(await runTool('compareMonths', { monthA: '2026-11', monthB: month })).toEqual(empty);
  });

  it('totals every match, even the ones past the limit', async () => {
    const res = await runTool('listTransactions', {
      month: '2026-11',
      merchant: 'swiggy',
      limit: 1,
    });
    expect(res).toMatchObject({
      matchCount: 3,
      shownCount: 1,
      totalSpend: 'Rs 1,200',
      spendByCategory: [
        { category: 'Groceries', spend: 'Rs 700', transactionCount: 1 },
        { category: 'Food', spend: 'Rs 500', transactionCount: 2 },
      ],
      transactions: [{ date: '2026-11-04', merchant: 'Swiggy Instamart', amount: 'Rs 700' }],
    });
  });

  it('compares two months, biggest change first', async () => {
    expect(await runTool('compareMonths', { monthA: '2026-10', monthB: '2026-11' })).toMatchObject({
      totalSpend: {
        monthA: 'Rs 28,200',
        monthB: 'Rs 16,200',
        change: '-Rs 12,000',
        direction: 'less',
      },
      categories: [
        { category: 'Rent', change: '-Rs 28,000' },
        { category: 'Shopping', change: 'Rs 15,000' },
        { category: 'Groceries', change: 'Rs 700' },
        { category: 'Food', change: 'Rs 300', direction: 'more' },
      ],
    });
  });

  it('ranks the top n merchants', async () => {
    expect(await runTool('getTopMerchants', { month: '2026-11', n: 2 })).toEqual({
      month: '2026-11',
      hasData: true,
      merchants: [
        { rank: 1, merchant: 'Amazon', spend: 'Rs 15,000' },
        { rank: 2, merchant: 'Swiggy Instamart', spend: 'Rs 700' },
      ],
    });
  });
});
