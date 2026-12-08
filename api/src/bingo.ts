import { createHash } from 'node:crypto';

/**
 * The member's bingo card for a month: every catalog id ranked by a hash of
 * user, month and id, lowest 16 first. Input order does not matter, and a new
 * catalog row can displace at most one drink.
 */
export function pickCard(
  ids: number[],
  userId: string,
  month: string,
): number[] {
  return ids
    .map((id) => ({
      id,
      rank: createHash('sha256')
        .update(`${userId}:${month}:${id}`)
        .digest('hex'),
    }))
    .sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0))
    .slice(0, 16)
    .map((r) => r.id);
}
