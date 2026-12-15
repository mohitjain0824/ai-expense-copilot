import { z } from 'zod';
import { CATEGORIES } from '../categories.js';

// The shape the model is asked for. Kept free of format rules because strict
// structured outputs accept only a subset of JSON Schema.
export const responseSchema = z.object({
  statement: z.object({
    bank: z.string(),
    accountType: z.enum(['savings', 'credit_card']),
    accountLast4: z.string(),
    periodFrom: z.string().describe('YYYY-MM-DD'),
    periodTo: z.string().describe('YYYY-MM-DD'),
    openingBalancePaise: z.number().describe('integer paise'),
    closingBalancePaise: z.number().describe('integer paise'),
  }),
  transactions: z.array(
    z.object({
      date: z.string().describe('YYYY-MM-DD'),
      // Asked for so that it does not end up in the description, which duplicates depend on.
      referenceNumber: z.string().describe('the separate reference column, or empty'),
      description: z.string(),
      merchant: z.string(),
      amountPaise: z.number().describe('integer paise, never negative'),
      direction: z.enum(['debit', 'credit']),
      category: z.enum(CATEGORIES),
    }),
  ),
});

// What we accept from the model.
const date = z.iso.date();
export const extractionSchema = z.object({
  statement: responseSchema.shape.statement.extend({
    accountLast4: z.string().regex(/^\d{4}$/),
    periodFrom: date,
    periodTo: date,
    openingBalancePaise: z.int(),
    closingBalancePaise: z.int(),
  }),
  transactions: z
    .array(
      responseSchema.shape.transactions.element.extend({
        date,
        amountPaise: z.int().nonnegative(),
      }),
    )
    .min(1),
});

export type Extraction = z.infer<typeof extractionSchema>;
