import { describe, expect, test } from 'bun:test';
import { normalizeForLog } from './logFormat';

describe('normalizeForLog', () => {
  test('converts mathematical sans-serif italic to ASCII', () => {
    expect(normalizeForLog('𝘎𝘢𝘮𝘪𝘯𝘨')).toBe('Gaming');
  });

  test('leaves ordinary text untouched', () => {
    expect(normalizeForLog('Voice 1')).toBe('Voice 1');
  });

  test('converts the ring symbol to a degree sign', () => {
    expect(normalizeForLog('25˚')).toBe('25°');
  });

  test('handles an empty string', () => {
    expect(normalizeForLog('')).toBe('');
  });
});
