// Season runner for the simulated demos: each click plays one phase of the season, deterministically.
import { setStatus, applyLottery, acceptSwap, declineSwap, makeGive, routeLeftovers, handOverBatch, stamp, isProtected } from './store.js';
import { finishRepair, benchMinutes } from './repair.js';
import { checkIn } from './staffing.js';
import { autoAssign } from './slots.js';
import { rngFor, DEMO_PIN, STAFF } from './demo.js';

export const PHASES = [
  { id: 'intake', title: 'Pledges & intake', blurb: 'People pledge; volunteers receive, weigh, store and triage.' },
  { id: 'repair', title: 'Repair day', blurb: 'The repair bench fixes what it can; the rest is stripped for parts or scrapped.' },
  { id: 'swap', title: 'Swap week', blurb: 'Owners accept or decline swap offers; unmatched swap items can switch to give.' },
  { id: 'draw', title: 'Draw day', blurb: 'Lottery with a published seed, then pickup slots for the winners.' },
  { id: 'pickup', title: 'Pickup day', blurb: 'Winners collect (PIN for valuables), owners collect stored items, no-shows go back to stock.' },
  { id: 'partners', title: 'Charity handoff', blurb: 'Leftovers routed by the partner rulebook; each partner signs for its batch.' },
  { id: 'report', title: 'Season report', blurb: 'Numbers, honors and receipts are final.' },
];

const attend = (s, role, rng) => {
  for (const sh of s.shifts.filter((x) => x.role === role)) for (const v of s.signups[sh.id] || []) if (rng() < 0.9) s = checkIn(s, sh.id, v);
  return s;
};
const volunteerNames = (s, role) => s.shifts.filter((x) => x.role === role).flatMap((x) => (s.signups[x.id] || []).map((v) => s.volunteers.find((y) => y.id === v)?.name)).filter(Boolean);

const RUN = {
  repair(s, { rng, pick }, at) {
    const fixers = volunteerNames(s, 'repair');
    for (const it of s.items.filter((i) => i.status === 'repair')) {
      const r = rng();
      const outcome = r < 0.7 ? 'fixed' : r < 0.85 ? 'parts' : 'scrap';
      const minutes = Math.round(benchMinutes(it.categoryId) * (0.5 + rng()));
      s = finishRepair(s, it.id, outcome, { minutes, fixer: fixers.length ? pick(fixers) : 'Repair café volunteer' }, at);
    }
    return attend(s, 'repair', rng);
  },
  swap(s, { rng }, at) {
    for (const x of s.swaps.filter((w) => w.status === 'open')) {
      const ok = [x.offerItemId, x.forItemId].every((id) => ['listed', 'received'].includes(s.items.find((i) => i.id === id).status));
      if (!ok) continue;
      s = rng() < 0.75 ? acceptSwap(s, x.id, at, { by: 'Swap desk' }) : declineSwap(s, x.id);
    }
    for (const it of s.items.filter((i) => i.mode === 'swap' && i.status === 'received')) if (rng() < 0.6) s = makeGive(s, it.id);
    return s;
  },
  draw(s, { rng, pick }, at) {
    // Repaired and newly released items join the stock; some people add them to their wishlists.
    const fresh = s.items.filter((i) => i.status === 'received' && i.mode === 'give' && (i.repair?.outcome === 'fixed' || !s.students.some((st) => st.wishes.includes(i.id))));
    const students = s.students.map((st) => ({ ...st, wishes: [...st.wishes] }));
    for (const it of fresh) if (rng() < 0.6 && students.length) { const st = pick(students); if (!st.wishes.includes(it.id)) st.wishes.push(it.id); }
    s = applyLottery({ ...s, students }, s.season.dates.draw, at);
    const winners = [...new Set(s.lottery.assignments.map((a) => a.studentId))];
    return { ...s, bookings: autoAssign(s.slots, s.bookings, winners).bookings };
  },
  pickup(s, { rng }, at) {
    for (const it of s.items.filter((i) => i.status === 'reserved')) {
      const by = isProtected(it) ? STAFF : '';
      s = rng() < 0.92 ? setStatus(s, it.id, 'claimed', at, { by, pin: DEMO_PIN }) : setStatus(s, it.id, 'received', at, { by }); // no-show: back to stock
    }
    for (const it of s.items.filter((i) => i.status === 'stored')) {
      s = rng() < 0.9 ? setStatus(s, it.id, 'returned', at, { by: STAFF, pin: DEMO_PIN }) : setStatus(s, it.id, 'received', at, { by: STAFF }); // owner gives it to the relay
    }
    return attend(s, 'pickup', rng);
  },
  partners(s, { rng }, at) {
    s = routeLeftovers(s, at).state;
    for (const b of s.batches.filter((x) => x.status === 'open')) s = handOverBatch(s, b.id, s.season.contacts?.[b.partnerId] || 'Partner driver', at, { by: 'Organizer' });
    return attend(s, 'sorting', rng);
  },
  report(s) { return s; },
};

export function seasonStatus(state) {
  const step = state.season?.step ?? null;
  return { active: step !== null, step, done: step !== null && step >= PHASES.length, next: step !== null && step < PHASES.length ? PHASES[step] : null };
}

export function runNextPhase(state) {
  const st = seasonStatus(state);
  if (!st.active) throw new Error('The season runner works on a simulated demo; load one in Organizer');
  if (st.done) throw new Error('Season complete');
  const phase = PHASES[st.step];
  const at = `${state.season.dates[phase.id]}T17:00:00.000Z`;
  let s = RUN[phase.id](state, rngFor(`${state.season.seed}:${phase.id}`), at);
  s = { ...s, season: { ...s.season, step: st.step + 1 } };
  return { ...s, log: stamp(s, `Season: ${phase.title} done`, at) };
}

export function runWholeSeason(state) {
  let s = state;
  while (!seasonStatus(s).done) s = runNextPhase(s);
  return s;
}
