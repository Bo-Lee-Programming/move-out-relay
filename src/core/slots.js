// Pickup time slots with a per-slot capacity, so move-in day is a queue, not a crowd.

function toMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}
function toHHMM(min) {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
}

export function makeSlots({ date, start = '10:00', end = '16:00', minutes = 30, capacity = 6 }) {
  if (minutes <= 0) throw new Error('Slot length must be positive');
  const slots = [];
  for (let t = toMinutes(start); t + minutes <= toMinutes(end); t += minutes) {
    slots.push({ id: `${date}T${toHHMM(t)}`, date, start: toHHMM(t), end: toHHMM(t + minutes), capacity });
  }
  return slots;
}

/** bookings: { [studentId]: slotId } — one booking per student. */
export function slotLoad(slots, bookings) {
  const load = Object.fromEntries(slots.map((s) => [s.id, 0]));
  for (const slotId of Object.values(bookings)) if (slotId in load) load[slotId] += 1;
  return load;
}

export function bookSlot(slots, bookings, studentId, slotId) {
  const slot = slots.find((s) => s.id === slotId);
  if (!slot) throw new Error('No such slot');
  const rest = { ...bookings };
  delete rest[studentId]; // re-booking frees the old slot first
  if (slotLoad(slots, rest)[slotId] >= slot.capacity) throw new Error('Slot is full');
  return { ...rest, [studentId]: slotId };
}

export function cancelSlot(bookings, studentId) {
  const rest = { ...bookings };
  delete rest[studentId];
  return rest;
}

/** Put every student without a booking into the earliest slot that still has room. */
export function autoAssign(slots, bookings, studentIds) {
  let b = { ...bookings };
  const unplaced = [];
  for (const sid of studentIds) {
    if (b[sid]) continue;
    const load = slotLoad(slots, b);
    const slot = slots.find((s) => load[s.id] < s.capacity);
    if (!slot) { unplaced.push(sid); continue; }
    b = { ...b, [sid]: slot.id };
  }
  return { bookings: b, unplaced };
}
