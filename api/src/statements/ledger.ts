import { createHash } from 'node:crypto';
import type { Extraction } from './schema.js';

/** differencePaise is the printed closing balance minus the one the rows add up to. */
export function reconcile({ statement, transactions }: Extraction) {
  const net = transactions.reduce(
    (sum, t) => sum + (t.direction === 'debit' ? t.amountPaise : -t.amountPaise),
    0,
  );
  // Spending lowers a savings balance but raises what is owed on a card.
  const expected =
    statement.openingBalancePaise + (statement.accountType === 'credit_card' ? net : -net);
  const differencePaise = statement.closingBalancePaise - expected;
  return { reconciled: differencePaise === 0, differencePaise };
}

/**
 * One hash per row from date + amount + description, so uploading a statement again adds
 * nothing. A repeat within one statement (two identical cab fares) is numbered, so both stay.
 */
export function withHashes(transactions: Extraction['transactions']) {
  const seen = new Map<string, number>();
  return transactions.map((t) => {
    // Punctuation and spacing are ignored: the model does not always copy them the same way.
    const description = t.description.toLowerCase().replace(/[^a-z0-9]/g, '');
    const key = `${t.date}|${t.amountPaise}|${description}`;
    const repeat = seen.get(key) ?? 0;
    seen.set(key, repeat + 1);
    const hash = createHash('sha256').update(`${key}|${repeat}`).digest('hex');
    return { ...t, hash };
  });
}
