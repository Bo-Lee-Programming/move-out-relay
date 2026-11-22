// Volunteer shifts: sign-up, check-in, and a workload estimate per role so gaps show before the day.
import { benchMinutes } from './repair.js';

export const ROLES = {
  intake: { label: 'Intake & triage', minutesPerItem: 3 },
  sorting: { label: 'Sorting & partner handoff', minutesPerItem: 1 },
  repair: { label: 'Repair bench', minutesPerItem: null }, // per category, see benchMinutes
  pickup: { label: 'Pickup day', minutesPerItem: 2 },
};

const minutesBetween = (a, b) => { const [h1, m1] = a.split(':').map(Number); const [h2, m2] = b.split(':').map(Number); return h2 * 60 + m2 - (h1 * 60 + m1); };
export const shiftHours = (sh) => minutesBetween(sh.start, sh.end) / 60;

export function addVolunteer(state, name) {
  const n = String(name || '').trim();
  if (!n) throw new Error('Name required');
  const found = state.volunteers.find((v) => v.name.toLowerCase() === n.toLowerCase());
  if (found) return { state, id: found.id };
  const id = `V-${String(state.volunteers.length + 1).padStart(3, '0')}`;
  return { state: { ...state, volunteers: [...state.volunteers, { id, name: n }] }, id };
}

export function addShift(state, { date, start, end, role, place = '', need = 2 }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) throw new Error('Pick a date');
  if (!ROLES[role]) throw new Error('Pick a role');
  if (!(minutesBetween(start || '00:00', end || '00:00') > 0)) throw new Error('End must be after start');
  const n = Number(need);
  if (!(n >= 1 && n <= 50)) throw new Error('Need 1–50 volunteers');
  const id = `SH-${String(state.shifts.length + 1).padStart(2, '0')}`;
  return { ...state, shifts: [...state.shifts, { id, date, start, end, role, place: String(place).trim(), need: n }] };
}

export function signUp(state, shiftId, volunteerId) {
  const sh = state.shifts.find((x) => x.id === shiftId);
  if (!sh) throw new Error('No such shift');
  const list = state.signups[shiftId] || [];
  if (list.includes(volunteerId)) return state;
  if (list.length >= sh.need) throw new Error('Shift is full — thank you, try another');
  return { ...state, signups: { ...state.signups, [shiftId]: [...list, volunteerId] } };
}

export function cancelSignUp(state, shiftId, volunteerId) {
  return { ...state, signups: { ...state.signups, [shiftId]: (state.signups[shiftId] || []).filter((v) => v !== volunteerId) }, attended: { ...state.attended, [shiftId]: (state.attended[shiftId] || []).filter((v) => v !== volunteerId) } };
}

export function checkIn(state, shiftId, volunteerId) {
  if (!(state.signups[shiftId] || []).includes(volunteerId)) throw new Error('Sign up for the shift first');
  const list = state.attended[shiftId] || [];
  return list.includes(volunteerId) ? state : { ...state, attended: { ...state.attended, [shiftId]: [...list, volunteerId] } };
}

/** Workload per role from the items themselves, against hours volunteers have signed up for. */
export function staffingPlan(state) {
  const it = state.items;
  const work = {
    intake: it.length * ROLES.intake.minutesPerItem, // every pledged item passes the intake desk once
    sorting: it.filter((i) => ['received', 'reserved', 'partner', 'claimed'].includes(i.status)).length * ROLES.sorting.minutesPerItem,
    repair: it.filter((i) => i.repair).reduce((a, i) => a + (i.repair.minutes ?? benchMinutes(i.categoryId)), 0),
    // Everything that may still be collected by a recipient or its owner.
    pickup: it.filter((i) => ['received', 'reserved', 'claimed', 'stored', 'returned'].includes(i.status)).length * ROLES.pickup.minutesPerItem,
  };
  return Object.keys(ROLES).map((role) => {
    const shifts = state.shifts.filter((s) => s.role === role);
    const staffed = shifts.reduce((a, s) => a + (state.signups[s.id] || []).length * shiftHours(s), 0);
    const planned = shifts.reduce((a, s) => a + s.need * shiftHours(s), 0);
    const needed = work[role] / 60;
    return { role, label: ROLES[role].label, neededHours: Math.round(needed * 10) / 10, staffedHours: Math.round(staffed * 10) / 10, plannedHours: Math.round(planned * 10) / 10, gapHours: Math.round(Math.max(0, needed - staffed) * 10) / 10 };
  });
}

/** Attended hours per volunteer name (feeds points). */
export function hoursByVolunteer(state) {
  const out = {};
  for (const sh of state.shifts) {
    for (const vid of state.attended[sh.id] || []) {
      const v = state.volunteers.find((x) => x.id === vid);
      if (v) out[v.name] = (out[v.name] || 0) + shiftHours(sh);
    }
  }
  return out;
}
