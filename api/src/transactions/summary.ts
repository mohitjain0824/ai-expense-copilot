import type { PipelineStage } from 'mongoose';
import { Transaction } from '../statements/models.js';

const TOP_MERCHANTS = 5;

/** Matches every date of a YYYY-MM month, since dates are stored as YYYY-MM-DD strings. */
export const inMonth = (month: string) => ({ $gte: `${month}-01`, $lte: `${month}-31` });

/** Matches text anywhere, ignoring case. The input is plain text, not a pattern. */
export const containsText = (text: string) =>
  new RegExp(text.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

export function previousMonth(month: string): string {
  const [year, number] = month.split('-').map(Number) as [number, number];
  // Month numbers are 1-based here and 0-based in Date, so number - 2 is the month before.
  return new Date(Date.UTC(year, number - 2)).toISOString().slice(0, 7);
}

// A refund is a credit in a spend category, so it comes off what was spent.
const signedPaise = (positive: 'debit' | 'credit') => ({
  $cond: [{ $eq: ['$direction', positive] }, '$amountPaise', { $multiply: ['$amountPaise', -1] }],
});

/** Sums spend per category or merchant, largest first. Income and Transfer are not spend. */
export const spendBy = (field: 'category' | 'merchant'): PipelineStage.FacetPipelineStage[] => [
  { $match: { category: { $nin: ['Income', 'Transfer'] } } },
  { $group: { _id: `$${field}`, paise: { $sum: signedPaise('debit') }, count: { $sum: 1 } } },
  { $sort: { paise: -1, _id: 1 } },
];

export interface Group {
  _id: string;
  paise: number;
  count: number;
}

/** One month's totals, with every merchant. The dashboard and the chat agent both use it. */
export async function monthTotals(month: string) {
  const [facets] = await Transaction.aggregate<{
    income: Group[];
    categories: Group[];
    merchants: Group[];
    rows: { count: number }[];
  }>([
    { $match: { date: inMonth(month) } },
    {
      $facet: {
        income: [
          { $match: { category: 'Income' } },
          { $group: { _id: null, paise: { $sum: signedPaise('credit') } } },
        ],
        categories: spendBy('category'),
        merchants: spendBy('merchant'),
        rows: [{ $count: 'count' }],
      },
    },
  ]);
  const { income = [], categories = [], merchants = [], rows = [] } = facets ?? {};
  return {
    month,
    transactionCount: rows[0]?.count ?? 0,
    totalSpendPaise: categories.reduce((sum, c) => sum + c.paise, 0),
    totalIncomePaise: income[0]?.paise ?? 0,
    byCategory: categories.map((c) => ({ category: c._id, paise: c.paise })),
    merchants: merchants.map((m) => ({ merchant: m._id, paise: m.paise })),
  };
}

/** The shape GET /api/summary returns for one month. */
async function dashboardTotals(month: string) {
  const { transactionCount, merchants, ...totals } = await monthTotals(month);
  return { ...totals, topMerchants: merchants.slice(0, TOP_MERCHANTS) };
}

export async function getSummary(month: string) {
  const [current, previous] = await Promise.all([
    dashboardTotals(month),
    dashboardTotals(previousMonth(month)),
  ]);
  return { ...current, previous };
}

/** Months that have transactions, latest first. */
export async function getMonths(): Promise<string[]> {
  const months = await Transaction.aggregate<{ _id: string }>([
    { $group: { _id: { $substrBytes: ['$date', 0, 7] } } },
    { $sort: { _id: -1 } },
  ]);
  return months.map((m) => m._id);
}
