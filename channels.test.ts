import { describe, expect, test } from 'bun:test';
import { computeChannelAdjustment, orderChannelsForNumbering, renderChannelName } from './channels';

describe('renderChannelName', () => {
  test('substitutes category and number', () => {
    expect(renderChannelName('{category} {number}', 'Gaming', 2)).toBe('Gaming 2');
  });

  test('supports custom templates', () => {
    expect(renderChannelName('[{category}] Room {number}', 'Music', 5)).toBe('[Music] Room 5');
  });

  test('replaces every occurrence of a placeholder', () => {
    expect(renderChannelName('{number}-{category}-{number}', 'X', 3)).toBe('3-X-3');
  });
});

describe('orderChannelsForNumbering', () => {
  type Ch = { id: string; position: number };
  const order = (channels: Ch[], occupied: Set<string>) =>
    orderChannelsForNumbering(
      channels,
      (c) => occupied.has(c.id),
      (c) => c.position,
    ).map((c) => c.id);

  test('puts occupied channels before empty ones', () => {
    const channels = [
      { id: 'a', position: 0 },
      { id: 'b', position: 1 },
      { id: 'c', position: 2 },
    ];
    expect(order(channels, new Set(['c']))).toEqual(['c', 'a', 'b']);
  });

  test('orders each group by position', () => {
    const channels = [
      { id: 'a', position: 2 },
      { id: 'b', position: 0 },
      { id: 'c', position: 1 },
    ];
    expect(order(channels, new Set(['a', 'b']))).toEqual(['b', 'a', 'c']);
  });

  test('does not mutate the input array', () => {
    const channels = [
      { id: 'a', position: 1 },
      { id: 'b', position: 0 },
    ];
    orderChannelsForNumbering(
      channels,
      () => false,
      (c) => c.position,
    );
    expect(channels.map((c) => c.id)).toEqual(['a', 'b']);
  });
});

describe('computeChannelAdjustment', () => {
  const base = { minTotalChannels: 3, bufferChannels: 1 };

  test('creates channels up to the minimum when none exist', () => {
    expect(computeChannelAdjustment({ ...base, totalChannels: 0, emptyChannels: 0 })).toEqual({
      create: 3,
      delete: 0,
    });
  });

  test('creates a buffer channel when all are full', () => {
    expect(computeChannelAdjustment({ ...base, totalChannels: 3, emptyChannels: 0 })).toEqual({
      create: 1,
      delete: 0,
    });
  });

  test('does nothing when both minimums are already met', () => {
    expect(computeChannelAdjustment({ ...base, totalChannels: 3, emptyChannels: 1 })).toEqual({
      create: 0,
      delete: 0,
    });
  });

  test('creates a buffer channel when occupied count grows', () => {
    expect(computeChannelAdjustment({ ...base, totalChannels: 4, emptyChannels: 0 })).toEqual({
      create: 1,
      delete: 0,
    });
  });

  test('deletes excess empty channels beyond the buffer', () => {
    // 6 total, 3 occupied, 3 empty -> need max(3, 3+1)=4, delete down to buffer.
    expect(computeChannelAdjustment({ ...base, totalChannels: 6, emptyChannels: 3 })).toEqual({
      create: 0,
      delete: 2,
    });
  });

  test('never deletes below the buffer requirement', () => {
    expect(computeChannelAdjustment({ ...base, totalChannels: 4, emptyChannels: 1 })).toEqual({
      create: 0,
      delete: 0,
    });
  });

  test('respects a larger buffer setting', () => {
    expect(
      computeChannelAdjustment({
        minTotalChannels: 3,
        bufferChannels: 2,
        totalChannels: 3,
        emptyChannels: 1,
      }),
    ).toEqual({ create: 1, delete: 0 });
  });
});
