export interface Transaction {
  _id: string;
  date: string;
  merchant: string;
  description: string;
  category: string;
  amountPaise: number;
  direction: 'debit' | 'credit';
}

export interface TransactionPage {
  items: Transaction[];
  total: number;
  page: number;
  pageSize: number;
}
