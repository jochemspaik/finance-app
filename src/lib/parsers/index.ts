import { detectFormat } from './detect.ts';
import { parseBunq } from './bunq.ts';
import type { ParseResult } from './types.ts';

export { detectFormat } from './detect.ts';
export { parseBunq } from './bunq.ts';
export type { NormalizedTransaction, CsvFormat, ParseResult } from './types.ts';

export function parseCSV(csv: string): ParseResult {
  detectFormat(csv); // validates format
  return parseBunq(csv);
}
