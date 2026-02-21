import { describe, it, expect } from 'vitest';
import { parseBunq } from '../../src/lib/parsers/bunq.ts';

const HEADER = '"Date","Interest Date","Amount","Account","Counterparty","Name","Description"';

function csv(rows: string[]): string {
  return [HEADER, ...rows].join('\n');
}

describe('parseBunq', () => {
  it('parses a negative payment', () => {
    const input = csv([
      '"2025-01-01","2025-01-01","-593,10","NL75BUNQ2097960790","NL04ADYB2017400157","Glamiranl","Some purchase"',
    ]);
    const result = parseBunq(input);
    expect(result.errors).toHaveLength(0);
    expect(result.transactions).toHaveLength(1);

    const tx = result.transactions[0];
    expect(tx.date).toBe('2025-01-01');
    expect(tx.description).toBe('Glamiranl - Some purchase');
    expect(tx.amountCents).toBe(-59310);
    expect(tx.currency).toBe('EUR');
    expect(tx.sourceAccount).toBe('bunq-prive');
  });

  it('parses a positive transfer', () => {
    const input = csv([
      '"2025-01-01","2025-01-01","800,00","NL75BUNQ2097960790","NL58BUNQ2097959059","OnPeople",""',
    ]);
    const result = parseBunq(input);
    expect(result.transactions).toHaveLength(1);
    expect(result.transactions[0].amountCents).toBe(80000);
  });

  it('extracts counterparty IBAN', () => {
    const input = csv([
      '"2025-01-01","2025-01-01","-10,00","NL75BUNQ2097960790","NL12RABO0123456789","Test","Desc"',
    ]);
    const result = parseBunq(input);
    expect(result.transactions[0].counterpartyIban).toBe('NL12RABO0123456789');
  });

  it('handles empty counterparty', () => {
    const input = csv([
      '"2025-01-01","2025-01-01","-5,00","NL75BUNQ2097960790","","","ATM withdrawal"',
    ]);
    const result = parseBunq(input);
    expect(result.transactions[0].counterpartyIban).toBeUndefined();
    expect(result.transactions[0].description).toBe('ATM withdrawal');
  });

  it('combines Name and Description', () => {
    const input = csv([
      '"2025-01-01","2025-01-01","-25,00","NL75BUNQ2097960790","NL12RABO0123","Albert Heijn","Groceries"',
    ]);
    const result = parseBunq(input);
    expect(result.transactions[0].description).toBe('Albert Heijn - Groceries');
  });

  it('uses only Name when Description is empty', () => {
    const input = csv([
      '"2025-01-01","2025-01-01","100,00","NL75BUNQ2097960790","NL12RABO0123","Salary Payment",""',
    ]);
    const result = parseBunq(input);
    expect(result.transactions[0].description).toBe('Salary Payment');
  });

  it('uses only Description when Name is empty', () => {
    const input = csv([
      '"2025-01-01","2025-01-01","-3,50","NL75BUNQ2097960790","","","Coffee shop"',
    ]);
    const result = parseBunq(input);
    expect(result.transactions[0].description).toBe('Coffee shop');
  });

  it('generates unique dedupInput per transaction', () => {
    const input = csv([
      '"2025-01-01","2025-01-01","-10,00","NL75BUNQ2097960790","NL12RABO0123","Shop A","Desc A"',
      '"2025-01-01","2025-01-01","-20,00","NL75BUNQ2097960790","NL34RABO0456","Shop B","Desc B"',
    ]);
    const result = parseBunq(input);
    expect(result.transactions).toHaveLength(2);
    expect(result.transactions[0].dedupInput).not.toBe(result.transactions[1].dedupInput);
  });

  it('stores raw data as JSON', () => {
    const input = csv([
      '"2025-01-01","2025-01-01","-5,00","NL75BUNQ2097960790","NL12RABO0123","Test","Desc"',
    ]);
    const result = parseBunq(input);
    const raw = JSON.parse(result.transactions[0].rawData);
    expect(raw.Name).toBe('Test');
    expect(raw.Amount).toBe('-5,00');
  });

  it('handles empty CSV body (header only)', () => {
    const result = parseBunq(HEADER + '\n');
    expect(result.transactions).toHaveLength(0);
    expect(result.errors).toHaveLength(0);
  });

  it('handles BOM prefix', () => {
    const input = '\uFEFF' + csv([
      '"2025-01-01","2025-01-01","-5,00","NL75BUNQ2097960790","","","Test"',
    ]);
    const result = parseBunq(input);
    expect(result.transactions).toHaveLength(1);
  });

  it('handles large amounts with thousands separator', () => {
    const input = csv([
      '"2025-01-01","2025-01-01","-1.321,00","NL75BUNQ2097960790","NL12RABO0123","Big Purchase","Desc"',
    ]);
    const result = parseBunq(input);
    expect(result.transactions[0].amountCents).toBe(-132100);
  });
});
