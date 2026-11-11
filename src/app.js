import { CATALOG, byId } from './data/catalog.js';
import { WARM, WARM_SOURCE_URL, avoidedPerShortTon } from './data/warm.js';
import { impactReport, storageUse, projectedStorage, weightRange, categoryModel } from './core/impact.js';
import { bookSlot, cancelSlot, slotLoad, autoAssign } from './core/slots.js';
import {
  emptyState, addItem, setStatus, addWeighing, addStudent, toggleWish, moveWish, applyLottery,
  demoState, catalogGroups, CONDITIONS, SCHEMA, sendToPartner, routeLeftovers, addPartner, removePartner,
} from './core/store.js';
import { suggestPartner, partnerLoad } from './core/partners.js';
import { qrSvg } from './core/qr.js';

const KEY = 'move-out-relay/state';
const VIEWS_KEYS = ['moveout', 'intake', 'movein', 'organizer', 'impact', 'why', 'labels'];
const TABS = [
  ['moveout', 'Move-out'],
  ['intake', 'Intake desk'],
  ['movein', 'Move-in'],
  ['organizer', 'Organizer'],
  ['impact', 'Impact report'],
  ['why', 'Why Relay'],
];

// ---------- state ----------
let state = load();
let ui = { tab: 'impact', lastCode: null, filter: 'all', student: null, cat: 'all', q: '' };
applyHash();

