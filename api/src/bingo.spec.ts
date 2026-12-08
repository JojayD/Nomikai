import { pickCard } from './bingo';

const ids = Array.from({ length: 200 }, (_, i) => i + 1);

describe('pickCard', () => {
  it('is deterministic and returns 16 unique catalog ids', () => {
    const card = pickCard(ids, 'user-a', '2026-12');
    expect(pickCard(ids, 'user-a', '2026-12')).toEqual(card);
    expect(new Set(card).size).toBe(16);
    expect(card.every((id) => ids.includes(id))).toBe(true);
  });

  it('differs by user and by month', () => {
    const card = pickCard(ids, 'user-a', '2026-12');
    expect(pickCard(ids, 'user-b', '2026-12')).not.toEqual(card);
    expect(pickCard(ids, 'user-a', '2027-01')).not.toEqual(card);
  });

  it('ignores input order', () => {
    expect(pickCard([...ids].reverse(), 'user-a', '2026-12')).toEqual(
      pickCard(ids, 'user-a', '2026-12'),
    );
  });

  it('a new catalog drink displaces at most one square', () => {
    let entered = 0;
    for (let u = 0; u < 300; u++) {
      const before = pickCard(ids, `user-${u}`, '2026-12');
      const after = pickCard([...ids, 201], `user-${u}`, '2026-12');
      if (after.includes(201)) {
        entered++;
        // the newcomer pushes out the old 16th; the other 15 keep their order
        expect(after.filter((id) => id !== 201)).toEqual(before.slice(0, 15));
      } else {
        expect(after).toEqual(before);
      }
    }
    expect(entered).toBeGreaterThan(0);
  });
});
