import { model, Schema } from 'mongoose';
import { CATEGORIES } from '../categories.js';

const paise = { type: Number, required: true, validate: Number.isInteger };
const text = { type: String, required: true };

const statementSchema = new Schema(
  {
    fileName: text,
    bank: text,
    accountType: { ...text, enum: ['savings', 'credit_card'] },
    accountLast4: text,
    periodFrom: text,
    periodTo: text,
    openingBalancePaise: paise,
    closingBalancePaise: paise,
    reconciled: { type: Boolean, required: true },
    differencePaise: paise,
    /** Rows printed on the statement. */
    rowCount: { type: Number, required: true },
    /** Rows that were already saved by an earlier upload. */
    duplicateCount: { type: Number, required: true },
  },
  { timestamps: true },
);

const transactionSchema = new Schema({
  statementId: { type: Schema.Types.ObjectId, ref: 'Statement', required: true },
  date: text,
  description: text,
  merchant: text,
  amountPaise: paise,
  direction: { ...text, enum: ['debit', 'credit'] },
  category: { ...text, enum: CATEGORIES },
  hash: { ...text, unique: true },
});

export const Statement = model('Statement', statementSchema);
export const Transaction = model('Transaction', transactionSchema);
