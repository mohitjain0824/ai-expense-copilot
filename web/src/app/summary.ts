/** One month's totals, as GET /api/summary returns them. */
export interface MonthTotals {
  month: string;
  totalSpendPaise: number;
  totalIncomePaise: number;
  byCategory: { category: string; paise: number }[];
  topMerchants: { merchant: string; paise: number }[];
}

export interface Summary extends MonthTotals {
  previous: MonthTotals;
}
