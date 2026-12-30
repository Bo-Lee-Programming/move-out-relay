import { byId, NOT_ACCEPTED } from './data/catalog.js';
import { WARM, WARM_SOURCE_URL, avoidedPerShortTon } from './data/warm.js';
import { CONTEXTS, contextOf } from './data/contexts.js';
import { impactReport, storageUse, projectedStorage, weightRange, categoryModel } from './core/impact.js';
import { bookSlot, cancelSlot, slotLoad, autoAssign } from './core/slots.js';
import {
  emptyState, addItem, setStatus, addWeighing, addStudent, toggleWish, moveWish, applyLottery,
  catalogGroups, CONDITIONS, SCHEMA, sendToPartner, routeLeftovers, addPartner, removePartner,
  proposeSwap, acceptSwap, declineSwap, makeGive, verifyLedger, donorReport, isProtected, handOverBatch,
} from './core/store.js';
import { DEMOS, DEMO_PIN } from './core/demo.js';
import { PHASES, seasonStatus, runNextPhase, runWholeSeason } from './core/season.js';
import { isRepairable, sendToRepair, finishRepair, repairStats, benchMinutes } from './core/repair.js';
import { ZONE_KINDS, zoneUse, addZone, removeZone } from './core/warehouse.js';
import { ROLES, addVolunteer, addShift, signUp, cancelSignUp, checkIn, staffingPlan, shiftHours } from './core/staffing.js';
import { computePoints, groupBoard, RULES } from './core/points.js';
import { suggestPartner, partnerLoad } from './core/partners.js';
import { qrSvg } from './core/qr.js';

const KEY = 'move-out-relay/state';
const HANDLER_KEY = 'move-out-relay/handler';
const VIEWS_KEYS = ['moveout', 'intake', 'repair', 'swaps', 'movein', 'volunteers', 'organizer', 'impact', 'why', 'labels'];

// ---------- state ----------
let state = load();
let ui = { tab: 'organizer', lastCode: null, filter: 'all', student: null, cat: 'all', q: '', me: '', custody: null, handler: readHandler(), vol: '', receipt: null };
applyHash();

// "#i=MR-0042" is what the QR label encodes: a phone camera opens the intake desk on that item.
function applyHash() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (h.startsWith('i=')) { ui.tab = 'intake'; ui.q = h.slice(2).toUpperCase(); ui.filter = 'all'; return true; }
  if (h.startsWith('receipt=')) { ui.tab = 'receipt'; ui.receipt = h.slice(8); return true; }
  if (VIEWS_KEYS.includes(h)) { ui.tab = h; return true; }
  return false;
}

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.schema === SCHEMA) return s;
  } catch { /* fall through */ }
  return DEMOS.dorm();
}
function readHandler() { try { return localStorage.getItem(HANDLER_KEY) || ''; } catch { return ''; } }
function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { toast(`Could not save on this device: ${e.message}`); } }
function commit(fn, okMsg) {
  try {
    state = fn(state);
    save();
    if (okMsg) toast(okMsg);
  } catch (e) {
    toast(e.message);
  }
  render();
}

