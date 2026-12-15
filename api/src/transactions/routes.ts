import { Router, type Response } from 'express';
import { isValidObjectId } from 'mongoose';
import { z } from 'zod';
import { CATEGORIES } from '../categories.js';
import { isDbConnected } from '../db.js';
import { Transaction } from '../statements/models.js';
import { containsText, getMonths, getSummary, inMonth } from './summary.js';

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'month must be YYYY-MM');
// The web app may send a filter that is not set as an empty value.
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

const summaryQuery = z.object({ month });
const listQuery = z.object({
  month: optional(month),
  category: optional(z.enum(CATEGORIES)),
  search: optional(z.string().max(100)),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(25),
});
const categoryUpdate = z.strictObject({ category: z.enum(CATEGORIES) });

const badRequest = (res: Response, error: z.ZodError) =>
  res.status(400).json({ error: error.issues[0]?.message ?? 'Bad request.' });

export function transactionRoutes(): Router {
  const router = Router();

  // Without this a query would wait for Mongoose to time out.
  router.use(['/summary', '/months', '/transactions'], (_req, res, next) => {
    if (isDbConnected()) next();
    else res.status(503).json({ error: 'The database is not connected.' });
  });

  router.get('/summary', async (req, res) => {
    const query = summaryQuery.safeParse(req.query);
    if (!query.success) return void badRequest(res, query.error);
    res.json(await getSummary(query.data.month));
  });

  router.get('/months', async (_req, res) => {
    res.json(await getMonths());
  });

  router.get('/transactions', async (req, res) => {
    const query = listQuery.safeParse(req.query);
    if (!query.success) return void badRequest(res, query.error);
    const { month, category, search, page, pageSize } = query.data;

    const contains = search && containsText(search);
    const filter = {
      ...(month && { date: inMonth(month) }),
      ...(category && { category }),
      ...(contains && { $or: [{ merchant: contains }, { description: contains }] }),
    };
    const [items, total] = await Promise.all([
      Transaction.find(filter)
        .select('date merchant description category amountPaise direction')
        .sort({ date: -1, _id: -1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .lean(),
      Transaction.countDocuments(filter),
    ]);
    res.json({ items, total, page, pageSize });
  });

  router.patch('/transactions/:id', async (req, res) => {
    const body = categoryUpdate.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: 'Send a category from the list, and nothing else.' });
      return;
    }
    const { id } = req.params;
    const updated = isValidObjectId(id)
      ? await Transaction.findByIdAndUpdate(id, body.data, { returnDocument: 'after' }).lean()
      : null;
    if (!updated) {
      res.status(404).json({ error: 'Transaction not found.' });
      return;
    }
    res.json(updated);
  });

  return router;
}
