import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { parseConfig } from '../src/config.js';
import { reconcile, withHashes } from '../src/statements/ledger.js';
import { extractionSchema, type Extraction } from '../src/statements/schema.js';

const app = createApp(parseConfig({ PILOT_PASSCODE: 'test-passcode' }));
const upload = (content: Buffer) =>
  request(app)
    .post('/api/statements')
    .set('x-pilot-passcode', 'test-passcode')
    .attach('file', content, 'statement.pdf');

const row = (amountPaise: number, direction: 'debit' | 'credit') => ({
  date: '2026-11-02',
  referenceNumber: '',
  description: 'UPI/SWIGGY',
  merchant: 'Swiggy',
  amountPaise,
  direction,
  category: 'Food' as const,
});

const extraction = (
  accountType: 'savings' | 'credit_card',
  openingBalancePaise: number,
  closingBalancePaise: number,
): Extraction => ({
  statement: {
    bank: 'Kaveri Bank',
    accountType,
    accountLast4: '4821',
    periodFrom: '2026-11-01',
    periodTo: '2026-11-30',
    openingBalancePaise,
    closingBalancePaise,
  },
  transactions: [row(3000, 'debit'), row(1000, 'credit')],
});

describe('POST /api/statements rejects bad uploads', () => {
  it('needs the passcode', async () => {
    const res = await request(app).post('/api/statements');
    expect(res.status).toBe(401);
  });

  it('needs a file', async () => {
    const res = await request(app).post('/api/statements').set('x-pilot-passcode', 'test-passcode');
    expect(res.status).toBe(400);
  });

  it('checks the %PDF magic bytes, not the file name', async () => {
    const res = await upload(Buffer.from('hello, not a pdf'));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Only PDF files are accepted.');
  });

  it('refuses files over 5 MB', async () => {
    const res = await upload(Buffer.concat([Buffer.from('%PDF'), Buffer.alloc(5 * 1024 * 1024)]));
    expect(res.status).toBe(413);
  });
});

describe('reconcile', () => {
  it('takes debits off a savings balance', () => {
    expect(reconcile(extraction('savings', 10000, 8000))).toEqual({
      reconciled: true,
      differencePaise: 0,
    });
  });

  it('adds debits to what is owed on a credit card', () => {
    expect(reconcile(extraction('credit_card', 10000, 12000)).reconciled).toBe(true);
  });

  it('reports the difference when the rows do not add up', () => {
    expect(reconcile(extraction('savings', 10000, 8500))).toEqual({
      reconciled: false,
      differencePaise: 500,
    });
  });
});

describe('duplicate hashes', () => {
  it('are the same on a second upload, but keep identical rows of one statement apart', () => {
    const rows = [row(3000, 'debit'), row(3000, 'debit')];
    const hashes = withHashes(rows).map((r) => r.hash);
    expect(new Set(hashes).size).toBe(2);
    const reread = rows.map((r) => ({ ...r, description: 'upi swiggy' }));
    expect(withHashes(reread).map((r) => r.hash)).toEqual(hashes);
  });
});

describe('extraction validation', () => {
  it('rejects fractional paise and impossible dates', () => {
    const good = extraction('savings', 10000, 8000);
    expect(extractionSchema.safeParse(good).success).toBe(true);
    for (const bad of [{ amountPaise: 10.5 }, { date: '2026-02-30' }]) {
      const transactions = [{ ...good.transactions[0], ...bad }];
      expect(extractionSchema.safeParse({ ...good, transactions }).success).toBe(false);
    }
  });
});
