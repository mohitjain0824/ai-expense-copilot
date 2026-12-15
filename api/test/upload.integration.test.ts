import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { Statement, Transaction } from '../src/statements/models.js';

// Calls the real Azure OpenAI mini deployment and MongoDB from api/.env. It works in its
// own database, so the pilot's data is never touched. Skipped where api/.env is not set up.
const TEST_DB = 'expense-copilot-test';
const config = loadConfig();
const configured = Boolean(
  config.MONGODB_URI && config.AZURE_OPENAI_API_KEY && config.AZURE_OPENAI_MINI_DEPLOYMENT,
);

describe.skipIf(!configured)('uploading the sample statements', () => {
  const app = createApp({ ...config, PILOT_PASSCODE: 'test-passcode' });
  const as = (test: request.Test) => test.set('x-pilot-passcode', 'test-passcode');
  const upload = (fileName: string) =>
    as(request(app).post('/api/statements')).attach(
      'file',
      fileURLToPath(new URL(`../../samples/${fileName}`, import.meta.url)),
    );

  beforeAll(async () => {
    await mongoose.connect(config.MONGODB_URI, { dbName: TEST_DB });
    expect(mongoose.connection.name).toBe(TEST_DB);
    await mongoose.connection.dropDatabase();
    await Promise.all([Statement.init(), Transaction.init()]);
  }, 30_000);

  afterAll(async () => {
    if (mongoose.connection.name === TEST_DB) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it.each([
    ['Kaveri_Bank_Savings_Oct_2026.pdf', 28, 'savings', '4821'],
    ['Kaveri_Bank_Savings_Nov_2026.pdf', 32, 'savings', '4821'],
    ['Deccan_Bank_Credit_Card_Nov_2026.pdf', 17, 'credit_card', '7713'],
  ])(
    'reads %s: %i rows, reconciled',
    async (fileName, rows, accountType, accountLast4) => {
      const res = await upload(fileName);

      expect(res.status, JSON.stringify(res.body)).toBe(201);
      expect(res.body).toMatchObject({
        accountType,
        accountLast4,
        rowCount: rows,
        duplicateCount: 0,
        reconciled: true,
        differencePaise: 0,
      });
      expect(await Transaction.countDocuments({ statementId: res.body._id })).toBe(rows);
    },
    120_000,
  );

  it('applies the category rules', async () => {
    const rows = await Transaction.find().lean();
    const categoriesFor = (pattern: RegExp) => [
      ...new Set(rows.filter((r) => pattern.test(r.description)).map((r) => r.category)),
    ];
    expect(categoriesFor(/SALARY/)).toEqual(['Income']);
    expect(categoriesFor(/CC PAYMENT|PAYMENT RECEIVED|RAHUL K|PRIYA S/)).toEqual(['Transfer']);
    expect(categoriesFor(/INSTAMART|ZEPTO|BIGBASKET|DMART/)).toEqual(['Groceries']);
    expect(categoriesFor(/ZOMATO|SWIGGY(?!\s*INSTAMART)/)).toEqual(['Food']);
  });

  it('skips every row when a statement is uploaded again', async () => {
    const before = await Transaction.countDocuments();

    const res = await upload('Kaveri_Bank_Savings_Oct_2026.pdf');

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ rowCount: 28, duplicateCount: 28 });
    expect(await Transaction.countDocuments()).toBe(before);
  }, 120_000);

  it('lists the uploads, then wipes everything on reset', async () => {
    const list = await as(request(app).get('/api/statements'));
    expect(list.body).toHaveLength(4);

    expect((await as(request(app).delete('/api/data'))).status).toBe(200);
    expect(await Statement.countDocuments()).toBe(0);
    expect(await Transaction.countDocuments()).toBe(0);
  });
});
