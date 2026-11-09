// Fair allocation: seeded lottery + serpentine rounds.
// Everyone gets a first pick before anyone gets a second; the draw order alternates
// direction each round so last-in-round-1 is first-in-round-2. Anyone can re-run the
// draw with the published seed and get the same result.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedFromString(s) {
  let h = 2166136261;
  for (const ch of String(s)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * @param {object} p
 * @param {{id:string, wishes:string[]}[]} p.students  wishes = item ids, most wanted first
 * @param {string[]} p.availableItemIds
 * @param {number} p.cap  max items per student
 * @param {string} p.seed  public seed (e.g. a date or a published number)
 */
export function runLottery({ students, availableItemIds, cap = 3, seed, already = {} }) {
  const rng = mulberry32(seedFromString(seed));
  const order = shuffle(
    students.filter((s) => s.wishes && s.wishes.length).map((s) => s.id).sort(),
    rng,
  );
  const wishes = new Map(students.map((s) => [s.id, s.wishes || []]));
  const free = new Set(availableItemIds);
  // `already` = items a student holds from an earlier draw; they count toward the cap.
  const got = new Map(order.map((id) => [id, already[id] || 0]));
  const assignments = [];

  for (let round = 1; round <= cap; round++) {
    const seq = round % 2 === 1 ? order : order.slice().reverse();
    let any = false;
    for (const sid of seq) {
      if (got.get(sid) >= cap) continue;
      const pick = wishes.get(sid).find((itemId) => free.has(itemId));
      if (!pick) continue;
      free.delete(pick);
      got.set(sid, got.get(sid) + 1);
      assignments.push({ studentId: sid, itemId: pick, round });
      any = true;
    }
    if (!any) break;
  }

  const unmet = order.filter((sid) => !assignments.some((a) => a.studentId === sid) && !(already[sid] > 0));
  return { seed: String(seed), cap, order, assignments, unmet };
}
