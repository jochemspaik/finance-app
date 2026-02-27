import { describe, it, expect } from 'vitest';
import { detectFormat } from '../../src/lib/parsers/detect.ts';

describe('detectFormat', () => {
  it('detects Bunq from headers', () => {
    const csv = '"Date","Interest Date","Amount","Account","Counterparty","Name","Description"\ndata';
    expect(detectFormat(csv)).toBe('bunq');
  });

  it('throws on unknown format with user-friendly message', () => {
    const csv = 'col1,col2,col3\ndata';
    expect(() => detectFormat(csv)).toThrow('Onbekend CSV-formaat');
  });

  it('throws on empty input', () => {
    expect(() => detectFormat('')).toThrow();
  });

  it('handles BOM prefix', () => {
    const csv = '\uFEFF"Date","Interest Date","Amount","Account","Counterparty","Name","Description"\ndata';
    expect(detectFormat(csv)).toBe('bunq');
  });
});
