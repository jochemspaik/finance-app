import { describe, it, expect } from 'vitest';
import { parseAmountToCents } from '../../src/lib/parsers/amount.ts';

describe('parseAmountToCents', () => {
  describe('dot-decimal (Revolut)', () => {
    it('parses negative amount', () => {
      expect(parseAmountToCents('-4.09', 'dot-decimal')).toBe(-409);
    });

    it('parses positive amount', () => {
      expect(parseAmountToCents('2253.01', 'dot-decimal')).toBe(225301);
    });

    it('parses amount with comma thousands separator', () => {
      expect(parseAmountToCents('1,500.50', 'dot-decimal')).toBe(150050);
    });

    it('parses zero', () => {
      expect(parseAmountToCents('0.00', 'dot-decimal')).toBe(0);
    });

    it('parses negative zero', () => {
      expect(parseAmountToCents('-0.00', 'dot-decimal')).toBe(0);
    });
  });

  describe('comma-decimal (Bunq)', () => {
    it('parses negative amount', () => {
      expect(parseAmountToCents('-593,10', 'comma-decimal')).toBe(-59310);
    });

    it('parses negative with thousands separator', () => {
      expect(parseAmountToCents('-1.321,00', 'comma-decimal')).toBe(-132100);
    });

    it('parses positive amount', () => {
      expect(parseAmountToCents('1.500,50', 'comma-decimal')).toBe(150050);
    });

    it('parses zero', () => {
      expect(parseAmountToCents('0,00', 'comma-decimal')).toBe(0);
    });

    it('parses large amount', () => {
      expect(parseAmountToCents('12.345,67', 'comma-decimal')).toBe(1234567);
    });
  });

  describe('edge cases', () => {
    it('returns 0 for empty string', () => {
      expect(parseAmountToCents('', 'dot-decimal')).toBe(0);
    });

    it('returns 0 for dash', () => {
      expect(parseAmountToCents('-', 'dot-decimal')).toBe(0);
    });

    it('handles whitespace', () => {
      expect(parseAmountToCents('  -4.09  ', 'dot-decimal')).toBe(-409);
    });

    it('throws on unparseable input', () => {
      expect(() => parseAmountToCents('abc', 'dot-decimal')).toThrow('Cannot parse amount');
    });

    it('handles IEEE 754 edge case (0.1 + 0.2)', () => {
      // 19.99 should be exactly 1999, not 1998 or 2000
      expect(parseAmountToCents('19.99', 'dot-decimal')).toBe(1999);
    });
  });
});
