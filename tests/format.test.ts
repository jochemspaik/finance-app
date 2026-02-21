import { describe, it, expect } from 'vitest';
import { formatEuro, formatEuroCompact } from '../src/lib/format.ts';

// Intl.NumberFormat nl-NL uses U+00A0 (non-breaking space) between € and amount
const nbsp = '\u00A0';

describe('formatEuro', () => {
  it('formats positive cents to EUR', () => {
    expect(formatEuro(12345)).toBe(`€${nbsp}123,45`);
  });

  it('formats negative cents', () => {
    expect(formatEuro(-59310)).toBe(`€${nbsp}-593,10`);
  });

  it('formats zero', () => {
    expect(formatEuro(0)).toBe(`€${nbsp}0,00`);
  });

  it('formats large amounts with thousands separator', () => {
    expect(formatEuro(132100)).toBe(`€${nbsp}1.321,00`);
  });
});

describe('formatEuroCompact', () => {
  it('formats without decimals', () => {
    expect(formatEuroCompact(12345)).toBe(`€${nbsp}123`);
  });

  it('formats large amounts', () => {
    expect(formatEuroCompact(132100)).toBe(`€${nbsp}1.321`);
  });

  it('rounds down', () => {
    expect(formatEuroCompact(12349)).toBe(`€${nbsp}123`);
  });

  it('rounds up at 50+ cents', () => {
    expect(formatEuroCompact(12350)).toBe(`€${nbsp}124`);
  });
});
