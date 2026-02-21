import { detectFormat } from './detect.ts';
import { parseRevolut } from './revolut.ts';
import { parseBunq } from './bunq.ts';
import type { ParseResult } from './types.ts';

export { detectFormat } from './detect.ts';
export { parseRevolut } from './revolut.ts';
export { parseBunq } from './bunq.ts';
export type { NormalizedTransaction, CsvFormat, ParseResult } from './types.ts';

export function parseCSV(csv: string): ParseResult {
  const format = detectFormat(csv);
  switch (format) {
    case 'revolut':
      return parseRevolut(csv);
    case 'bunq':
      return parseBunq(csv);
  }
}
