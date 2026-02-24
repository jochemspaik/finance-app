import { describe, it, expect } from 'vitest';
import { parseCSV } from '../../src/lib/parsers/index.ts';

describe('parseCSV', () => {
  it('auto-detects and parses Revolut CSV', () => {
    const csv = [
      'Date started (UTC),Date completed (UTC),ID,Type,State,Description,Reference,Payer,Card number,Card label,Card state,Orig currency,Orig amount,Payment currency,Amount,Total amount,Exchange rate,Fee,Fee currency,Balance,Account,Beneficiary account number,Beneficiary sort code or routing number,Beneficiary IBAN,Beneficiary BIC,MCC,Related transaction id,Spend program',
      '2026-02-17,2026-02-19,abc-123,CARD_PAYMENT,COMPLETED,Test,,Jochem,,,,EUR,5.00,EUR,-5.00,-5.00,,0.00,EUR,100.00,EUR Main,,,,,5817,,',
    ].join('\n');

    const result = parseCSV(csv);
    expect(result.transactions).toHaveLength(1);
    expect(result.transactions[0].sourceAccount).toBe('revolut-holdings');
  });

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
