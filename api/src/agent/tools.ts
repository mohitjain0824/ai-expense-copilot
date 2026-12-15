import type { ChatCompletionFunctionTool } from 'openai/resources/chat/completions';
import { z } from 'zod';
import { CATEGORIES } from '../categories.js';
import { formatRupees } from '../money.js';
import { Transaction } from '../statements/models.js';
import {
  containsText,
  getMonths,
  inMonth,
  monthTotals,
  spendBy,
  type Group,
} from '../transactions/summary.js';

// Amounts leave these tools already formatted, so the model never converts or adds money.

const month = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
  .describe('Month as YYYY-MM');
const count = z.number().int().min(1).max(25);

/** Said instead of zeroes, so the model does not report "Rs 0" for a month it knows nothing of. */
const noData = async (requested: string) => ({
  month: requested,
  hasData: false,
  availableMonths: await getMonths(),
});

const spendSummaryArgs = z.object({ month, groupBy: z.enum(['category', 'merchant']) });

export async function getSpendSummary({ month, groupBy }: z.infer<typeof spendSummaryArgs>) {
  const totals = await monthTotals(month);
  if (!totals.transactionCount) return noData(month);
  const groups =
    groupBy === 'category'
      ? totals.byCategory.map((c) => ({ category: c.category, spend: formatRupees(c.paise) }))
      : totals.merchants.map((m) => ({ merchant: m.merchant, spend: formatRupees(m.paise) }));
  return {
    month,
    hasData: true,
    totalSpend: formatRupees(totals.totalSpendPaise),
    totalIncome: formatRupees(totals.totalIncomePaise),
    groups,
  };
}

const listArgs = z.object({
  month: month.optional(),
  category: z.enum(CATEGORIES).optional(),
  merchant: z.string().min(1).max(100).optional().describe('Part of the merchant name'),
  limit: count.default(25),
});

export async function listTransactions({
  month,
  category,
  merchant,
  limit,
}: z.input<typeof listArgs>) {
  const filter = {
    ...(month && { date: inMonth(month) }),
    ...(category && { category }),
    ...(merchant && { merchant: containsText(merchant) }),
  };
  const [rows, matchCount, byCategory] = await Promise.all([
    Transaction.find(filter)
      .sort({ date: -1, _id: -1 })
      .limit(limit ?? 25)
      .lean(),
    Transaction.countDocuments(filter),
    Transaction.aggregate<Group>([{ $match: filter }, ...spendBy('category')]),
  ]);
  if (!matchCount && month && !(await Transaction.exists({ date: inMonth(month) }))) {
    return noData(month);
  }
  return {
    matchCount,
    shownCount: rows.length,
    // Over every match, not only the rows shown. Income and Transfer are not spend.
    totalSpend: formatRupees(byCategory.reduce((sum, c) => sum + c.paise, 0)),
    spendByCategory: byCategory.map((c) => ({
      category: c._id,
      spend: formatRupees(c.paise),
      transactionCount: c.count,
    })),
    transactions: rows.map((t) => ({
      date: t.date,
      merchant: t.merchant,
      category: t.category,
      amount: formatRupees(t.amountPaise),
      direction: t.direction,
    })),
  };
}

const compareArgs = z.object({ monthA: month, monthB: month });

/** Every change is monthB minus monthA. */
export async function compareMonths({ monthA, monthB }: z.infer<typeof compareArgs>) {
  const [a, b] = await Promise.all([monthTotals(monthA), monthTotals(monthB)]);
  if (!a.transactionCount) return noData(monthA);
  if (!b.transactionCount) return noData(monthB);

  const paiseByCategory = (totals: typeof a) =>
    new Map(totals.byCategory.map((c) => [c.category, c.paise]));
  const inA = paiseByCategory(a);
  const inB = paiseByCategory(b);
  const delta = (before: number, after: number) => ({
    monthA: formatRupees(before),
    monthB: formatRupees(after),
    change: formatRupees(after - before),
    direction: after > before ? 'more' : after < before ? 'less' : 'same',
  });

  const categories = [...new Set([...inA.keys(), ...inB.keys()])]
    .map((category) => ({
      category,
      before: inA.get(category) ?? 0,
      after: inB.get(category) ?? 0,
    }))
    // Biggest change first.
    .sort((x, y) => Math.abs(y.after - y.before) - Math.abs(x.after - x.before))
    .map(({ category, before, after }) => ({ category, ...delta(before, after) }));

  return {
    monthA,
    monthB,
    hasData: true,
    totalSpend: delta(a.totalSpendPaise, b.totalSpendPaise),
    totalIncome: delta(a.totalIncomePaise, b.totalIncomePaise),
    categories,
  };
}

const topMerchantsArgs = z.object({ month, n: count.default(5) });

export async function getTopMerchants({ month, n }: z.input<typeof topMerchantsArgs>) {
  const totals = await monthTotals(month);
  if (!totals.transactionCount) return noData(month);
  return {
    month,
    hasData: true,
    merchants: totals.merchants.slice(0, n ?? 5).map((m, index) => ({
      rank: index + 1,
      merchant: m.merchant,
      spend: formatRupees(m.paise),
    })),
  };
}

function tool<S extends z.ZodType>(
  name: string,
  description: string,
  schema: S,
  run: (args: z.output<S>) => Promise<object>,
) {
  const definition: ChatCompletionFunctionTool = {
    type: 'function',
    function: { name, description, parameters: z.toJSONSchema(schema, { io: 'input' }) },
  };
  return {
    definition,
    async call(args: unknown): Promise<object> {
      const parsed = schema.safeParse(args);
      // Returned rather than thrown, so the model can correct its arguments.
      return parsed.success ? run(parsed.data) : { error: z.prettifyError(parsed.error) };
    },
  };
}

const tools = [
  tool(
    'getSpendSummary',
    'Total spend and income for one month, with spend grouped by category or by merchant.',
    spendSummaryArgs,
    getSpendSummary,
  ),
  tool(
    'listTransactions',
    'Individual transactions, newest first, with totals over all matches. Every filter is optional.',
    listArgs,
    listTransactions,
  ),
  tool(
    'compareMonths',
    'Total and per-category spend of two months, with the change from monthA to monthB.',
    compareArgs,
    compareMonths,
  ),
  tool(
    'getTopMerchants',
    'The n merchants with the most spend in one month.',
    topMerchantsArgs,
    getTopMerchants,
  ),
];

export const toolDefinitions = tools.map((t) => t.definition);

export async function runTool(name: string, args: unknown): Promise<object> {
  const found = tools.find((t) => t.definition.function.name === name);
  return found ? found.call(args) : { error: `There is no tool called ${name}.` };
}
