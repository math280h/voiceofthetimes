/**
 * Side-effect-free helpers for planning voice-channel layout: naming, ordering,
 * and how many channels to create or delete. These don't touch the Discord
 * client or the database, so they can be unit tested in isolation (see
 * channels.test.ts).
 */

/**
 * Render a channel name from a template.
 *
 * @example
 * renderChannelName('{category} {number}', 'Gaming', 2) // => 'Gaming 2'
 */
export function renderChannelName(
  template: string,
  category: string,
  channelNumber: number,
): string {
  return template.replaceAll('{category}', category).replaceAll('{number}', String(channelNumber));
}

/**
 * Order channels for sequential numbering: occupied channels first (so they get
 * the lowest numbers), then empty ones, each group ordered by its current
 * position. Returns a new array; the input is not mutated.
 */
export function orderChannelsForNumbering<T>(
  channels: readonly T[],
  isOccupied: (channel: T) => boolean,
  getPosition: (channel: T) => number,
): T[] {
  return [...channels].sort((a, b) => {
    const aOccupied = isOccupied(a);
    const bOccupied = isOccupied(b);
    if (aOccupied && !bOccupied) return -1;
    if (!aOccupied && bOccupied) return 1;
    return getPosition(a) - getPosition(b);
  });
}

/**
 * Decide how many channels to create or delete in a category to satisfy the
 * minimum-total and empty-buffer requirements.
 *
 * - Always keep at least `minTotalChannels` channels in total.
 * - Always keep at least `bufferChannels` empty channels available.
 * - Never delete a channel that would drop us below either minimum.
 *
 * Returns the number of channels to `create` and `delete` (never both > 0).
 */
export function computeChannelAdjustment(opts: {
  totalChannels: number;
  emptyChannels: number;
  minTotalChannels: number;
  bufferChannels: number;
}): { create: number; delete: number } {
  const { totalChannels, emptyChannels, minTotalChannels, bufferChannels } = opts;

  const occupiedChannels = totalChannels - emptyChannels;
  const neededChannels = Math.max(minTotalChannels, occupiedChannels + bufferChannels);

  if (totalChannels < neededChannels) {
    return { create: neededChannels - totalChannels, delete: 0 };
  }

  if (totalChannels > neededChannels && emptyChannels > bufferChannels) {
    return {
      create: 0,
      delete: Math.min(totalChannels - neededChannels, emptyChannels - bufferChannels),
    };
  }

  return { create: 0, delete: 0 };
}
