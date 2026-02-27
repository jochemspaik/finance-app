import { describe, it, expect } from 'vitest';
import { mapBunqPayment, type BunqPayment } from '../server/bunq-client.ts';

const TEST_ACCOUNT_ID = 7230806;
const TEST_SOURCE_ACCOUNT = 'bunq-prive';

function makePayment(overrides: Partial<BunqPayment> = {}): BunqPayment {
  return {
    id: 123456789,
    created: '2026-02-15 14:30:00.000000',
    amount: { value: '-12.50', currency: 'EUR' },
    description: 'Betaling met pin',
    counterparty_alias: { display_name: 'Albert Heijn' },
    type: 'BUNQ',
    sub_type: 'PAYMENT',
    ...overrides,
  };
}

function map(overrides: Partial<BunqPayment> = {}) {
  return mapBunqPayment(makePayment(overrides), TEST_ACCOUNT_ID, TEST_SOURCE_ACCOUNT);
}

describe('mapBunqPayment', () => {
  it('maps a standard payment correctly', () => {
    const result = map();

    expect(result.date).toBe('2026-02-15');
    expect(result.description).toBe('Albert Heijn - Betaling met pin');
    expect(result.amountCents).toBe(-1250);
    expect(result.currency).toBe('EUR');
    expect(result.sourceAccount).toBe('bunq-prive');
    expect(result.dedupInput).toBe(`bunq:${TEST_ACCOUNT_ID}:payment:123456789`);
  });

  it('converts positive income amounts correctly', () => {
    const result = map({ amount: { value: '3500.00', currency: 'EUR' } });
    expect(result.amountCents).toBe(350000);
  });

  it('handles fractional cent rounding', () => {
    const result = map({ amount: { value: '-9.99', currency: 'EUR' } });
    expect(result.amountCents).toBe(-999);
  });

  it('combines counterparty and description when different', () => {
    const result = map({
      counterparty_alias: { display_name: 'Coolblue' },
      description: 'Order #12345',
    });
    expect(result.description).toBe('Coolblue - Order #12345');
  });

  it('uses only counterparty when description matches', () => {
    const result = map({
      counterparty_alias: { display_name: 'Albert Heijn' },
      description: 'Albert Heijn',
    });
    expect(result.description).toBe('Albert Heijn');
  });

  it('uses only counterparty when description is empty', () => {
    const result = map({
      counterparty_alias: { display_name: 'J. de Vries' },
      description: '',
    });
    expect(result.description).toBe('J. de Vries');
  });

  it('falls back to description when no counterparty', () => {
    const result = map({
      counterparty_alias: { display_name: '' },
      description: 'iDEAL betaling',
    });
    expect(result.description).toBe('iDEAL betaling');
  });

  it('falls back to "Onbekend" when both empty', () => {
    const result = map({
      counterparty_alias: { display_name: '' },
      description: '',
    });
    expect(result.description).toBe('Onbekend');
  });

  it('extracts date from Bunq timestamp format', () => {
    const result = map({ created: '2025-12-31 23:59:59.999999' });
    expect(result.date).toBe('2025-12-31');
  });

  it('stores raw payment as JSON string', () => {
    const payment = makePayment();
    const result = mapBunqPayment(payment, TEST_ACCOUNT_ID, TEST_SOURCE_ACCOUNT);
    const parsed = JSON.parse(result.rawData);
    expect(parsed.id).toBe(123456789);
    expect(parsed.amount.value).toBe('-12.50');
  });

  it('includes account ID in dedup key', () => {
    const result = map({ id: 987654321 });
    expect(result.dedupInput).toBe(`bunq:${TEST_ACCOUNT_ID}:payment:987654321`);
  });

  it('uses provided sourceAccount', () => {
    const result = mapBunqPayment(makePayment(), 999, 'bunq-savings');
    expect(result.sourceAccount).toBe('bunq-savings');
    expect(result.dedupInput).toBe('bunq:999:payment:123456789');
  });
});