// ---------- helpers ----------
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n0 = (x) => Math.round(x).toLocaleString('en-US');
const n2 = (x) => (Math.round(x * 100) / 100).toLocaleString('en-US');
const statusTag = (s) => `<span class="status ${s}">${s}</span>`;
const modeTag = (i) => (i.mode === 'swap' ? '<span class="tag swap">swap</span>' : i.mode === 'store' ? `<span class="tag store">store → ${esc(i.returnBy)}</span>` : '') + (i.valuable ? '<span class="tag lock" title="Valuable: PIN at pickup, every handoff recorded">🔒 valuable</span>' : '');
const catName = (id) => byId(id).name;
const studentName = (id) => state.students.find((s) => s.id === id)?.name || id;
const partnerName = (id) => state.partners.find((p) => p.id === id)?.name || id;
const itemById = (id) => state.items.find((i) => i.id === id);
const itemUrl = (code) => `${location.origin}${location.pathname}#i=${code}`;
const qr = (code, px = 3) => qrSvg(itemUrl(code), { px, label: `QR code for ${code}` });
const ctx = () => contextOf(state);
const tabs = () => [
  ['organizer', 'Organizer'],
  ['moveout', 'Pledge'],
  ['intake', 'Intake'],
  ['repair', 'Repair'],
  ['swaps', 'Swaps'],
  ['movein', ctx().tabs.movein],
  ['volunteers', 'Volunteers'],
  ['impact', 'Impact'],
  ['why', 'Why Relay'],
];
const zoneName = (id) => state.zones.find((z) => z.id === id)?.name || '';
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.h);
  toast.h = setTimeout(() => t.classList.remove('show'), 2800);
}
function catOptions(selected = '', groups = ctx().groups) {
  return [...catalogGroups(groups)].map(([g, cs]) => `<optgroup label="${esc(g)}">${cs.map((c) => `<option value="${c.id}" ${c.id === selected ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</optgroup>`).join('');
}
function meter(u, label) {
  const pct = Math.min(100, Math.round(u.pct * 100));
  return `<div class="muted">${label}: <b>${n0(u.usedCuft)}</b> / ${n0(u.capacityCuft)} cu ft (${Number.isFinite(u.pct) ? Math.round(u.pct * 100) : '∞'}%)</div>
    <div class="meter ${u.level}"><span style="width:${pct}%"></span></div>`;
}
const destName = (key) => (key === 'students' ? `${ctx().receivers[0].toUpperCase()}${ctx().receivers.slice(1)} (lottery + pickup)` : key === 'swaps' ? 'Swapped between participants' : partnerName(key));
function whereIs(i) {
  if (i.status === 'claimed') return `claimed by ${esc(studentName(i.reservedFor))}`;
  if (i.status === 'reserved') return `reserved for ${esc(studentName(i.reservedFor))}`;
  if (i.status === 'partner') return `given to ${esc(partnerName(i.partnerId))}${i.awaitingPickup ? ' (waiting for their pickup)' : ''}`;
  if (i.status === 'swapped') return `swapped for ${esc(i.swappedWith)} ${esc(catName(itemById(i.swappedWith).categoryId))}`;
  if (i.status === 'stored') return `stored for you until ${esc(i.returnBy)}`;
  if (i.status === 'returned') return 'returned to you';
  if (i.status === 'received') return `${i.repair?.outcome === 'fixed' ? `repaired by ${esc(i.repair.fixer)}, ` : ''}waiting for a new home${i.zone ? ` (${esc(zoneName(i.zone))})` : ''}`;
  if (i.status === 'repair') return `on the repair bench: ${esc(i.repair?.issue || '')}`;
  if (i.status === 'recycled') return 'could not be fixed; taken apart for materials';
  if (i.status === 'landfill') return 'could not be reused';
  return 'pledged, not dropped off yet';
}

// ---------- views ----------
function viewMoveout() {
  const c = ctx();
  const mine = state.items.slice(-6).reverse();
  const last = ui.lastCode && itemById(ui.lastCode);
  const rep = donorReport(state, ui.me);
  return `
  <div class="grid2">
    <section class="card accent">
      <h2>Pledge something before your ${esc(c.event)}</h2>
      <p class="muted">${esc(c.blurb)} Pick what to do with it, get a code, tape the code on the item at the drop point.</p>
      <form id="pledge">
        <fieldset class="modes" aria-label="What should happen to it">
          <label><input type="radio" name="mode" value="give" checked> <b>Give</b><span>to whoever needs it</span></label>
          <label><input type="radio" name="mode" value="swap"> <b>Swap</b><span>for something you need</span></label>
          <label><input type="radio" name="mode" value="store"> <b>Store</b><span>keep it for me until…</span></label>
        </fieldset>
        <label for="cat">Category</label>
        <select id="cat" name="categoryId" required>${catOptions()}</select>
        <p class="muted" id="catHint"></p>
        <div class="row">
          <div><label for="cond">Condition</label><select id="cond" name="condition">${CONDITIONS.map((x) => `<option ${x === 'good' ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
          <div><label for="drop">Drop point</label><select id="drop" name="dropPoint">${c.drops.map((d) => `<option>${esc(d)}</option>`).join('')}</select></div>
        </div>
        <div class="only-swap"><label for="wants">I'd swap it for</label><input id="wants" name="wants" maxlength="80" placeholder="e.g. the same thing one size up"></div>
        <div class="only-store"><label for="ret">I'll collect it by</label><input id="ret" name="returnBy" type="date"></div>
        <label class="check"><input type="checkbox" name="valuable" id="valuable"> Valuable (laptop, bike, instrument…): PIN at pickup and every handoff recorded</label>
        <label for="donor">Your name or room <span class="only-protect">(required)</span></label>
        <input id="donor" name="donor" maxlength="60" placeholder="e.g. N-214" value="${esc(ui.me)}">
        <div class="only-protect"><label for="pin">4-digit PIN (you'll need it to collect; never stored in clear)</label><input id="pin" name="pin" inputmode="numeric" pattern="\\d{4}" maxlength="4" autocomplete="off"></div>
        <label for="photo">Photo (optional, stays on this device)</label>
        <input id="photo" name="photo" type="file" accept="image/*" capture="environment">
        <div class="actions"><button class="btn" type="submit">Get my item code</button></div>
      </form>
      <details class="muted"><summary>Not accepted, for safety</summary><ul>${NOT_ACCEPTED.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>
    </section>
    <section class="card">
      ${last ? `<h2>Your code</h2><div class="bigcode">${esc(last.id)}</div>
        <p>${esc(catName(last.categoryId))} · ${esc(last.condition)} · ${esc(last.dropPoint)} ${modeTag(last)}</p>
        <div class="qrbox">${qr(last.id, 4)}<p class="muted">Tape the code (or this QR) to the item. Volunteers scan it with any phone camera to open it at the intake desk.</p></div>
        <p class="muted">Estimated weight ${byId(last.categoryId).lbsLow}–${byId(last.categoryId).lbsHigh} lb.</p><hr>` : ''}
      <h3>Where did my things go?</h3>
      <div class="row"><div><input id="me" placeholder="Your name or room, e.g. Room N-101" value="${esc(ui.me)}" aria-label="Your name or room"></div><div style="flex:0"><button class="btn ghost" data-act="me">Look up</button></div></div>
      ${rep ? (rep.items.length ? `<div class="notice ${rep.reusedCount ? 'ok' : ''}">${rep.reusedCount ? `${rep.reusedCount} of your things found a new home · <b>${n0(rep.lbs.low)}–${n0(rep.lbs.high)} lb</b> kept out of the landfill. Thank you!` : 'None of your things has been handed on yet. This page updates as they move.'}${rep.items.some((i) => i.mode === 'store') ? ' Items you stored are kept for you, not counted here.' : ''}</div>
        <table><tbody>${rep.items.map((i) => `<tr><td class="code">${esc(i.id)}</td><td>${esc(catName(i.categoryId))} ${modeTag(i)}<br><span class="muted">${whereIs(i)}</span></td><td>${statusTag(i.status)}</td></tr>`).join('')}</tbody></table>`
        : `<p class="muted">Nothing pledged under "${esc(rep.name)}" on this device.</p>`) : ''}
      ${rep ? honorsFor(rep.name) : ''}
      <h3 style="margin-top:1rem">Latest pledges</h3>
      <table><tbody>${mine.map((i) => `<tr><td>${i.photo ? `<img class="thumb" src="${i.photo}" alt="">` : ''}</td><td><span class="code">${esc(i.id)}</span> ${modeTag(i)}<br><span class="muted">${esc(catName(i.categoryId))}</span></td><td>${statusTag(i.status)}</td></tr>`).join('')}</tbody></table>
    </section>
  </div>`;
}

function honorsFor(name) {
  const me = computePoints(state).find((p) => p.name.toLowerCase() === String(name).toLowerCase());
  if (!me) return '';
  return `<p><b>${me.points} points</b> ${me.badges.map((b) => `<span class="badge">${esc(b)}</span>`).join(' ')}</p><p class="muted">Points are thanks, not currency: they never change anyone's place in the lottery.</p>`;
}

function partnerButton(i) {
  const p = suggestPartner(state.partners, i, state.items);
  return p
    ? `<button class="btn small ghost" data-act="partner" data-id="${i.id}" data-pid="${p.id}" title="First partner in the rulebook that accepts this item">To ${esc(p.name)}</button>`
    : '<span class="muted" title="No partner accepts this category/condition or all are full">no partner takes this</span>';
}

function custodyTable(itemId) {
  const rows = state.ledger.filter((e) => e.itemId === itemId);
  return `<div class="custody"><b>Custody record for ${esc(itemId)}</b>
    <table><tbody>${rows.map((e) => `<tr><td class="muted">#${e.seq} ${esc(e.at.slice(0, 16).replace('T', ' '))}</td><td>${esc(e.from || '—')} → <b>${esc(e.to)}</b></td><td>${esc(e.by)}</td><td class="muted hash" title="${e.hash}">${e.hash.slice(0, 10)}…</td></tr>`).join('')}</tbody></table></div>`;
}

function actionsFor(i) {
  const a = [];
  const btn = (act, label, cls = 'small', extra = '') => `<button class="btn ${cls}" data-act="${act}" data-id="${i.id}" ${extra}>${label}</button>`;
  if (i.status === 'listed' && i.mode === 'store') a.push(btn('status', 'Store', 'small', 'data-to="stored"'));
  else if (i.status === 'listed') a.push(btn('status', 'Receive', 'small', 'data-to="received"'));
  if (i.status === 'stored') {
    a.push(btn('status', 'Return to owner', 'small', 'data-to="returned"'));
    a.push(btn('status', 'Owner gives it away', 'small ghost', 'data-to="received"'));
  }
  if (!['landfill', 'returned'].includes(i.status)) a.push(btn('weigh', 'Weigh', 'small ghost'));
  if (i.status === 'received') a.push(partnerButton(i));
  if (i.status === 'reserved') a.push(btn('status', 'Picked up', 'small', 'data-to="claimed"'));
  if (['listed', 'received'].includes(i.status) && i.mode !== 'store' && isRepairable(i.categoryId)) a.push(btn('torepair', 'To repair', 'small ghost'));
  if (['listed', 'received'].includes(i.status) && !i.valuable && i.mode !== 'store') a.push(btn('status', 'Unusable', 'small danger', 'data-to="landfill"'));
  if (isProtected(i)) a.push(btn('custody', ui.custody === i.id ? 'Hide record' : 'Custody record', 'small ghost'));
  return a.join('');
}

function viewIntake() {
  const q = ui.q.trim().toUpperCase();
  const rows = state.items.filter((i) => (ui.filter === 'all' || i.status === ui.filter) && (!q || i.id.includes(q) || catName(i.categoryId).toUpperCase().includes(q)));
  const weighed = new Map(state.weighings.map((w) => [w.itemId, w.lbs]));
  const counts = state.items.reduce((m, i) => ((m[i.status] = (m[i.status] || 0) + 1), m), {});
  return `
  <section class="card accent">
    <h2>Intake desk <span class="diff">works offline</span></h2>
    <p class="muted">Basements and loading docks often have no signal: everything saves to this device first. Spot-weigh a few items per category to turn table ranges into measured data.
    🔒 items (valuables and things stored for their owner) record your name at every handoff and need the owner's PIN to leave.</p>
    <div class="row">
      <div><label for="handler">Your name (recorded on protected handoffs)</label><input id="handler" value="${esc(ui.handler)}" placeholder="e.g. Volunteer Kim" maxlength="40"></div>
      <div><label for="q">Find by code or category</label><input id="q" value="${esc(ui.q)}" placeholder="MR-0042"></div>
      <div><label for="flt">Status</label><select id="flt">${['all', 'listed', 'received', 'repair', 'stored', 'reserved', 'claimed', 'swapped', 'partner', 'returned', 'recycled', 'landfill'].map((s) => `<option value="${s}" ${s === ui.filter ? 'selected' : ''}>${s}${s === 'all' ? '' : ` (${counts[s] || 0})`}</option>`).join('')}</select></div>
    </div>
  </section>
  <section class="card scroll">
    <table>
      <thead><tr><th>Code</th><th>Item</th><th>Status</th><th class="num">Scale (lb)</th><th>Actions</th></tr></thead>
      <tbody>${rows.slice(0, 120).map((i) => `
        <tr>
          <td class="code">${esc(i.id)}${i.photo ? `<br><img class="thumb" src="${esc(i.photo)}" alt="">` : ''}</td>
          <td>${esc(catName(i.categoryId))} ${modeTag(i)}<br><span class="muted">${esc(i.condition)} · ${esc(i.dropPoint)}${i.donor && isProtected(i) ? ` · owner ${esc(i.donor)}` : ''}${['claimed', 'reserved', 'partner', 'swapped'].includes(i.status) ? ` · ${whereIs(i)}` : ''}</span></td>
          <td>${statusTag(i.status)}</td>
          <td class="num">${weighed.has(i.id) ? n2(weighed.get(i.id)) : '—'}</td>
          <td><div class="actions" style="margin:0">${actionsFor(i)}</div></td>
        </tr>${ui.custody === i.id ? `<tr><td colspan="5">${custodyTable(i.id)}</td></tr>` : ''}`).join('')}</tbody>
    </table>
    ${rows.length > 120 ? `<p class="muted">Showing 120 of ${rows.length}. Narrow the search.</p>` : ''}
    ${!rows.length && q ? `<p class="muted">No item matches ${esc(q)} on this device. If the label came from another device, import its JSON export (Organizer → Data).</p>` : ''}
  </section>`;
}

function viewSwaps() {
  const open = state.items.filter((i) => i.mode === 'swap' && ['listed', 'received'].includes(i.status));
  const me = ui.me.trim().toLowerCase();
  const myItems = me ? state.items.filter((i) => i.donor.toLowerCase() === me && ['listed', 'received'].includes(i.status) && i.mode !== 'store') : [];
  const myIds = new Set(myItems.map((i) => i.id));
  const offersToMe = state.swaps.filter((x) => x.status === 'open' && myIds.has(x.forItemId));
  const done = state.swaps.filter((x) => x.status === 'accepted');
  return `
  <section class="card accent">
    <h2>Swap board <span class="diff">give one, get one</span></h2>
    <p class="muted">Some people would rather trade than give away. Offer one of your own pledged items for something listed here; when the owner accepts, both items are handed over and both count as reused.
    ${done.length} swaps done so far · ${open.length} items open for swaps.</p>
    <div class="row"><div><label for="me2">I am</label><input id="me2" value="${esc(ui.me)}" placeholder="Your name or room (as on your pledges)"></div><div style="flex:0"><button class="btn ghost" data-act="me2">Use</button></div></div>
    ${me && !myItems.length ? '<p class="muted">You have no available pledged items under that name yet. Pledge one on the Pledge tab, then offer it here.</p>' : ''}
  </section>
  ${offersToMe.length ? `<section class="card accent"><h3>Offers for your items (${offersToMe.length})</h3>
    <table><tbody>${offersToMe.map((x) => { const o = itemById(x.offerItemId); const w = itemById(x.forItemId); return `<tr><td><b>${esc(o.id)} ${esc(catName(o.categoryId))}</b> (${esc(o.condition)}) from ${esc(o.donor || 'someone')}<br><span class="muted">for your ${esc(w.id)} ${esc(catName(w.categoryId))}</span></td>
      <td><button class="btn small" data-act="accept" data-id="${x.id}">Accept</button> <button class="btn small danger" data-act="decline" data-id="${x.id}">Decline</button></td></tr>`; }).join('')}</tbody></table></section>` : ''}
  <section class="card scroll">
    <h3>Open for swaps</h3>
    <table><tbody>${open.slice(0, 80).map((i) => `<tr>
      <td>${i.photo ? `<img class="thumb" src="${i.photo}" alt="">` : ''}</td>
      <td><span class="code">${esc(i.id)}</span> ${esc(catName(i.categoryId))} ${modeTag(i)}<br><span class="muted">${esc(i.condition)} · wants: ${esc(i.wants || 'anything')} · ${esc(i.donor || '')}</span></td>
      <td>${myIds.has(i.id) ? `<button class="btn small ghost" data-act="togive" data-id="${i.id}" title="Nobody matched? Give it away instead">Switch to give</button>`
        : myItems.length ? `<select data-offer-for="${i.id}" aria-label="Offer one of my items">${myItems.filter((m) => m.id !== i.id).map((m) => `<option value="${m.id}">${esc(m.id)} ${esc(catName(m.categoryId))}</option>`).join('')}</select> <button class="btn small" data-act="offer" data-id="${i.id}">Offer</button>` : ''}</td></tr>`).join('')}</tbody></table>
  </section>
  ${done.length ? `<section class="card"><h3>Recent swaps</h3><table><tbody>${done.slice(-8).reverse().map((x) => { const a = itemById(x.offerItemId); const b = itemById(x.forItemId); return `<tr><td>${esc(a.id)} ${esc(catName(a.categoryId))}</td><td>⇄</td><td>${esc(b.id)} ${esc(catName(b.categoryId))}</td></tr>`; }).join('')}</tbody></table></section>` : ''}`;
}

function viewMovein() {
  const c = ctx();
  const st = state.students.find((s) => s.id === ui.student) || state.students[0];
  if (st) ui.student = st.id;
  const pool = state.items.filter((i) => i.status === 'received' && i.mode === 'give');
  const stock = pool.filter((i) => ui.cat === 'all' || i.categoryId === ui.cat);
  const mine = st ? state.items.filter((i) => i.reservedFor === st.id) : [];
  const load = slotLoad(state.slots, state.bookings);
  const usedCats = [...new Set(pool.map((i) => i.categoryId))];
  return `
  <section class="card accent">
    <h2>For ${esc(c.receivers)}: wish, don't race <span class="diff">fair lottery</span></h2>
    <p class="muted">No first-come-first-served. Star what you'd like in order of preference before the draw; the organizer runs a lottery with a public seed and everyone gets a first pick before anyone gets a second.</p>
    <div class="row">
      <div><label for="who">I am</label><select id="who">${state.students.map((s) => `<option value="${s.id}" ${st && s.id === st.id ? 'selected' : ''}>${esc(s.name)} (${s.id})</option>`).join('')}</select></div>
      <div><label for="newname">New here?</label><input id="newname" placeholder="First name" maxlength="40"></div>
      <div style="flex:0"><button class="btn ghost" data-act="addstudent">Join</button></div>
    </div>
  </section>
  ${st ? `
  <div class="grid2">
    <section class="card">
      <h3>My wishlist (${st.wishes.length}) — ranked</h3>
      ${st.wishes.length ? `<table><tbody>${st.wishes.map((w, k) => {
        const it = itemById(w);
        return `<tr><td>${k + 1}.</td><td><span class="code">${esc(w)}</span> ${esc(catName(it.categoryId))}<br>${statusTag(it.status)}${it.reservedFor === st.id ? ' <b>yours</b>' : ''}</td>
          <td><button class="btn small ghost" data-act="up" data-id="${w}" aria-label="Move up">↑</button> <button class="btn small ghost" data-act="down" data-id="${w}" aria-label="Move down">↓</button> <button class="btn small danger" data-act="wish" data-id="${w}">✕</button></td></tr>`;
      }).join('')}</tbody></table>` : '<p class="muted">Nothing starred yet.</p>'}
      ${mine.length ? `<div class="notice ok">Reserved for you: ${mine.map((i) => `${esc(i.id)} ${esc(catName(i.categoryId))}${i.valuable ? ' (bring the code; owner PIN is entered at the desk)' : ''}`).join(', ')}</div>` : ''}
      <h3 style="margin-top:1rem">Pickup slot</h3>
      <p class="muted">Each slot has a cap so pickup day is a queue, not a crowd.</p>
      <div class="slots">${state.slots.map((s) => {
        const mineSlot = state.bookings[st.id] === s.id;
        const full = load[s.id] >= s.capacity && !mineSlot;
        return `<button class="slot" data-act="slot" data-id="${s.id}" aria-pressed="${mineSlot}" ${full ? 'disabled' : ''}>${s.date.slice(5)} ${s.start}–${s.end}<br><span class="muted">${load[s.id]}/${s.capacity}</span></button>`;
      }).join('')}</div>
      ${state.bookings[st.id] ? `<div class="actions"><button class="btn small danger" data-act="unslot">Cancel my slot</button></div>` : ''}
    </section>
    <section class="card scroll">
      <div class="row"><div><h3>Available now (${stock.length})</h3></div>
        <div><select id="catf" aria-label="Filter category"><option value="all">All categories</option>${usedCats.map((x) => `<option value="${x}" ${x === ui.cat ? 'selected' : ''}>${esc(catName(x))}</option>`).join('')}</select></div></div>
      <table><tbody>${stock.slice(0, 80).map((i) => {
        const on = st.wishes.includes(i.id);
        return `<tr><td>${i.photo ? `<img class="thumb" src="${i.photo}" alt="">` : ''}</td><td><span class="code">${esc(i.id)}</span> ${esc(catName(i.categoryId))} ${modeTag(i)}<br><span class="muted">${esc(i.condition)}</span></td>
          <td><button class="btn small ${on ? '' : 'ghost'}" data-act="wish" data-id="${i.id}" aria-pressed="${on}">${on ? '★ Wished' : '☆ Wish'}</button></td></tr>`;
      }).join('')}</tbody></table>
    </section>
  </div>` : ''}`;
}

function viewOrganizer() {
  const c = ctx();
  const now = storageUse(state.items, state.settings.capacityCuft);
  const proj = projectedStorage(state.items, state.settings.capacityCuft);
  const stored = state.items.filter((i) => i.status === 'stored');
  const overdue = stored.filter((i) => i.returnBy < new Date().toISOString().slice(0, 10)).length;
  const L = state.lottery;
  const winners = L ? [...new Set(L.assignments.map((a) => a.studentId))] : [];
  const load = partnerLoad(state.items);
  const noPartner = state.items.filter((i) => i.status === 'received' && !suggestPartner(state.partners, i, state.items)).length;
  const v = verifyLedger(state.ledger);
  const season = seasonStatus(state);
  const zu = zoneUse(state);
  const openB = state.batches.filter((b) => b.status === 'open');
  const doneB = state.batches.filter((b) => b.status === 'handed');
  return `
  ${season.active ? `<section class="card accent">
    <h2>Season timeline <span class="diff">simulated</span></h2>
    <ol class="timeline">${PHASES.map((ph, k) => `<li class="${k < season.step ? 'done' : k === season.step ? 'next' : ''}"><b>${esc(ph.title)}</b> <span class="muted">${esc(state.season.dates[ph.id] || '')}</span><br><span class="muted">${esc(ph.blurb)}</span></li>`).join('')}</ol>
    <div class="actions">${season.done ? '<span class="yes">Season complete — see Impact for the report and honors.</span>' : `<button class="btn" data-act="phase">Run next phase: ${esc(season.next.title)}</button><button class="btn ghost" data-act="allphases">Run the rest of the season</button>`}</div>
  </section>` : ''}
  <section class="card accent">
    <h2>Program <span class="diff">${esc(c.label)}</span></h2>
    <p class="muted">Same flow everywhere: people pledge, volunteers receive, ${esc(c.receivers)} claim, the organizer reports. The setting changes wording, categories and drop points.</p>
    <div class="actions">${Object.entries(CONTEXTS).map(([k, x]) => `<button class="btn ${k === state.settings.context ? '' : 'ghost'}" data-act="demo" data-id="${k}">Load simulated ${esc(x.label.toLowerCase())}</button>`).join('')}
      <button class="btn danger" data-act="reset">Start an empty ${esc(c.label.toLowerCase())} program</button></div>
    <p class="muted">Demo data is simulated. A demo starts after pledging and intake; play the rest of the season with the timeline above. Every protected item in the demos uses PIN ${DEMO_PIN}.</p>
  </section>
  <div class="grid2">
    <section class="card accent">
      <h2>Storage capacity <span class="diff">overflow warning</span></h2>
      <p class="muted">Every category carries a standard volume, so you see overflow while items are still only pledged. Includes ${stored.length} item(s) stored for their owners${overdue ? `, <b>${overdue} past their collection date</b>` : ''}.</p>
      ${meter(now, 'In storage now')}
      ${meter(proj, 'Projected (incl. pledged)')}
      ${proj.level !== 'ok' ? `<div class="notice ${proj.level === 'over' ? 'bad' : ''}">${proj.level === 'over' ? 'Projected volume exceeds capacity. Book more space or route bulky items to partners now.' : 'Projected volume above 85% of capacity.'}</div>` : ''}
      <label for="cap">Storage capacity (cu ft)</label>
      <div class="row"><input id="cap" type="number" min="1" value="${state.settings.capacityCuft}"><button class="btn ghost" data-act="setcap" style="flex:0">Save</button></div>
      <p class="muted">A 16-ft portable storage container is roughly 800 cu ft; check your vendor.</p>
    </section>
    <section class="card accent">
      <h2>Publish the draw <span class="diff">reproducible</span></h2>
      <p class="muted">Announce a seed in advance (for example the date of the draw). Anyone can re-run the same seed and get the same result. Swap and storage items are not in the draw.</p>
      <div class="row">
        <div><label for="seed">Public seed</label><input id="seed" value="${esc(state.settings.seed || '2027-08-01')}"></div>
        <div><label for="capn">Max items per person</label><input id="capn" type="number" min="1" max="10" value="${state.settings.cap}"></div>
      </div>
      <div class="actions"><button class="btn" data-act="lottery">Run lottery on available items</button>
      ${L ? `<button class="btn ghost" data-act="autoslot">Give winners without a slot the earliest open slot</button>` : ''}</div>
      ${L ? `<p class="muted" style="margin-top:.6rem">Seed "${esc(L.seed)}" · cap ${L.cap} · ${L.assignments.length} items → ${winners.length} people · unmet: ${L.unmet.length}</p>
        <p class="muted">Draw order: ${L.order.slice(0, 12).map((id) => esc(studentName(id))).join(' → ')}${L.order.length > 12 ? ` → … (${L.order.length} total)` : ''}</p>` : ''}
    </section>
  </div>
  <section class="card accent scroll">
    <h2>Warehouse zones <span class="diff">${state.zones.length} zones</span></h2>
    <p class="muted">Arriving items are placed first-fit by volume: relay stock, things stored for owners, and the repair bench each have their own space.${zu.unplacedCuft ? ` <b class="gap">${n0(zu.unplacedCuft)} cu ft did not fit any zone.</b>` : ''}</p>
    ${state.zones.length ? `<table><thead><tr><th>Zone</th><th>Use</th><th class="num">Used / size (cu ft)</th><th></th></tr></thead><tbody>${zu.zones.map((z) => `<tr><td><b>${esc(z.name)}</b></td><td class="muted">${esc(ZONE_KINDS[z.kind])}</td>
      <td class="num">${n0(z.usedCuft)} / ${n0(z.cuft)}<div class="meter ${z.pct >= 1 ? 'over' : z.pct >= 0.85 ? 'warn' : 'ok'}"><span style="width:${Math.min(100, Math.round(z.pct * 100))}%"></span></div></td>
      <td>${z.usedCuft ? '' : `<button class="btn small danger" data-act="rmzone" data-id="${z.id}">Remove</button>`}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">No zones yet: storage is tracked as one total.</p>'}
    <form id="addzone" class="row" style="margin-top:.6rem">
      <div><label for="zn">New zone</label><input id="zn" name="name" maxlength="40" placeholder="e.g. Container C"></div>
      <div><label for="zk">Use</label><select id="zk" name="kind">${Object.entries(ZONE_KINDS).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></div>
      <div><label for="zc">Size (cu ft)</label><input id="zc" name="cuft" type="number" min="1" value="200"></div>
      <div style="flex:0"><button class="btn ghost" type="submit">Add</button></div>
    </form>
  </section>
  <section class="card accent scroll">
    <h2>Charity handoffs <span class="diff">signed receipts</span></h2>
    <p class="muted">Items routed to a partner wait in a batch, still taking up space, until someone from the partner collects them and signs. Each batch has a printable receipt.</p>
    ${openB.length ? `<table><tbody>${openB.map((b) => `<tr><td><b>${esc(b.id)}</b> ${esc(partnerName(b.partnerId))}</td><td class="num">${state.items.filter((i) => i.batchId === b.id).length} items</td><td><button class="btn small" data-act="handover" data-id="${b.id}">Partner collected</button> <a class="btn small ghost" href="#receipt=${b.id}">Receipt</a></td></tr>`).join('')}</tbody></table>` : '<p class="muted">No batches waiting for pickup.</p>'}
    ${doneB.length ? `<h3>Collected</h3><table><tbody>${doneB.map((b) => `<tr><td><b>${esc(b.id)}</b> ${esc(partnerName(b.partnerId))}</td><td class="muted">${esc(b.handedAt.slice(0, 10))} · signed by ${esc(b.signedBy)}</td><td><a class="btn small ghost" href="#receipt=${b.id}">Receipt</a></td></tr>`).join('')}</tbody></table>` : ''}
  </section>
  <section class="card accent">
    <h2>Custody records <span class="diff">tamper-evident</span></h2>
    <p class="muted">Every handoff of a protected item is chained to the one before it with SHA-256. Editing, deleting or reordering any record after the fact breaks the chain from that point on.</p>
    <div class="notice ${v.ok ? 'ok' : 'bad'}">${v.ok ? `✓ ${v.count} records, chain intact` : `✗ Chain broken at record #${v.brokenAt} of ${v.count}`}</div>
    <table><tbody>${state.ledger.slice(-6).reverse().map((e) => `<tr><td class="muted">#${e.seq}</td><td class="code">${esc(e.itemId)}</td><td>${esc(e.from || '—')} → <b>${esc(e.to)}</b></td><td>${esc(e.by)}</td><td class="muted hash">${e.hash.slice(0, 10)}…</td></tr>`).join('')}</tbody></table>
  </section>
  <section class="card accent scroll">
    <h2>Partner rulebook <span class="diff">routing</span></h2>
    <p class="muted">What can be diverted depends on what partners accept, in what condition, and how much they can take. The intake desk suggests the first partner here that accepts an item and still has room.</p>
    <table>
      <thead><tr><th>Partner</th><th>Accepts</th><th>Min. condition</th><th class="num">Taken / capacity</th><th></th></tr></thead>
      <tbody>${state.partners.map((p) => `<tr><td><b>${esc(p.name)}</b></td><td class="muted">${p.accepts.map((x) => esc(catName(x))).join(', ')}</td><td>${esc(p.minCondition)}</td>
        <td class="num">${load[p.id] || 0} / ${p.capacity}</td><td>${load[p.id] ? '' : `<button class="btn small danger" data-act="rmpartner" data-id="${p.id}">Remove</button>`}</td></tr>`).join('')}</tbody>
    </table>
    ${noPartner ? `<p class="muted">${noPartner} available item(s) have no partner that accepts them: plan an end market or they will be landfilled.</p>` : ''}
    <form id="addpartner" class="row" style="margin-top:.6rem">
      <div><label for="pname">New partner</label><input id="pname" name="name" maxlength="60" placeholder="e.g. Bike co-op"></div>
      <div><label for="pacc">Accepts (Ctrl/Cmd-click for several)</label><select id="pacc" name="accepts" multiple size="3">${catOptions('', null)}</select></div>
      <div><label for="pmin">Min. condition</label><select id="pmin" name="minCondition">${CONDITIONS.map((x) => `<option ${x === 'worn' ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      <div><label for="pcap">Capacity</label><input id="pcap" name="capacity" type="number" min="1" value="50"></div>
      <div style="flex:0"><button class="btn ghost" type="submit">Add</button></div>
    </form>
    <div class="actions">
      <button class="btn" data-act="route">After pickup day: send leftover stock to partners</button>
      <button class="btn ghost" data-act="labels">Print QR labels</button>
    </div>
  </section>
  <section class="card">
    <h2>Data</h2>
    <p class="muted">No server needed. Export a JSON snapshot as a backup or to move to another device (import replaces, it does not merge), or a CSV of items for your report.</p>
    <div class="actions">
      <button class="btn ghost" data-act="export">Export JSON</button>
      <button class="btn ghost" data-act="csv">Export items CSV</button>
      <label class="btn ghost" style="margin:0">Import JSON<input id="imp" type="file" accept="application/json" hidden></label>
    </div>
    <h3 style="margin-top:1rem">Activity</h3>
    <table><tbody>${state.log.slice(-10).reverse().map((l) => `<tr><td class="muted">${esc(l.at.slice(0, 16).replace('T', ' '))}</td><td>${esc(l.msg)}</td></tr>`).join('')}</tbody></table>
  </section>`;
}

function viewImpact() {
  const r = impactReport(state.items, state.weighings);
  const pledged = weightRange(state.items.filter((i) => ['listed', 'received', 'reserved'].includes(i.status)), state.weighings);
  return `
  <section class="card accent">
    <h2>Impact report · ${esc(ctx().label)} <span class="diff">auditable</span></h2>
    <p class="muted">Reused = claimed, swapped, or handed to a partner. Pounds are an <b>interval</b>, never a single guess: table ranges per item, narrowed by intake scale readings.
    CO₂e uses EPA WARM v16 factors, only for categories WARM actually models. Items stored for their owners are reported separately and get no CO₂e claim.</p>
  </section>
  <div class="kpis">
    <div class="kpi"><div class="r">Kept out of the landfill</div><div class="v">${n0(r.lbs.low)}–${n0(r.lbs.high)} lb</div><div class="r">best estimate ${n0(r.lbs.mid)} lb · ${r.divertedCount} items reused</div></div>
    <div class="kpi"><div class="r">GHG avoided (WARM v16)</div><div class="v">${n2(r.co2e.low)}–${n2(r.co2e.high)} t</div><div class="r">MTCO₂e · best ${n2(r.co2e.mid)} t</div></div>
    <div class="kpi"><div class="r">Reuse rate of resolved items</div><div class="v">${Math.round(r.reuseRate * 100)}%</div><div class="r">${r.divertedCount} reused · ${r.landfilledCount} unusable (~${n0(r.landfilledLbs)} lb)</div></div>
    <div class="kpi"><div class="r">Kept in use via storage</div><div class="v">${r.keptInUse.count ? `${n0(r.keptInUse.low)}–${n0(r.keptInUse.high)} lb` : `${r.storedNow} stored`}</div><div class="r">${r.keptInUse.count} returned to owners · ${r.storedNow} still stored</div></div>
    <div class="kpi"><div class="r">Still in the pipeline</div><div class="v">~${n0(pledged.mid)} lb</div><div class="r">pledged, available or reserved</div></div>
  </div>
  <div class="kpis">
    <div class="kpi"><div class="r">Rescued by repair</div><div class="v">${r.rescuedByRepair.count} items</div><div class="r">${n0(r.rescuedByRepair.low)}–${n0(r.rescuedByRepair.high)} lb, included above · ${r.inRepair} still on the bench</div></div>
    <div class="kpi"><div class="r">Taken apart for materials</div><div class="v">${r.recycled.count} items</div><div class="r">${n0(r.recycled.low)}–${n0(r.recycled.high)} lb, not counted as reuse</div></div>
    <div class="kpi"><div class="r">Waiting for partner pickup</div><div class="v">${r.awaitingPartnerPickup}</div><div class="r">counted as reused, still in storage</div></div>
  </div>
  ${r.divertedCount === 0 ? '<div class="notice">Nothing reused yet. Accept swaps, run the lottery (Organizer) and mark pickups (Intake), or hand items to partners.</div>' : ''}
  ${r.byDestination.length ? `<section class="card scroll">
    <h3>Where it went</h3>
    <table><thead><tr><th>Destination</th><th class="num">Items</th><th class="num">lb (low–high)</th></tr></thead>
    <tbody>${r.byDestination.map((d) => `<tr><td>${esc(destName(d.key))}</td><td class="num">${d.count}</td><td class="num">${n0(d.low)}–${n0(d.high)}</td></tr>`).join('')}</tbody></table>
  </section>` : ''}
  <section class="card scroll">
    <h3>Line by line</h3>
    <table>
      <thead><tr><th>Category</th><th class="num">Items</th><th>Weight basis</th><th class="num">lb (low–high)</th><th class="num">t CO₂e/short ton</th><th class="num">t CO₂e (low–high)</th></tr></thead>
      <tbody>${r.rows.map((x) => `<tr>
        <td>${esc(x.name)}</td><td class="num">${x.count}</td>
        <td>${x.method === 'calibrated' ? `<span class="yes">measured</span> (${x.samples} scale readings)` : `table range${x.samples ? ` (${x.samples} reading, need 2)` : ''}`}</td>
        <td class="num">${n0(x.low)}–${n0(x.high)}</td>
        <td class="num">${x.co2 ? n2(x.co2.factor) : '<span class="no">not modeled</span>'}</td>
        <td class="num">${x.co2 ? `${n2(x.co2.low)}–${n2(x.co2.high)}` : '—'}</td></tr>`).join('')}</tbody>
    </table>
    <p class="muted">${n0(r.noFactorLbs)} lb (best estimate) are reused items with no WARM v16 material (textiles, small appliances, bikes, mixed-material furniture). They count toward pounds but get no CO₂e claim.</p>
  </section>
  ${honorsBoard()}
  <section class="card">
    <h3>Method & sources</h3>
    <ul class="muted">
      <li>Avoided CO₂e per short ton = WARM landfilling factor − WARM source-reduction factor (reuse replaces buying new; baseline is the bin). Source reduction assumes one-for-one displacement of a new purchase, so treat CO₂e as an upper bound.</li>
      <li>A swap counts both items as reused. A stored item handed back to its owner is "kept in use", not reused, and is not added to the pounds or CO₂e above.</li>
      <li>Calibrated categories (2+ intake scale readings): k × mean ± 2 × sd × √k, clamped to k × the per-item bounds. Uncalibrated: k × table low … k × table high.</li>
      <li>Factors: ${Object.entries(WARM).map(([k, f]) => `${esc(f.label)} ${n2(avoidedPerShortTon(k))}`).join(' · ')} (t CO₂e per short ton). <a href="${WARM_SOURCE_URL}" target="_blank" rel="noopener">EPA WARM v16 documentation</a>.</li>
      <li>Demo data is simulated, including scale readings.</li>
    </ul>
    <div class="actions"><button class="btn ghost" data-act="reportcsv">Download report CSV</button></div>
  </section>`;
}

function honorsBoard() {
  const people = computePoints(state);
  const groups = groupBoard(state, ctx().groupOf);
  if (!people.length) return '';
  return `<section class="card scroll">
    <h3>Honors <span class="diff">thanks, not currency</span></h3>
    <p class="muted">Points come straight from the record: +${RULES.reused.pts} per item you gave that was reused, +${RULES.fixed.pts} per repair, +${RULES.hour.pts} per volunteer hour, +${RULES.onTime.pts} for collecting stored things on time. They never change the lottery.</p>
    <div class="grid2">
      <table><thead><tr><th>Person</th><th class="num">Points</th><th>Badges</th></tr></thead><tbody>${people.slice(0, 10).map((p) => `<tr><td>${esc(p.name)}</td><td class="num">${p.points}</td><td>${p.badges.map((b) => `<span class="badge">${esc(b)}</span>`).join(' ')}</td></tr>`).join('')}</tbody></table>
      <table><thead><tr><th>Group</th><th class="num">Givers</th><th class="num">Reused lb</th></tr></thead><tbody>${groups.slice(0, 10).map((g) => `<tr><td>${esc(g.group)}</td><td class="num">${g.givers}</td><td class="num">${n0(g.lbs)}</td></tr>`).join('')}</tbody></table>
    </div>
  </section>`;
}

function viewWhy() {
  const Y = '<span class="yes">✓</span>', N = '<span class="no">—</span>';
  const rows = [
    ['Settings', 'Residence halls, schools, households, community centers', 'Residence hall', 'Campus → local orgs', 'Neighborhood'],
    ['Repair bench (fix, parts, scrap)', Y, N, N, N],
    ['Warehouse zones + volunteer staffing plan', Y, N, N, N],
    ['Charity handoff batches with signed receipts', Y, N, 'Drop-off suggestions', N],
    ['Points, badges, group board (no effect on allocation)', Y, N, N, N],
    ['Allocation rule', 'Seeded lottery, serpentine rounds, public seed', 'First-come-first-served, max 5', 'Routes to orgs', 'Poster picks'],
    ['Swaps (give one, get one)', Y, N, N, 'Via chat'],
    ['Short-term storage with owner PIN', Y, N, N, N],
    ['Valuables: tamper-evident handoff record', Y, N, N, N],
    ['Pickup time slots with capacity', Y, N, N, N],
    ['Pounds kept out of landfill', 'Interval, calibrated by scale readings', N, N, N],
    ['CO₂e', 'EPA WARM v16, per material, cited', N, N, N],
    ['Storage overflow warning (cu ft)', Y, N, N, N],
    ['"Where did my things go?" for givers', Y, N, N, N],
    ['QR labels, scanned with any phone camera', Y, N, N, N],
    ['Works offline at the intake desk', 'PWA, local-first', N, N, N],
    ['Needs a cloud AI API key', N, N, 'Gemini', N],
  ];
  return `
  <section class="card accent">
    <h2>What's different</h2>
    <p class="muted">Whenever many people move at once — a residence hall in May, a graduating class, a lab that relocates, a family moving house — usable things get thrown out because giving them away is a hassle, there is nowhere to keep them, or nobody trusts the handoff.
    Campus programs already move hundreds of thousands of pounds (University of Arizona, spring 2026: ~421,000 lb; UW SCRAM 2025: 59,718 lb) and report the same pain: storage overflowing, weights estimated from pallet averages, and unfair scrambles for the good items.</p>
  </section>
  <section class="card scroll">
    <table class="cmp">
      <thead><tr><th></th><th>Move-Out Relay</th><th>dorm-reuse (mockup)</th><th>MoveGood</th><th>Neighborhood giving groups</th></tr></thead>
      <tbody>${rows.map((r) => `<tr>${r.map((x, k) => `<td>${k === 1 && x !== Y && x !== N ? `<b>${x}</b>` : x}</td>`).join('')}</tr>`).join('')}</tbody>
    </table>
    <p class="muted">Compared with public repos github.com/jej41837/dorm-reuse and github.com/im-pita/move-good as described in their READMEs (Nov 2026), and with how Buy Nothing / Freecycle-style groups generally work.</p>
  </section>`;
}

function viewLabels() {
  const open = state.items.filter((i) => ['listed', 'received', 'stored'].includes(i.status));
  return `
  <section class="card noprint">
    <h2>QR labels (${open.length})</h2>
    <p class="muted">Labels for items still at a drop point or in storage. Each QR opens this app's intake desk on that item with the phone's built-in camera, no app install. Print on plain paper and tape on.</p>
    <div class="actions"><button class="btn" data-act="print">Print</button><button class="btn ghost" data-tab="organizer">Back to Organizer</button></div>
  </section>
  <div class="labels">${open.map((i) => `<div class="label">${qr(i.id, 2)}<div><div class="code">${esc(i.id)}${isProtected(i) ? ' 🔒' : ''}</div><div>${esc(catName(i.categoryId))}</div><div class="muted">${esc(i.mode === 'store' ? `store until ${i.returnBy}` : i.dropPoint)}</div></div></div>`).join('')}</div>`;
}

function viewRepair() {
  const queue = state.items.filter((i) => i.status === 'repair');
  const done = state.items.filter((i) => i.repair?.outcome).slice(-10).reverse();
  const st = repairStats(state.items);
  const r = impactReport(state.items, state.weighings);
  return `
  <section class="card accent">
    <h2>Repair bench <span class="diff">fix before you toss</span></h2>
    <p class="muted">Broken-but-fixable things go here from the intake desk instead of the bin. Fixed items go back into stock as "good"; what cannot be fixed is taken apart for materials or scrapped. Your name (top of Intake) is recorded as the fixer.</p>
    <div class="kpis small">
      <div class="kpi"><div class="r">In the queue</div><div class="v">${st.queued}</div></div>
      <div class="kpi"><div class="r">Fixed</div><div class="v">${st.fixed}</div><div class="r">${r.rescuedByRepair.count} already reused (${n0(r.rescuedByRepair.low)}–${n0(r.rescuedByRepair.high)} lb)</div></div>
      <div class="kpi"><div class="r">Parts / scrap</div><div class="v">${st.parts} / ${st.scrap}</div></div>
      <div class="kpi"><div class="r">Bench hours</div><div class="v">${st.hours}</div></div>
    </div>
    <div class="row"><div><label for="handler">Fixer (your name)</label><input id="handler" value="${esc(ui.handler)}" placeholder="Your name" maxlength="40"></div></div>
  </section>
  <section class="card scroll">
    <h3>Queue (${queue.length})</h3>
    ${queue.length ? `<table><thead><tr><th>Code</th><th>Item</th><th>Problem</th><th>Where</th><th class="num">Est. min</th><th>Outcome</th></tr></thead><tbody>${queue.map((i) => `<tr>
      <td class="code">${esc(i.id)}</td><td>${esc(catName(i.categoryId))} ${modeTag(i)}</td><td>${esc(i.repair?.issue || '')}</td><td class="muted">${esc(zoneName(i.zone))}</td><td class="num">${benchMinutes(i.categoryId)}</td>
      <td><div class="actions" style="margin:0"><button class="btn small" data-act="fix" data-id="${i.id}" data-out="fixed">Fixed</button><button class="btn small ghost" data-act="fix" data-id="${i.id}" data-out="parts">Parts only</button><button class="btn small danger" data-act="fix" data-id="${i.id}" data-out="scrap">Scrap</button></div></td></tr>`).join('')}</tbody></table>` : '<p class="muted">Nothing waiting. Send items here from the intake desk with "To repair".</p>'}
  </section>
  ${done.length ? `<section class="card scroll"><h3>Recently finished</h3><table><tbody>${done.map((i) => `<tr><td class="code">${esc(i.id)}</td><td>${esc(catName(i.categoryId))}<br><span class="muted">${esc(i.repair.issue)}</span></td><td>${statusTag(i.repair.outcome === 'fixed' ? 'received' : i.status)} ${esc(i.repair.outcome)}</td><td>${esc(i.repair.fixer)} · ${i.repair.minutes} min</td></tr>`).join('')}</tbody></table></section>` : ''}`;
}

function viewVolunteers() {
  const me = state.volunteers.find((v) => v.name.toLowerCase() === ui.vol.trim().toLowerCase());
  const plan = staffingPlan(state);
  const byDate = [...new Set(state.shifts.map((x) => x.date))].sort();
  return `
  <section class="card accent">
    <h2>Volunteer shifts <span class="diff">staffing plan</span></h2>
    <p class="muted">The plan estimates hours from the items themselves (intake ${ROLES.intake.minutesPerItem} min per item, pickup ${ROLES.pickup.minutesPerItem} min, repair by category) and compares them with the hours people have signed up for.</p>
    <table><thead><tr><th>Role</th><th class="num">Hours needed</th><th class="num">Signed up</th><th class="num">Gap</th></tr></thead>
    <tbody>${plan.map((r) => `<tr><td>${esc(r.label)}</td><td class="num">${r.neededHours}</td><td class="num">${r.staffedHours}</td><td class="num">${r.gapHours ? `<b class="gap">${r.gapHours} h short</b>` : '<span class="yes">covered</span>'}</td></tr>`).join('')}</tbody></table>
    <div class="row" style="margin-top:.6rem"><div><label for="vol">I am</label><input id="vol" value="${esc(ui.vol)}" placeholder="Your name" list="vollist"><datalist id="vollist">${state.volunteers.map((v) => `<option value="${esc(v.name)}">`).join('')}</datalist></div><div style="flex:0"><button class="btn ghost" data-act="vol">${me ? 'Switch' : 'Join as volunteer'}</button></div></div>
    ${me ? honorsFor(me.name) : ''}
  </section>
  ${byDate.map((d) => `<section class="card scroll"><h3>${esc(d)}</h3><table><tbody>${state.shifts.filter((x) => x.date === d).map((sh) => {
    const list = state.signups[sh.id] || [];
    const here = state.attended[sh.id] || [];
    const mine = me && list.includes(me.id);
    return `<tr><td>${sh.start}–${sh.end}<br><span class="muted">${shiftHours(sh)} h</span></td><td><b>${esc(ROLES[sh.role].label)}</b><br><span class="muted">${esc(sh.place)}</span></td>
      <td class="num">${list.length}/${sh.need}<br><span class="muted">${here.length} checked in</span></td>
      <td>${me ? (mine ? `${here.includes(me.id) ? '<span class="yes">✓ checked in</span>' : `<button class="btn small" data-act="checkin" data-id="${sh.id}">Check in</button>`} <button class="btn small danger" data-act="unsign" data-id="${sh.id}">Cancel</button>` : `<button class="btn small ghost" data-act="sign" data-id="${sh.id}" ${list.length >= sh.need ? 'disabled' : ''}>Sign up</button>`) : ''}</td></tr>`;
  }).join('')}</tbody></table></section>`).join('')}
  <section class="card">
    <h3>Add a shift</h3>
    <form id="addshift" class="row">
      <div><label for="shd">Date</label><input id="shd" name="date" type="date" required></div>
      <div><label for="shs">Start</label><input id="shs" name="start" type="time" value="10:00"></div>
      <div><label for="she">End</label><input id="she" name="end" type="time" value="13:00"></div>
      <div><label for="shr">Role</label><select id="shr" name="role">${Object.entries(ROLES).map(([k, r]) => `<option value="${k}">${esc(r.label)}</option>`).join('')}</select></div>
      <div><label for="shp">Place</label><input id="shp" name="place" maxlength="40"></div>
      <div><label for="shn">People</label><input id="shn" name="need" type="number" min="1" max="50" value="3"></div>
      <div style="flex:0"><button class="btn ghost" type="submit">Add</button></div>
    </form>
  </section>`;
}

function viewReceipt() {
  const b = state.batches.find((x) => x.id === ui.receipt);
  if (!b) return '<section class="card"><p>No such batch on this device.</p></section>';
  const items = state.items.filter((i) => i.batchId === b.id);
  const w = weightRange(items, state.weighings);
  return `
  <section class="card receipt">
    <div class="noprint actions" style="margin:0 0 .6rem"><button class="btn" data-act="print">Print</button><button class="btn ghost" data-tab="organizer">Back to Organizer</button></div>
    <h2>Handoff receipt ${esc(b.id)}</h2>
    <p><b>${esc(partnerName(b.partnerId))}</b> · ${esc(ctx().label)} program · ${b.status === 'handed' ? `collected ${esc(b.handedAt.slice(0, 10))} by <b>${esc(b.signedBy)}</b>` : '<b>not collected yet</b>'}</p>
    <p>${items.length} items · ${n0(w.low)}–${n0(w.high)} lb (best estimate ${n0(w.mid)} lb)</p>
    <table><thead><tr><th>Code</th><th>Item</th><th>Condition</th><th>Notes</th></tr></thead><tbody>${items.map((i) => `<tr><td class="code">${esc(i.id)}</td><td>${esc(catName(i.categoryId))}</td><td>${esc(i.condition)}</td><td class="muted">${i.repair?.outcome === 'fixed' ? 'repaired · ' : ''}${i.valuable ? 'valuable, custody record ' + esc((state.ledger.filter((e) => e.itemId === i.id).at(-1)?.hash || '').slice(0, 10)) : ''}</td></tr>`).join('')}</tbody></table>
    <p class="muted">Signature: ______________________ &nbsp; Date: __________</p>
  </section>`;
}

const VIEWS = { moveout: viewMoveout, intake: viewIntake, repair: viewRepair, swaps: viewSwaps, movein: viewMovein, volunteers: viewVolunteers, organizer: viewOrganizer, impact: viewImpact, why: viewWhy, labels: viewLabels, receipt: viewReceipt };

function syncPledgeForm() {
  const f = $('#pledge');
  if (!f) return;
  const mode = f.querySelector('input[name=mode]:checked').value;
  const protect = mode === 'store' || $('#valuable').checked;
  f.dataset.mode = mode;
  f.classList.toggle('protect', protect);
  const c = byId($('#cat').value);
  const m = categoryModel(c.id, state.weighings);
  $('#catHint').textContent = `Typical weight ${c.lbsLow}–${c.lbsHigh} lb${m.method === 'calibrated' ? ` (measured avg ${n2(m.mean)} lb)` : ''} · ${c.material ? `CO₂e counted as ${WARM[c.material].label}` : 'pounds counted, no WARM CO₂e factor'}`;
}

function render() {
  $('#tabs').innerHTML = tabs().map(([k, l]) => `<button role="tab" data-tab="${k}" aria-selected="${k === ui.tab || (['labels', 'receipt'].includes(ui.tab) && k === 'organizer')}">${esc(l)}</button>`).join('');
  $('#ctxname').textContent = ctx().label;
  $('#view').innerHTML = (VIEWS[ui.tab] || viewOrganizer)();
  const net = $('#net');
  net.textContent = navigator.onLine ? 'Online · saved on device' : 'Offline · saved on device';
  net.classList.toggle('off', !navigator.onLine);
  syncPledgeForm();
}

// ---------- photo downscale (keeps localStorage small) ----------
function downscale(file, max = 160) {
  return new Promise((resolve) => {
    if (!file) return resolve(null);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/jpeg', 0.7));
    };
    img.onerror = () => resolve(null);
    img.src = URL.createObjectURL(file);
  });
}

function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const csv = (rows) => rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');

function needHandler(id) {
  const it = itemById(id);
  if (it && isProtected(it) && !ui.handler.trim()) throw new Error('Enter your name at the top of the Intake desk first (protected item)');
  return ui.handler.trim();
}

// ---------- events ----------
document.addEventListener('click', async (e) => {
  const tab = e.target.closest('[data-tab]');
  if (tab) { ui.tab = tab.dataset.tab; history.replaceState(null, '', `#${ui.tab}`); render(); $('#view').focus(); return; }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const { act, id, to } = b.dataset;
  const st = ui.student;
  switch (act) {
    case 'status': {
      const it = itemById(id);
      let pin = '';
      if (isProtected(it) && (to === 'claimed' || to === 'returned')) {
        pin = prompt(`${id} is protected. Owner's 4-digit PIN:`);
        if (pin === null) return;
      }
      return commit((s) => setStatus(s, id, to, undefined, { by: needHandler(id), pin }), `${id} → ${to}`);
    }
    case 'custody': ui.custody = ui.custody === id ? null : id; return render();
    case 'torepair': {
      const issue = prompt(`What is wrong with ${id}?`);
      if (issue === null) return;
      return commit((s) => sendToRepair(s, id, issue, undefined, { by: isProtected(itemById(id)) ? needHandler(id) : ui.handler.trim() }), `${id} → repair bench`);
    }
    case 'fix': {
      const out = b.dataset.out;
      const m = prompt(`Minutes spent on ${id}?`, String(benchMinutes(itemById(id).categoryId)));
      if (m === null) return;
      return commit((s) => finishRepair(s, id, out, { minutes: m, fixer: ui.handler, by: ui.handler }), `${id}: ${out}`);
    }
    case 'phase': return commit((s) => runNextPhase(s), `${seasonStatus(state).next?.title} done`);
    case 'allphases': return commit((s) => runWholeSeason(s), 'Season complete');
    case 'rmzone': return commit((s) => removeZone(s, id), 'Zone removed');
    case 'handover': {
      const who = prompt(`Who is collecting batch ${id} for ${partnerName(state.batches.find((x) => x.id === id).partnerId)}?`);
      if (who === null) return;
      return commit((s) => handOverBatch(s, id, who, undefined, { by: ui.handler.trim() || 'Organizer' }), `Batch ${id} handed over`);
    }
    case 'vol': {
      const name = $('#vol').value.trim();
      return commit((s) => { const r = addVolunteer(s, name); ui.vol = s.volunteers.find((v) => v.id === r.id)?.name || name; return r.state; });
    }
    case 'sign': case 'unsign': case 'checkin': {
      const v = state.volunteers.find((x) => x.name.toLowerCase() === ui.vol.trim().toLowerCase());
      if (!v) return toast('Enter your name first');
      const fn = act === 'sign' ? signUp : act === 'unsign' ? cancelSignUp : checkIn;
      return commit((s) => fn(s, id, v.id), act === 'sign' ? 'Signed up — thank you!' : act === 'checkin' ? 'Checked in' : 'Cancelled');
    }
    case 'partner': return commit((s) => sendToPartner(s, id, b.dataset.pid, undefined, { by: isProtected(itemById(id)) ? needHandler(id) : '' }), `${id} → ${partnerName(b.dataset.pid)}`);
    case 'rmpartner': return commit((s) => removePartner(s, id), 'Partner removed');
    case 'route': {
      if (!confirm('Send every unreserved available item to the first partner that accepts it?')) return;
      let left = 0;
      commit((s) => { const r = routeLeftovers(s); left = r.unrouted.length; return r.state; });
      return toast(left ? `Routed. ${left} items have no partner.` : 'All leftovers routed');
    }
    case 'labels': ui.tab = 'labels'; history.replaceState(null, '', '#labels'); return render();
    case 'print': return window.print();
    case 'weigh': {
      const v = prompt(`Scale reading for ${id} (lb)`);
      if (v !== null) commit((s) => addWeighing(s, id, v), `${id} weighed`);
      return;
    }
    case 'me': ui.me = $('#me').value.trim(); return render();
    case 'me2': ui.me = $('#me2').value.trim(); return render();
    case 'offer': {
      const sel = document.querySelector(`[data-offer-for="${id}"]`);
      return commit((s) => proposeSwap(s, sel.value, id), `Offered ${sel.value} for ${id}`);
    }
    case 'accept': {
      const x = state.swaps.find((w) => w.id === id);
      const prot = [x.offerItemId, x.forItemId].some((i) => isProtected(itemById(i)));
      return commit((s) => acceptSwap(s, id, undefined, { by: prot ? (ui.handler.trim() || ui.me) : '' }), 'Swap accepted — hand the items over at the drop point');
    }
    case 'decline': return commit((s) => declineSwap(s, id), 'Declined');
    case 'togive': return commit((s) => makeGive(s, id), `${id} is now a give item`);
    case 'addstudent': {
      const name = $('#newname').value;
      return commit((s) => { const n = addStudent(s, name); ui.student = n.students.at(-1).id; return n; }, 'Welcome!');
    }
    case 'wish': return commit((s) => toggleWish(s, st, id));
    case 'up': return commit((s) => moveWish(s, st, id, -1));
    case 'down': return commit((s) => moveWish(s, st, id, 1));
    case 'slot': return commit((s) => ({ ...s, bookings: bookSlot(s.slots, s.bookings, st, id) }), 'Slot booked');
    case 'unslot': return commit((s) => ({ ...s, bookings: cancelSlot(s.bookings, st) }), 'Slot released');
    case 'setcap': return commit((s) => {
      const v = Number($('#cap').value);
      if (!(v > 0)) throw new Error('Capacity must be positive');
      return { ...s, settings: { ...s.settings, capacityCuft: v } };
    }, 'Saved');
    case 'lottery': return commit((s) => {
      const cap = Math.max(1, Math.min(10, Number($('#capn').value) || 3));
      return applyLottery({ ...s, settings: { ...s.settings, cap } }, $('#seed').value);
    }, 'Lottery published');
    case 'autoslot': return commit((s) => {
      const winners = [...new Set(s.lottery.assignments.map((a) => a.studentId))];
      const r = autoAssign(s.slots, s.bookings, winners);
      if (r.unplaced.length) toast(`${r.unplaced.length} winners did not fit; add slots`);
      return { ...s, bookings: r.bookings };
    }, 'Slots assigned');
    case 'export': return download(`move-out-relay-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(state, null, 1), 'application/json');
    case 'csv': return download('items.csv', csv([['code', 'category', 'mode', 'valuable', 'condition', 'status', 'drop_point', 'where', 'scale_lb'],
      ...state.items.map((i) => [i.id, catName(i.categoryId), i.mode, i.valuable ? 'yes' : '', i.condition, i.status, i.dropPoint, whereIs(i).replace(/&[^;]+;/g, ''), state.weighings.find((w) => w.itemId === i.id)?.lbs ?? ''])]), 'text/csv');
    case 'reportcsv': {
      const r = impactReport(state.items, state.weighings);
      return download('impact-report.csv', csv([['category', 'items', 'weight_basis', 'scale_readings', 'lb_low', 'lb_mid', 'lb_high', 'warm_material', 'tco2e_per_short_ton', 'tco2e_low', 'tco2e_mid', 'tco2e_high', 'source'],
        ...r.rows.map((x) => [x.name, x.count, x.method, x.samples, n2(x.low), n2(x.mid), n2(x.high), x.material || '', x.co2?.factor ?? '', x.co2 ? n2(x.co2.low) : '', x.co2 ? n2(x.co2.mid) : '', x.co2 ? n2(x.co2.high) : '', x.co2?.ref || 'no WARM v16 material']),
        ['TOTAL REUSED', r.divertedCount, '', '', r.lbs.low, r.lbs.mid, r.lbs.high, '', '', r.co2e.low, r.co2e.mid, r.co2e.high, 'EPA WARM v16 (Dec 2023)'],
        ['KEPT IN USE (storage, returned to owner)', r.keptInUse.count, '', '', r.keptInUse.low, r.keptInUse.mid, r.keptInUse.high, '', '', '', '', '', 'not counted as reuse; no CO2e claim']]), 'text/csv');
    }
    case 'demo': ui.vol = ''; ui.me = ''; if (confirm(`Replace the data on this device with the simulated ${CONTEXTS[id].label.toLowerCase()} demo?`)) commit(() => DEMOS[id](), `${CONTEXTS[id].label} demo loaded`); return;
    case 'reset': if (confirm('Erase all data on this device and start empty?')) commit((s) => emptyState(s.settings.context), 'Started empty'); return;
  }
});

document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.id === 'flt') { ui.filter = t.value; render(); }
  if (t.id === 'who') { ui.student = t.value; render(); }
  if (t.id === 'catf') { ui.cat = t.value; render(); }
  if (t.id === 'handler') { ui.handler = t.value; try { localStorage.setItem(HANDLER_KEY, ui.handler); } catch { /* per-device convenience only */ } }
  if (t.closest && t.closest('#pledge')) syncPledgeForm();
  if (t.id === 'imp' && t.files[0]) {
    try {
      const s = JSON.parse(await t.files[0].text());
      if (s.schema !== SCHEMA || !Array.isArray(s.items)) throw new Error('Not a Move-Out Relay export (or an older version)');
      if (!verifyLedger(s.ledger || []).ok) throw new Error('Custody records in this file were altered; not imported');
      commit(() => s, 'Imported');
    } catch (err) { toast(err.message); }
  }
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'q') {
    ui.q = e.target.value;
    const pos = e.target.selectionStart;
    render();
    const q = $('#q');
    q.focus();
    q.setSelectionRange(pos, pos);
  }
  if (e.target.id === 'handler') ui.handler = e.target.value;
});

document.addEventListener('submit', async (e) => {
  if (e.target.id === 'addzone' || e.target.id === 'addshift') {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    return commit((s) => (e.target.id === 'addzone' ? addZone(s, f) : addShift(s, f)), e.target.id === 'addzone' ? 'Zone added' : 'Shift added');
  }
  if (e.target.id === 'addpartner') {
    e.preventDefault();
    const f = new FormData(e.target);
    return commit((s) => addPartner(s, { name: f.get('name'), accepts: f.getAll('accepts'), minCondition: f.get('minCondition'), capacity: f.get('capacity') }), 'Partner added');
  }
  if (e.target.id !== 'pledge') return;
  e.preventDefault();
  const f = new FormData(e.target);
  const photo = await downscale(f.get('photo')?.size ? f.get('photo') : null);
  const mode = f.get('mode');
  commit((s) => {
    const n = addItem(s, {
      categoryId: f.get('categoryId'), condition: f.get('condition'), donor: f.get('donor'), dropPoint: f.get('dropPoint'), photo,
      mode, valuable: f.get('valuable') === 'on', pin: f.get('pin') || '', wants: f.get('wants') || '', returnBy: f.get('returnBy') || '',
    });
    ui.lastCode = n.items.at(-1).id;
    if (f.get('donor')) ui.me = String(f.get('donor')).trim();
    return n;
  }, mode === 'store' ? 'Saved — drop it off and keep your PIN' : 'Pledged — write the code on the item');
  $('.bigcode')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
});

addEventListener('online', render);
addEventListener('offline', render);
addEventListener('hashchange', () => { if (applyHash()) render(); });

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
save();
render();
