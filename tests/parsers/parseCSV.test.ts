import { describe, it, expect } from 'vitest';
import { parseCSV } from '../../src/lib/parsers/index.ts';

describe('parseCSV', () => {
  it('auto-detects and parses Bunq CSV', () => {
    const csv = [
      '"Date","Interest Date","Amount","Account","Counterparty","Name","Description"',
      '"2025-01-01","2025-01-01","-10,00","NL75BUNQ123","NL12RABO456","Shop","Desc"',
    ].join('\n');

    const result = parseCSV(csv);
    expect(result.transactions).toHaveLength(1);
    expect(result.transactions[0].sourceAccount).toBe('bunq-prive');
  });

  it('throws on unknown CSV format', () => {
    const csv = 'col1,col2,col3\ndata1,data2,data3';
    expect(() => parseCSV(csv)).toThrow('Onbekend CSV-formaat');
  });
});
