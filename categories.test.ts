import { describe, expect, test } from 'bun:test';
import { parseCategories } from './categories';

describe('parseCategories', () => {
  test('returns an empty map when no IDs are provided', () => {
    expect(parseCategories(undefined, undefined).size).toBe(0);
    expect(parseCategories('', '').size).toBe(0);
  });

  test('pairs IDs with their labels', () => {
    const result = parseCategories('111,222', 'Gaming,Music');
    expect(result.get('111')).toEqual({ id: '111', name: 'Gaming' });
    expect(result.get('222')).toEqual({ id: '222', name: 'Music' });
  });

  test('trims whitespace around IDs and names', () => {
    const result = parseCategories(' 111 , 222 ', ' Gaming , Music ');
    expect(result.get('111')?.name).toBe('Gaming');
    expect(result.get('222')?.name).toBe('Music');
  });

  test('falls back to default names when none are given', () => {
    const result = parseCategories('111,222', undefined);
    expect(result.get('111')?.name).toBe('Voice 1');
    expect(result.get('222')?.name).toBe('Voice 2');
  });

  test('falls back to defaults and warns when counts mismatch', () => {
    let warned = '';
    const result = parseCategories('111,222,333', 'Gaming,Music', (msg) => {
      warned = msg;
    });
    expect(result.get('111')?.name).toBe('Voice 1');
    expect(result.size).toBe(3);
    expect(warned).toContain("doesn't match");
  });

  test('ignores empty entries from trailing commas', () => {
    const result = parseCategories('111,,222,', 'Gaming,Music');
    expect(result.size).toBe(2);
  });
});
