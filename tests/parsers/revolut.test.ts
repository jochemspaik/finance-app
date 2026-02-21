import { describe, it, expect } from 'vitest';
import { parseRevolut } from '../../src/lib/parsers/revolut.ts';

const HEADER = 'Date started (UTC),Date completed (UTC),ID,Type,State,Description,Reference,Payer,Card number,Card label,Card state,Orig currency,Orig amount,Payment currency,Amount,Total amount,Exchange rate,Fee,Fee currency,Balance,Account,Beneficiary account number,Beneficiary sort code or routing number,Beneficiary IBAN,Beneficiary BIC,MCC,Related transaction id,Spend program';

function csv(rows: string[]): string {
  return [HEADER, ...rows].join('\n');
}

describe('parseRevolut', () => {
  it('parses a card payment', () => {
    const input = csv([
      '2026-02-17,2026-02-19,abc-123,CARD_PAYMENT,COMPLETED,Google*youtube,,Jochem,516760******4281,Virtual,ACTIVE,EUR,13.99,EUR,-13.99,-13.99,,0.00,EUR,2257.10,EUR Main,,,,,5817,,',
    ]);
    const result = parseRevolut(input);
    expect(result.errors).toHaveLength(0);
    expect(result.transactions).toHaveLength(1);

    const tx = result.transactions[0];
    expect(tx.date).toBe('2026-02-17');
    expect(tx.description).toBe('Google*youtube');
    expect(tx.amountCents).toBe(-1399);
    expect(tx.currency).toBe('EUR');
    expect(tx.sourceAccount).toBe('revolut-holdings');
  });

  it('parses a positive transfer', () => {
    const input = csv([
      '2026-01-10,2026-01-10,def-456,TRANSFER,COMPLETED,Salary,,Employer,,,,EUR,2500.00,EUR,2500.00,2500.00,,0.00,EUR,5000.00,EUR Main,,,NL12BUNQ0123456789,,,',
    ]);
    const result = parseRevolut(input);
    expect(result.transactions).toHaveLength(1);
    expect(result.transactions[0].amountCents).toBe(250000);
    expect(result.transactions[0].counterpartyIban).toBe('NL12BUNQ0123456789');
  });

  it('skips non-COMPLETED rows', () => {
    const input = csv([
      '2026-02-17,2026-02-19,abc-123,CARD_PAYMENT,PENDING,Test,,Jochem,,,,EUR,5.00,EUR,-5.00,-5.00,,0.00,EUR,100.00,EUR Main,,,,,5817,,',
      '2026-02-17,2026-02-19,abc-124,CARD_PAYMENT,REVERTED,Test2,,Jochem,,,,EUR,3.00,EUR,-3.00,-3.00,,0.00,EUR,100.00,EUR Main,,,,,5817,,',
    ]);
    const result = parseRevolut(input);
    expect(result.transactions).toHaveLength(0);
  });

  it('generates unique dedupInput per transaction', () => {
    const input = csv([
      '2026-02-17,2026-02-19,abc-123,CARD_PAYMENT,COMPLETED,Shop A,,Jochem,,,,EUR,10.00,EUR,-10.00,-10.00,,0.00,EUR,100.00,EUR Main,,,,,5817,,',
      '2026-02-17,2026-02-19,abc-124,CARD_PAYMENT,COMPLETED,Shop B,,Jochem,,,,EUR,20.00,EUR,-20.00,-20.00,,0.00,EUR,80.00,EUR Main,,,,,5817,,',
    ]);
    const result = parseRevolut(input);
    expect(result.transactions).toHaveLength(2);
    expect(result.transactions[0].dedupInput).not.toBe(result.transactions[1].dedupInput);
  });

  it('uses Revolut ID for dedupInput', () => {
    const input = csv([
      '2026-02-17,2026-02-19,unique-uuid-here,CARD_PAYMENT,COMPLETED,Shop,,Jochem,,,,EUR,10.00,EUR,-10.00,-10.00,,0.00,EUR,100.00,EUR Main,,,,,5817,,',
    ]);
    const result = parseRevolut(input);
    expect(result.transactions[0].dedupInput).toContain('unique-uuid-here');
  });

  it('stores raw data as JSON', () => {
    const input = csv([
      '2026-02-17,2026-02-19,abc-123,CARD_PAYMENT,COMPLETED,Test,,Jochem,,,,EUR,5.00,EUR,-5.00,-5.00,,0.00,EUR,100.00,EUR Main,,,,,5817,,',
    ]);
    const result = parseRevolut(input);
    const raw = JSON.parse(result.transactions[0].rawData);
    expect(raw.ID).toBe('abc-123');
    expect(raw.Description).toBe('Test');
  });

  it('handles empty CSV body (header only)', () => {
    const result = parseRevolut(HEADER + '\n');
    expect(result.transactions).toHaveLength(0);
    expect(result.errors).toHaveLength(0);
  });

  it('records errors for rows with missing Amount', () => {
    const input = csv([
      '2026-02-17,2026-02-19,abc-123,CARD_PAYMENT,COMPLETED,Test,,Jochem,,,,EUR,5.00,EUR,,,,,EUR,100.00,EUR Main,,,,,5817,,',
    ]);
    const result = parseRevolut(input);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors[0].row).toBe(2);
  });

  it('handles BOM prefix', () => {
    const input = '\uFEFF' + csv([
      '2026-02-17,2026-02-19,abc-123,CARD_PAYMENT,COMPLETED,Test,,Jochem,,,,EUR,5.00,EUR,-5.00,-5.00,,0.00,EUR,100.00,EUR Main,,,,,5817,,',
    ]);
    const result = parseRevolut(input);
    expect(result.transactions).toHaveLength(1);
  });
});
