export interface NormalizedTransaction {
  date: string;               // YYYY-MM-DD
  description: string;
  amountCents: number;        // negative = expense
  currency: string;           // 'EUR'
  sourceAccount: 'revolut-holdings' | 'bunq-prive';
  dedupInput: string;         // string that gets hashed for dedup
  rawData: string;            // JSON of original row
}

export type CsvFormat = 'revolut' | 'bunq';

export interface ParseResult {
  transactions: NormalizedTransaction[];
  errors: Array<{ row: number; message: string }>;
}