// "#i=MR-0042" is what the QR label encodes: a phone camera opens the intake desk on that item.
function applyHash() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (h.startsWith('i=')) { ui.tab = 'intake'; ui.q = h.slice(2).toUpperCase(); ui.filter = 'all'; return true; }
  if (VIEWS_KEYS.includes(h)) { ui.tab = h; return true; }
  return false;
}

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.schema === SCHEMA) return s;
  } catch { /* fall through */ }
  return demoState();
}
function save() { localStorage.setItem(KEY, JSON.stringify(state)); }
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
const catName = (id) => byId(id).name;
const studentName = (id) => state.students.find((s) => s.id === id)?.name || id;
const partnerName = (id) => state.partners.find((p) => p.id === id)?.name || id;
const itemUrl = (code) => `${location.origin}${location.pathname}#i=${code}`;
const qr = (code, px = 3) => qrSvg(itemUrl(code), { px, label: `QR code for ${code}` });
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.h);
  toast.h = setTimeout(() => t.classList.remove('show'), 2600);
}
function catOptions(selected = '') {
  return [...catalogGroups()].map(([g, cs]) => `<optgroup label="${esc(g)}">${cs.map((c) => `<option value="${c.id}" ${c.id === selected ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</optgroup>`).join('');
}
function meter(u, label) {
  const pct = Math.min(100, Math.round(u.pct * 100));
  return `<div class="muted">${label}: <b>${n0(u.usedCuft)}</b> / ${n0(u.capacityCuft)} cu ft (${Number.isFinite(u.pct) ? Math.round(u.pct * 100) : '∞'}%)</div>
    <div class="meter ${u.level}"><span style="width:${pct}%"></span></div>`;
}

// ---------- views ----------
function viewMoveout() {
  const mine = state.items.slice(-8).reverse();
  const last = ui.lastCode && state.items.find((i) => i.id === ui.lastCode);
  return `
  <div class="grid2">
    <section class="card accent">
      <h2>Pledge an item before you move out</h2>
      <p class="muted">Pick a category, snap a photo, get a code. Write the code on tape and stick it on the item at the drop point.</p>
      <form id="pledge">
        <label for="cat">Category</label>
        <select id="cat" name="categoryId" required>${catOptions()}</select>
        <p class="muted" id="catHint"></p>
        <div class="row">
          <div><label for="cond">Condition</label><select id="cond" name="condition">${CONDITIONS.map((c) => `<option ${c === 'good' ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
          <div><label for="drop">Drop point</label><select id="drop" name="dropPoint"><option>North Hall lobby</option><option>North Hall basement</option><option>South Hall loading dock</option></select></div>
        </div>
        <label for="donor">Your name or room (optional)</label>
        <input id="donor" name="donor" maxlength="60" placeholder="e.g. N-214">
        <label for="photo">Photo (optional, stays on this device)</label>
        <input id="photo" name="photo" type="file" accept="image/*" capture="environment">
        <div class="actions"><button class="btn" type="submit">Get my item code</button></div>
      </form>
    </section>
    <section class="card">
      ${last ? `<h2>Your code</h2><div class="bigcode">${esc(last.id)}</div>
        <p>${esc(catName(last.categoryId))} · ${esc(last.condition)} · ${esc(last.dropPoint)}</p>
        <div class="qrbox">${qr(last.id, 4)}<p class="muted">Tape the code (or this QR) to the item. Volunteers scan it with any phone camera to open it at the intake desk.</p></div>
        <p class="muted">Estimated weight ${byId(last.categoryId).lbsLow}–${byId(last.categoryId).lbsHigh} lb. The intake desk confirms it when you drop it off.</p><hr>` : ''}
      <h3>Latest pledges</h3>
      <table><tbody>${mine.map((i) => `<tr><td>${i.photo ? `<img class="thumb" src="${i.photo}" alt="">` : ''}</td><td><span class="code">${esc(i.id)}</span><br><span class="muted">${esc(catName(i.categoryId))}</span></td><td>${statusTag(i.status)}</td></tr>`).join('')}</tbody></table>
    </section>
  </div>`;
}

function partnerButton(i) {
  const p = suggestPartner(state.partners, i, state.items);
  return p
    ? `<button class="btn small ghost" data-act="partner" data-id="${i.id}" data-pid="${p.id}" title="First partner in the rulebook that accepts this item">To ${esc(p.name)}</button>`
    : '<span class="muted" title="No partner accepts this category/condition or all are full">no partner takes this</span>';
}

function viewIntake() {
  const q = ui.q.trim().toUpperCase();
  const rows = state.items.filter((i) => (ui.filter === 'all' || i.status === ui.filter) && (!q || i.id.includes(q) || catName(i.categoryId).toUpperCase().includes(q)));
  const weighed = new Map(state.weighings.map((w) => [w.itemId, w.lbs]));
  const counts = state.items.reduce((m, i) => ((m[i.status] = (m[i.status] || 0) + 1), m), {});
  return `
  <section class="card accent">
    <h2>Intake desk <span class="diff">works offline</span></h2>
    <p class="muted">Basements and loading docks often have no signal. Everything here saves to this device first.
    Spot-weigh a few items per category: once a category has 2+ scale readings, the impact report switches from the table range to measured data.
    Scanning an item's QR label with a phone camera opens this page filtered to that item.</p>
    <div class="row">
      <div><label for="q">Find by code or category</label><input id="q" value="${esc(ui.q)}" placeholder="MR-0042"></div>
      <div><label for="flt">Status</label><select id="flt">${['all', 'listed', 'received', 'reserved', 'claimed', 'partner', 'landfill'].map((s) => `<option value="${s}" ${s === ui.filter ? 'selected' : ''}>${s}${s === 'all' ? '' : ` (${counts[s] || 0})`}</option>`).join('')}</select></div>
    </div>
  </section>
  <section class="card scroll">
    <table>
      <thead><tr><th>Code</th><th>Item</th><th>Status</th><th class="num">Scale (lb)</th><th>Actions</th></tr></thead>
      <tbody>${rows.slice(0, 120).map((i) => `
        <tr>
          <td class="code">${esc(i.id)}</td>
          <td>${esc(catName(i.categoryId))}<br><span class="muted">${esc(i.condition)} · ${esc(i.dropPoint)}${i.reservedFor ? ` · for ${esc(studentName(i.reservedFor))}` : ''}${i.partnerId ? ` · to ${esc(partnerName(i.partnerId))}` : ''}</span></td>
          <td>${statusTag(i.status)}</td>
          <td class="num">${weighed.has(i.id) ? n2(weighed.get(i.id)) : '—'}</td>
          <td><div class="actions" style="margin:0">
            ${i.status === 'listed' ? `<button class="btn small" data-act="status" data-id="${i.id}" data-to="received">Receive</button>` : ''}
            ${i.status !== 'landfill' ? `<button class="btn small ghost" data-act="weigh" data-id="${i.id}">Weigh</button>` : ''}
            ${i.status === 'received' ? partnerButton(i) : ''}
            ${i.status === 'reserved' ? `<button class="btn small" data-act="status" data-id="${i.id}" data-to="claimed">Picked up</button>` : ''}
            ${['listed', 'received'].includes(i.status) ? `<button class="btn small danger" data-act="status" data-id="${i.id}" data-to="landfill">Unusable</button>` : ''}
          </div></td>
        </tr>`).join('')}</tbody>
    </table>
    ${rows.length > 120 ? `<p class="muted">Showing 120 of ${rows.length}. Narrow the search.</p>` : ''}
    ${!rows.length && q ? `<p class="muted">No item matches ${esc(q)} on this device. If the label came from another device, import its JSON export (Organizer → Data).</p>` : ''}
  </section>`;
}

function viewMovein() {
  const st = state.students.find((s) => s.id === ui.student) || state.students[0];
  if (st) ui.student = st.id;
  const stock = state.items.filter((i) => i.status === 'received' && (ui.cat === 'all' || i.categoryId === ui.cat));
  const mine = st ? state.items.filter((i) => i.reservedFor === st.id) : [];
  const load = slotLoad(state.slots, state.bookings);
  const usedCats = [...new Set(state.items.filter((i) => i.status === 'received').map((i) => i.categoryId))];
  return `
  <section class="card accent">
    <h2>Incoming students: wish, don't race <span class="diff">fair lottery</span></h2>
    <p class="muted">No first-come-first-served. Star what you'd like in order of preference before the draw; the organizer runs a lottery with a public seed and everyone gets a first pick before anyone gets a second.</p>
    <div class="row">
      <div><label for="who">I am</label><select id="who">${state.students.map((s) => `<option value="${s.id}" ${st && s.id === st.id ? 'selected' : ''}>${esc(s.name)} (${s.id})</option>`).join('')}</select></div>
      <div><label for="newname">New student</label><input id="newname" placeholder="First name" maxlength="40"></div>
      <div style="flex:0"><button class="btn ghost" data-act="addstudent">Join</button></div>
    </div>
  </section>
  ${st ? `
  <div class="grid2">
    <section class="card">
      <h3>My wishlist (${st.wishes.length}) — ranked</h3>
      ${st.wishes.length ? `<table><tbody>${st.wishes.map((w, k) => {
        const it = state.items.find((i) => i.id === w);
        return `<tr><td>${k + 1}.</td><td><span class="code">${esc(w)}</span> ${esc(catName(it.categoryId))}<br>${statusTag(it.status)}${it.reservedFor === st.id ? ' <b>yours</b>' : ''}</td>
          <td><button class="btn small ghost" data-act="up" data-id="${w}" aria-label="Move up">↑</button> <button class="btn small ghost" data-act="down" data-id="${w}" aria-label="Move down">↓</button> <button class="btn small danger" data-act="wish" data-id="${w}">✕</button></td></tr>`;
      }).join('')}</tbody></table>` : '<p class="muted">Nothing starred yet.</p>'}
      ${mine.length ? `<div class="notice ok">Reserved for you: ${mine.map((i) => `${esc(i.id)} ${esc(catName(i.categoryId))}`).join(', ')}</div>` : ''}
      <h3 style="margin-top:1rem">Pickup slot</h3>
      <p class="muted">Each slot has a cap so move-in day is a queue, not a crowd.</p>
      <div class="slots">${state.slots.map((s) => {
        const mineSlot = state.bookings[st.id] === s.id;
        const full = load[s.id] >= s.capacity && !mineSlot;
        return `<button class="slot" data-act="slot" data-id="${s.id}" aria-pressed="${mineSlot}" ${full ? 'disabled' : ''}>${s.start}–${s.end}<br><span class="muted">${load[s.id]}/${s.capacity}</span></button>`;
      }).join('')}</div>
      ${state.bookings[st.id] ? `<div class="actions"><button class="btn small danger" data-act="unslot">Cancel my slot</button></div>` : ''}
    </section>
    <section class="card scroll">
      <div class="row"><div><h3>In storage now (${stock.length})</h3></div>
        <div><select id="catf" aria-label="Filter category"><option value="all">All categories</option>${usedCats.map((c) => `<option value="${c}" ${c === ui.cat ? 'selected' : ''}>${esc(catName(c))}</option>`).join('')}</select></div></div>
      <table><tbody>${stock.slice(0, 80).map((i) => {
        const on = st.wishes.includes(i.id);
        return `<tr><td>${i.photo ? `<img class="thumb" src="${i.photo}" alt="">` : ''}</td><td><span class="code">${esc(i.id)}</span> ${esc(catName(i.categoryId))}<br><span class="muted">${esc(i.condition)}</span></td>
          <td><button class="btn small ${on ? '' : 'ghost'}" data-act="wish" data-id="${i.id}" aria-pressed="${on}">${on ? '★ Wished' : '☆ Wish'}</button></td></tr>`;
      }).join('')}</tbody></table>
    </section>
  </div>` : ''}`;
}

function viewOrganizer() {
  const now = storageUse(state.items, state.settings.capacityCuft);
  const proj = projectedStorage(state.items, state.settings.capacityCuft);
  const L = state.lottery;
  const winners = L ? [...new Set(L.assignments.map((a) => a.studentId))] : [];
  const load = partnerLoad(state.items);
  const noPartner = state.items.filter((i) => i.status === 'received' && !suggestPartner(state.partners, i, state.items)).length;
  return `
  <div class="grid2">
    <section class="card accent">
      <h2>Storage capacity <span class="diff">overflow warning</span></h2>
      <p class="muted">Every category carries a standard volume, so you see overflow while items are still only pledged — before the pods fill up.</p>
      ${meter(now, 'In storage now')}
      ${meter(proj, 'Projected (incl. pledged)')}
      ${proj.level !== 'ok' ? `<div class="notice ${proj.level === 'over' ? 'bad' : ''}">${proj.level === 'over' ? 'Projected volume exceeds capacity. Book another pod or route bulky items to partners now.' : 'Projected volume above 85% of capacity.'}</div>` : ''}
      <label for="cap">Storage capacity (cu ft)</label>
      <div class="row"><input id="cap" type="number" min="1" value="${state.settings.capacityCuft}"><button class="btn ghost" data-act="setcap" style="flex:0">Save</button></div>
      <p class="muted">A 16-ft portable storage container is roughly 800 cu ft; check your vendor.</p>
    </section>
    <section class="card accent">
      <h2>Publish the draw <span class="diff">reproducible</span></h2>
      <p class="muted">Announce a seed in advance (for example the date of the draw). Anyone can re-run the same seed and get the same result.</p>
      <div class="row">
        <div><label for="seed">Public seed</label><input id="seed" value="${esc(state.settings.seed || '2027-08-01')}"></div>
        <div><label for="capn">Max items per student</label><input id="capn" type="number" min="1" max="10" value="${state.settings.cap}"></div>
      </div>
      <div class="actions"><button class="btn" data-act="lottery">Run lottery on items in storage</button>
      ${L ? `<button class="btn ghost" data-act="autoslot">Give winners without a slot the earliest open slot</button>` : ''}</div>
      ${L ? `<p class="muted" style="margin-top:.6rem">Seed "${esc(L.seed)}" · cap ${L.cap} · ${L.assignments.length} items → ${winners.length} students · unmet: ${L.unmet.length}</p>
        <p class="muted">Draw order: ${L.order.slice(0, 12).map((id) => esc(studentName(id))).join(' → ')}${L.order.length > 12 ? ` → … (${L.order.length} total)` : ''}</p>` : ''}
    </section>
  </div>
  <section class="card accent scroll">
    <h2>Partner rulebook <span class="diff">routing</span></h2>
    <p class="muted">What can be diverted depends on what partners accept, in what condition, and how much they can take. The intake desk suggests the first partner here that accepts an item and still has room.</p>
    <table>
      <thead><tr><th>Partner</th><th>Accepts</th><th>Min. condition</th><th class="num">Taken / capacity</th><th></th></tr></thead>
      <tbody>${state.partners.map((p) => `<tr><td><b>${esc(p.name)}</b></td><td class="muted">${p.accepts.map((c) => esc(catName(c))).join(', ')}</td><td>${esc(p.minCondition)}</td>
        <td class="num">${load[p.id] || 0} / ${p.capacity}</td><td>${load[p.id] ? '' : `<button class="btn small danger" data-act="rmpartner" data-id="${p.id}">Remove</button>`}</td></tr>`).join('')}</tbody>
    </table>
    ${noPartner ? `<p class="muted">${noPartner} item(s) in storage have no partner that accepts them (e.g. foam mattress toppers): plan an end market or they will be landfilled.</p>` : ''}
    <form id="addpartner" class="row" style="margin-top:.6rem">
      <div><label for="pname">New partner</label><input id="pname" name="name" maxlength="60" placeholder="e.g. Bike co-op"></div>
      <div><label for="pacc">Accepts (Ctrl/Cmd-click for several)</label><select id="pacc" name="accepts" multiple size="3">${catOptions()}</select></div>
      <div><label for="pmin">Min. condition</label><select id="pmin" name="minCondition">${CONDITIONS.map((c) => `<option ${c === 'worn' ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
      <div><label for="pcap">Capacity</label><input id="pcap" name="capacity" type="number" min="1" value="50"></div>
      <div style="flex:0"><button class="btn ghost" type="submit">Add</button></div>
    </form>
    <div class="actions">
      <button class="btn" data-act="route">After move-in: send unreserved stock to partners</button>
      <button class="btn ghost" data-act="labels">Print QR labels</button>
    </div>
  </section>
  <section class="card">
    <h2>Data</h2>
    <p class="muted">No server needed. Export a JSON snapshot to move data between devices, or a CSV of items for your sustainability office.</p>
    <div class="actions">
      <button class="btn ghost" data-act="export">Export JSON</button>
      <button class="btn ghost" data-act="csv">Export items CSV</button>
      <label class="btn ghost" style="margin:0">Import JSON<input id="imp" type="file" accept="application/json" hidden></label>
      <button class="btn ghost" data-act="demo">Load simulated demo hall (300 residents)</button>
      <button class="btn danger" data-act="reset">Start empty</button>
    </div>
    <h3 style="margin-top:1rem">Activity</h3>
    <table><tbody>${state.log.slice(-10).reverse().map((l) => `<tr><td class="muted">${esc(l.at.slice(0, 16).replace('T', ' '))}</td><td>${esc(l.msg)}</td></tr>`).join('')}</tbody></table>
  </section>`;
}

function viewImpact() {
  const r = impactReport(state.items, state.weighings);
  const pledged = weightRange(state.items.filter((i) => i.status !== 'landfill'), state.weighings);
  return `
  <section class="card accent">
    <h2>Impact report <span class="diff">auditable</span></h2>
    <p class="muted">Diverted = items claimed by students or handed to partner organizations. Pounds are an <b>interval</b>, never a single guess:
    table ranges per item, narrowed by intake-desk scale readings. CO₂e uses EPA WARM v16 factors, only for categories WARM actually models.</p>
  </section>
  <div class="kpis">
    <div class="kpi"><div class="r">Diverted from landfill</div><div class="v">${n0(r.lbs.low)}–${n0(r.lbs.high)} lb</div><div class="r">best estimate ${n0(r.lbs.mid)} lb · ${r.divertedCount} items</div></div>
    <div class="kpi"><div class="r">GHG avoided (WARM v16)</div><div class="v">${n2(r.co2e.low)}–${n2(r.co2e.high)} t</div><div class="r">MTCO₂e · best ${n2(r.co2e.mid)} t</div></div>
    <div class="kpi"><div class="r">Reuse rate of resolved items</div><div class="v">${Math.round(r.reuseRate * 100)}%</div><div class="r">${r.divertedCount} reused · ${r.landfilledCount} unusable (~${n0(r.landfilledLbs)} lb)</div></div>
    <div class="kpi"><div class="r">Still in the pipeline</div><div class="v">~${n0(pledged.mid - r.lbs.mid)} lb</div><div class="r">pledged, in storage or reserved</div></div>
  </div>
  ${r.divertedCount === 0 ? '<div class="notice">Nothing diverted yet. Run the lottery (Organizer) and mark pickups (Intake desk), or hand items to partners.</div>' : ''}
  ${r.byDestination.length ? `<section class="card scroll">
    <h3>Where it went</h3>
    <table><thead><tr><th>Destination</th><th class="num">Items</th><th class="num">lb (low–high)</th></tr></thead>
    <tbody>${r.byDestination.map((d) => `<tr><td>${d.key === 'students' ? 'Incoming students (lottery + pickup)' : esc(partnerName(d.key))}</td><td class="num">${d.count}</td><td class="num">${n0(d.low)}–${n0(d.high)}</td></tr>`).join('')}</tbody></table>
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
    <p class="muted">${n0(r.noFactorLbs)} lb (best estimate) are diverted items with no WARM v16 material (textiles, small appliances, mixed-material furniture). They count toward pounds but get no CO₂e claim.</p>
  </section>
  <section class="card">
    <h3>Method & sources</h3>
    <ul class="muted">
      <li>Avoided CO₂e per short ton = WARM landfilling factor − WARM source-reduction factor (reuse replaces buying new; baseline is the dumpster). Source reduction assumes one-for-one displacement of a new purchase, so treat CO₂e as an upper bound.</li>
      <li>Calibrated categories (2+ intake scale readings): k × mean ± 2 × sd × √k, clamped to k × the per-item bounds (table range widened by any reading outside it). Uncalibrated: k × table low … k × table high.</li>
      <li>Factors: ${Object.entries(WARM).map(([k, f]) => `${esc(f.label)} ${n2(avoidedPerShortTon(k))}`).join(' · ')} (t CO₂e per short ton). <a href="${WARM_SOURCE_URL}" target="_blank" rel="noopener">EPA WARM v16 documentation</a>.</li>
      <li>Demo hall data is simulated. Scale readings in the demo are simulated values inside the table range.</li>
    </ul>
    <div class="actions"><button class="btn ghost" data-act="reportcsv">Download report CSV</button></div>
  </section>`;
}

function viewWhy() {
  const Y = '<span class="yes">✓</span>', N = '<span class="no">—</span>';
  const rows = [
    ['Move-out pledge with photo + category', Y, Y, Y],
    ['Incoming students reserve items', Y, Y, N],
    ['Allocation rule', 'Seeded lottery, serpentine rounds, public seed', 'First-come-first-served, max 5', 'Routes to orgs'],
    ['Pickup time slots with capacity', Y, N, N],
    ['Diverted pounds', 'Interval, calibrated by scale readings', N, N],
    ['CO₂e', 'EPA WARM v16, per material, cited', N, N],
    ['Storage overflow warning (cu ft)', Y, N, N],
    ['QR labels, scanned with any phone camera', Y, N, N],
    ['Partner rules: category, condition, capacity', Y, N, 'Category rules per org'],
    ['Works offline at the intake desk', 'PWA, local-first', N, N],
    ['Needs a cloud AI API key', N, N, 'Gemini'],
  ];
  return `
  <section class="card accent">
    <h2>What's different</h2>
    <p class="muted">Campus move-out programs already move hundreds of thousands of pounds (University of Arizona, spring 2026: ~421,000 lb; UW SCRAM 2025: 59,718 lb).
    Reports describe the same pain: storage overflowing, weights estimated from pallet averages, and a gap between move-out in May and move-in in August.
    Existing apps cover one slice. Move-Out Relay is the organizer's whole chain.</p>
  </section>
  <section class="card scroll">
    <table class="cmp">
      <thead><tr><th></th><th>Move-Out Relay</th><th>dorm-reuse (mockup)</th><th>MoveGood</th></tr></thead>
      <tbody>${rows.map((r) => `<tr>${r.map((c, k) => `<td>${k === 1 && c !== Y && c !== N ? `<b>${c}</b>` : c}</td>`).join('')}</tr>`).join('')}</tbody>
    </table>
    <p class="muted">Compared with public repos: github.com/jej41837/dorm-reuse and github.com/im-pita/move-good, as described in their READMEs (Nov 2026).</p>
  </section>`;
}

function viewLabels() {
  const open = state.items.filter((i) => i.status === 'listed' || i.status === 'received');
  return `
  <section class="card noprint">
    <h2>QR labels (${open.length})</h2>
    <p class="muted">Labels for items not yet claimed or routed. Each QR opens this app's intake desk on that item; it works with the phone's built-in camera, no app install. Print on plain paper and tape on.</p>
    <div class="actions"><button class="btn" data-act="print">Print</button><button class="btn ghost" data-tab="organizer">Back to Organizer</button></div>
  </section>
  <div class="labels">${open.map((i) => `<div class="label">${qr(i.id, 2)}<div><div class="code">${esc(i.id)}</div><div>${esc(catName(i.categoryId))}</div><div class="muted">${esc(i.dropPoint)}</div></div></div>`).join('')}</div>`;
}

const VIEWS = { moveout: viewMoveout, intake: viewIntake, movein: viewMovein, organizer: viewOrganizer, impact: viewImpact, why: viewWhy, labels: viewLabels };

function render() {
  $('#tabs').innerHTML = TABS.map(([k, l]) => `<button role="tab" data-tab="${k}" aria-selected="${k === ui.tab || (ui.tab === 'labels' && k === 'organizer')}">${l}</button>`).join('');
  $('#view').innerHTML = VIEWS[ui.tab]();
  const net = $('#net');
  net.textContent = navigator.onLine ? 'Online · saved on device' : 'Offline · saved on device';
  net.classList.toggle('off', !navigator.onLine);
  const cat = $('#cat');
  if (cat) {
    const hint = () => {
      const c = byId(cat.value);
      const m = categoryModel(c.id, state.weighings);
      $('#catHint').textContent = `Typical weight ${c.lbsLow}–${c.lbsHigh} lb${m.method === 'calibrated' ? ` (measured avg ${n2(m.mean)} lb)` : ''} · ${c.material ? `CO₂e counted as ${WARM[c.material].label}` : 'pounds counted, no WARM CO₂e factor'}`;
    };
    cat.addEventListener('change', hint);
    hint();
  }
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

// ---------- events ----------
document.addEventListener('click', async (e) => {
  const tab = e.target.closest('[data-tab]');
  if (tab) { ui.tab = tab.dataset.tab; history.replaceState(null, '', `#${ui.tab}`); render(); $('#view').focus(); return; }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const { act, id, to } = b.dataset;
  const st = ui.student;
  switch (act) {
    case 'status': return commit((s) => setStatus(s, id, to), `${id} → ${to}`);
    case 'partner': return commit((s) => sendToPartner(s, id, b.dataset.pid), `${id} → ${partnerName(b.dataset.pid)}`);
    case 'rmpartner': return commit((s) => removePartner(s, id), 'Partner removed');
    case 'route': {
      if (!confirm('Send every unreserved item still in storage to the first partner that accepts it?')) return;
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
    case 'csv': return download('items.csv', csv([['code', 'category', 'condition', 'status', 'drop_point', 'reserved_for', 'scale_lb'],
      ...state.items.map((i) => [i.id, catName(i.categoryId), i.condition, i.status, i.dropPoint, i.reservedFor ? studentName(i.reservedFor) : '', state.weighings.find((w) => w.itemId === i.id)?.lbs ?? ''])]), 'text/csv');
    case 'reportcsv': {
      const r = impactReport(state.items, state.weighings);
      return download('impact-report.csv', csv([['category', 'items', 'weight_basis', 'scale_readings', 'lb_low', 'lb_mid', 'lb_high', 'warm_material', 'tco2e_per_short_ton', 'tco2e_low', 'tco2e_mid', 'tco2e_high', 'source'],
        ...r.rows.map((x) => [x.name, x.count, x.method, x.samples, n2(x.low), n2(x.mid), n2(x.high), x.material || '', x.co2?.factor ?? '', x.co2 ? n2(x.co2.low) : '', x.co2 ? n2(x.co2.mid) : '', x.co2 ? n2(x.co2.high) : '', x.co2?.ref || 'no WARM v16 material']),
        ['TOTAL', r.divertedCount, '', '', r.lbs.low, r.lbs.mid, r.lbs.high, '', '', r.co2e.low, r.co2e.mid, r.co2e.high, 'EPA WARM v16 (Dec 2023)']]), 'text/csv');
    }
    case 'demo': if (confirm('Replace current data with the simulated 300-resident demo hall?')) commit(() => demoState(), 'Demo loaded'); return;
    case 'reset': if (confirm('Erase all data on this device and start empty?')) commit(() => emptyState(), 'Started empty'); return;
  }
});

document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.id === 'flt') { ui.filter = t.value; render(); }
  if (t.id === 'who') { ui.student = t.value; render(); }
  if (t.id === 'catf') { ui.cat = t.value; render(); }
  if (t.id === 'imp' && t.files[0]) {
    try {
      const s = JSON.parse(await t.files[0].text());
      if (s.schema !== SCHEMA || !Array.isArray(s.items)) throw new Error('Not a Move-Out Relay export');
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
});

document.addEventListener('submit', async (e) => {
  if (e.target.id === 'addpartner') {
    e.preventDefault();
    const f = new FormData(e.target);
    return commit((s) => addPartner(s, { name: f.get('name'), accepts: f.getAll('accepts'), minCondition: f.get('minCondition'), capacity: f.get('capacity') }), 'Partner added');
  }
  if (e.target.id !== 'pledge') return;
  e.preventDefault();
  const f = new FormData(e.target);
  const photo = await downscale(f.get('photo')?.size ? f.get('photo') : null);
  commit((s) => {
    const n = addItem(s, { categoryId: f.get('categoryId'), condition: f.get('condition'), donor: f.get('donor'), dropPoint: f.get('dropPoint'), photo });
    ui.lastCode = n.items.at(-1).id;
    return n;
  }, 'Pledged — write the code on the item');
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
