/** An uploaded statement, as the API returns it. */
export interface Statement {
  _id: string;
  fileName: string;
  bank: string;
  accountType: 'savings' | 'credit_card';
  accountLast4: string;
  periodFrom: string;
  periodTo: string;
  reconciled: boolean;
  differencePaise: number;
  rowCount: number;
  duplicateCount: number;
}
