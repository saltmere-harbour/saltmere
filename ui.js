// Saltmere's screens. Holds no rules about the plan or diary: core.js decides, this file shows and asks core to save.
// Stored text only ever reaches the page as text nodes, never as markup.

// ---------------------------------------------------------------- small tools
const $ = id => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter(x => x != null && x !== false));
  return el;
}
function s(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  el.append(...kids.flat(9).filter(Boolean));
  return el;
}
const ICONS = {
  today: 'M6 21V9l6-5 6 5v12zM10 12h4v4h-4zM12 12v4M10 14h4',
  plan: 'M3 15h18l-3 5H6zM12 15V3M12 5l6 7h-6',
  keep: 'M9 21l1-12h4l1 12zM9 9h6M10 9V6h4v3M10 6l2-2 2 2M4 5l3 1M20 5l-3 1M6 21h12',
  undo: 'M8 5L4 9l4 4M4 9h10a5.5 5.5 0 010 11H9',
  back: 'M15 5l-7 7 7 7', on: 'M9 5l7 7-7 7',
  share: 'M12 15V3M8 7l4-4 4 4M7 11H5v10h14V11h-2',
  pin: 'M9 3h6l-1 7 3 3H7l3-3zM12 13v8',
};
const icon = (name, cls = '') => s('svg', { class: 'icon ' + cls, viewBox: '0 0 24 24', 'aria-hidden': 'true' }, s('path', { d: ICONS[name] }));

// ---------------------------------------------------------------- days and times
const noon = day => new Date(day + 'T12:00:00');
const pad = n => String(n).padStart(2, '0');
const toDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const shift = (day, n) => { const d = noon(day); d.setDate(d.getDate() + n); return toDay(d); };
const daysBetween = (a, b) => Math.round((noon(b) - noon(a)) / 864e5);
const say = (day, opts) => noon(day).toLocaleDateString(undefined, opts);
const longDay = day => say(day, { weekday: 'long', day: 'numeric', month: 'long' });
const shortDate = day => say(day, { day: 'numeric', month: 'long', year: day.slice(0, 4) === core.today().slice(0, 4) ? undefined : 'numeric' });
const mins = t => +t.slice(0, 2) * 60 + +t.slice(3, 5);
const clock = m => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
const showTime = t => new Date(2000, 0, 1, +t.slice(0, 2), +t.slice(3, 5)).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const nowMins = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const endOf = x => x.time && x.mins ? clock(mins(x.time) + x.mins) : null;
const span = d => d.time && d.end ? (mins(d.end) - mins(d.time) + 1440) % 1440 || null : null;
const count = (n, one, many = one + 's') => `${n === 1 ? 'one' : n === 0 ? 'no' : n.toLocaleString()} ${n === 1 ? one : many}`;
const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
const stop = t => /[.!?…]$/.test(t) ? t : t + '.'; // some clocks already end in “p.m.”
const PHONE = /iPhone|Android.*Mobile/.test(navigator.userAgent) ? 'phone' : 'device';
const WEEK = (() => {
  let first = 0;
  try { const l = new Intl.Locale(navigator.language); first = (l.getWeekInfo?.() ?? l.weekInfo)?.firstDay % 7 || 0; } catch { /* Sunday */ }
  return Array.from({ length: 7 }, (_, i) => {
    const d = (first + i) % 7, date = new Date(2023, 0, 1 + d, 12); // 1 January 2023 was a Sunday
    return { d, long: date.toLocaleDateString(undefined, { weekday: 'long' }), short: date.toLocaleDateString(undefined, { weekday: 'short' }) };
  });
})();

// ---------------------------------------------------------------- the view across the water
// Decoration that carries facts already written beside it, so it is hidden from VoiceOver.
function scene(kind, data = {}) {
  const w = Math.max(280, document.documentElement.clientWidth), H = w >= 700 ? 190 : 134, sea = H - 30;
  const ridge = (base, amp, step, off) => {
    let d = `M0 ${H}`;
    for (let x = 0; x <= w + 20; x += 20) d += `L${x} ${(base - amp * (Math.sin((x + off) / step) + .5 * Math.sin((x + off) / step * 2.3))).toFixed(1)}`;
    return s('path', { d: d + `L${w + 20} ${H}Z` });
  };
  const far = ridge(sea - 34, 11, 74, 40), near = ridge(sea - 14, 8, 58, 190);
  far.setAttribute('class', 'hill-1 '); near.setAttribute('class', 'hill-2');
  const fog = s('defs', {}, s('linearGradient', { id: 'fog-' + kind, x1: 0, x2: 0, y1: 0, y2: 1 },
    s('stop', { offset: 0, class: 'fog', 'stop-opacity': 0 }), s('stop', { offset: .6, class: 'fog', 'stop-opacity': .85 }), s('stop', { offset: 1, class: 'fog', 'stop-opacity': 0 })));
  fog.append(s('radialGradient', { id: 'glow-' + kind }, s('stop', { offset: .1, class: 'warm', 'stop-opacity': .75 }), s('stop', { offset: 1, class: 'warm', 'stop-opacity': 0 })));
  const glow = (cx, cy, r) => s('circle', { cx, cy, r, fill: `url(#glow-${kind})` });
  const bank = (y, hgt) => s('rect', { class: 'drift', x: -40, y, width: w + 80, height: hgt, fill: `url(#fog-${kind})` });
  const water = s('rect', { class: 'water', x: 0, y: sea, width: w, height: 40 });
  const shine = (x, wide) => [3, 9, 15].map((dy, i) => s('rect', { class: 'shine', x: x - wide / 2 + i * 1.5, y: sea + dy, width: wide - i * 3, height: 2.5, rx: 1 }));
  const art = kind === 'keep' ? lighthouse() : kind === 'plan' ? boats() : village();
  return s('svg', { class: 'scene', viewBox: `0 0 ${w} ${H}`, 'aria-hidden': 'true', focusable: 'false' }, fog, far, bank(sea - 62, 50), near, bank(sea - 38, 34), water, art);

  // One window for each thing in the day. Lit: now or next. Pale: done. Boarded: skipped.
  function village() {
    const items = (data.items ?? []).slice(0, 16), n = Math.min(8, Math.max(5, items.length)), span = Math.min(w - 20, 600), cell = span / n, x0 = (w - span) / 2;
    const tall = [40, 52, 44, 60, 42, 54, 47, 57], big = H > 160 ? 1.25 : 1, out = [];
    for (let i = 0; i < n; i++) {
      const own = items.filter((_, k) => k % n === i), hgt = tall[i % 8] * big, wide = cell - (i % 3 === 1 ? 7 : 2), x = x0 + i * cell + (cell - wide) / 2, top = sea - hgt, mid = x + wide / 2, peak = 15 + (i % 3) * 4;
      if (own.some(o => o.lit)) out.push(s('path', { class: 'smoke drift', d: `M${mid + wide * .27} ${top - 14}q-6 -8 2 -14t0 -14` }));
      if (i % 2) out.push(s('rect', { class: 'roof', x: mid + wide * .2, y: top - peak + 1, width: 7, height: 16 }));
      out.push(s('rect', { class: 'wall-' + i % 3, x, y: top, width: wide, height: hgt }));
      out.push(s('path', { class: 'roof', d: `M${x - 3} ${top + 2}L${mid} ${top - peak}L${x + wide + 3} ${top + 2}Z` }));
      own.forEach((o, k) => {
        const pw = own.length > 1 ? 10 : 14, wx = own.length > 1 ? mid + (k ? 4 : -4 - pw) : mid - pw / 2, wy = top + 10, ph = 17;
        if (o.lit) out.push(glow(wx + pw / 2, wy + ph / 2, 30), shine(wx + pw / 2, 18));
        out.push(s('rect', { class: o.lit ? 'pane-lit' : o.state === 'skipped' ? 'pane-shut' : o.state === 'planned' ? 'pane' : 'pane-done', x: wx, y: wy, width: pw, height: ph }));
        out.push(o.state === 'skipped' ? s('path', { class: 'board', d: `M${wx} ${wy + 4}h${pw}M${wx} ${wy + 9}h${pw}M${wx} ${wy + 14}h${pw}` })
          : s('path', { class: 'bars', d: `M${wx + pw / 2} ${wy}v${ph}M${wx} ${wy + ph / 2}h${pw}` }));
      });
    }
    out.push(s('rect', { class: 'roof', x: x0 - 14, y: sea - 2, width: span + 28, height: 5 }));
    return out;
  }
  // Seven boats, one a day. A fuller day carries more sail. Today's has its lamp lit.
  function boats() {
    const span = Math.min(w - 24, 600), cell = span / 7, x0 = (w - span) / 2, most = Math.max(1, ...data.loads);
    return data.loads.map((load, i) => {
      const x = x0 + cell * (i + .5), y = sea + 6 + (i % 2) * 5, half = cell * .38, sail = load ? 16 + 40 * load / most : 0;
      return [
        s('path', { class: 'line', d: `M${x} ${y}V${y - 66}` }),
        load > 0 && s('path', { class: 'pane-done', d: `M${x + 2} ${y - 6 - sail}L${x + 2 + half * .8} ${y - 7}H${x + 2}Z` }),
        i === data.today && [glow(x, y - 66, 20), s('circle', { class: 'lamp', cx: x, cy: y - 66, r: 4.5 }), s('rect', { class: 'shine', x: x - 7, y: y + 11, width: 14, height: 2.5, rx: 1 })],
        s('path', { class: 'wall-' + (i % 2), d: `M${x - half} ${y - 5}H${x + half}L${x + half * .68} ${y + 6}H${x - half * .7}Z` }),
      ];
    });
  }
  // Lit while there is a fresh backup, dark when one is due.
  function lighthouse() {
    const x = Math.min(w - 74, w / 2 + 190), top = sea - 88;
    return [
      s('path', { class: 'roof', d: `M${x - 78} ${sea + 4}Q${x - 40} ${sea - 22} ${x} ${sea - 20}T${x + 60} ${sea - 9}L${w} ${sea - 4}V${sea + 4}Z` }),
      data.lit && s('path', { class: 'glow', d: `M${x} ${top + 7}L0 ${top - 24}V${top + 44}Z` }),
      s('path', { class: 'pane-done', d: `M${x - 10} ${top + 16}H${x + 10}L${x + 15} ${sea - 18}H${x - 15}Z` }),
      s('path', { class: 'wall-0', d: `M${x - 11.6} ${top + 32}h23.2l1.2 14h-25.6z` }),
      s('rect', { class: data.lit ? 'lamp' : 'pane', x: x - 7, y: top, width: 14, height: 14 }),
      s('path', { class: 'roof', d: `M${x - 11} ${top + 1}L${x} ${top - 11}L${x + 11} ${top + 1}ZM${x - 13} ${top + 13}h26v4h-26z` }),
      data.lit && shine(x - 60, 40),
    ];
  }
}
function sky(id, title, lead, art) {
  return h('header', { class: 'sky' }, h('div', { class: 'sky-words' }, h('h1', { id }, title), h('p', { class: 'lead' }, lead)), art);
}
const page = (...kids) => h('div', { class: 'page' }, h('div', { class: 'leaf' }, ...kids));

// ---------------------------------------------------------------- state
let core;
const screens = {};                        // name -> section element
const drafts = new Map();                  // typed text, kept until it is saved or put away
const open = { today: null, plan: null, keep: null };
let screen = 'today', viewDay = null, mode = {}, gapDays = 0, update = null, asked = false, busy = false, sampleOn = false;
const draft = (key, start) => { if (!drafts.has(key)) drafts.set(key, start()); return drafts.get(key); };

let saidTimer, armed = null; // armed: the older action that a second tap on Undo would take back
function hush() { clearTimeout(saidTimer); armed = null; $('said').replaceChildren(); }
function tell(text, action) {
  hush();
  $('said').replaceChildren(h('p', {}, h('span', {}, text), action && link(action.label, action.act)));
  saidTimer = setTimeout(hush, action || text.length > 70 ? 12000 : 6000);
}
function reason(e) {
  if (e?.name === 'QuotaExceededError') return 'The phone is out of room.';
  if (!e?.message || e instanceof DOMException || e instanceof TypeError || e instanceof ReferenceError) return 'The phone wouldn’t save it. Close Saltmere, open it again, then try once more.';
  return e.message;
}
// Runs one save. On failure the message lands beside the button and nothing typed is touched.
async function save(errBox, work, said) {
  if (busy) return false;
  busy = true;
  errBox?.replaceChildren();
  try {
    const result = await work();
    if (said) tell(said);
    if (!asked) { asked = true; Promise.resolve(core.requestPersistence()).catch(() => {}); }
    return result ?? true;
  } catch (e) {
    const why = reason(e), text = /not saved/i.test(why) ? why : `Not saved. ${why}`;
    if (errBox?.isConnected) { errBox.replaceChildren(text); errBox.scrollIntoView({ block: 'nearest' }); } else tell(text);
    return false;
  } finally { busy = false; }
}

// ---------------------------------------------------------------- form pieces
let ids = 0;
function field(label, d, key, attrs = {}) {
  const id = 'f' + ++ids;
  const input = h('input', { id, type: 'text', autocomplete: 'off', 'data-k': attrs['data-k'] ?? `field:${key}`, ...attrs, value: d[key] ?? '', oninput: e => { d[key] = e.target.value; e.target.removeAttribute('aria-invalid'); } });
  return h('div', { class: 'field' }, h('label', { for: id }, label), input);
}
const btn = (label, onclick, props = {}) => h('button', { type: 'button', ...props, class: 'btn ' + (props.class ?? ''), onclick }, label);
const link = (label, onclick, props = {}) => h('button', { type: 'button', class: 'link', ...props, onclick }, label);
const errBox = () => h('p', { class: 'err', role: 'alert' });
function form(onsubmit, ...kids) {
  const err = errBox();
  return h('form', { novalidate: true, onsubmit: e => { e.preventDefault(); onsubmit(err, e.currentTarget); } }, ...kids.map(k => k === 'err' ? err : k));
}
function need(formEl, err, key, text) {
  const input = formEl.querySelector(`[data-k="field:${key}"]`);
  input.setAttribute('aria-invalid', 'true'); err.replaceChildren(text); input.focus();
}

// ---------------------------------------------------------------- drawing
const draw = { today: drawToday, plan: drawPlan, keep: drawKeep };
let turn = 0, wanted = {}; // where focus and scroll should land, kept if a second redraw overtakes the first
async function render({ focus, top, name = screen } = {}) {
  if (focus || top) wanted = { focus, top };
  const mine = ++turn, box = screens[name];
  let kids;
  try { kids = await draw[name](); }
  catch (e) { kids = [sky('h-' + name, 'The page is stuck', 'The diary didn’t open just now. Nothing has been lost.', scene('today')), page(h('p', { class: 'after-list' }, btn('Try again', () => location.reload())))]; console.error(e); }
  if (mine !== turn) return;
  ({ focus, top } = wanted); wanted = {};
  const had = focus ?? (box.contains(document.activeElement) ? document.activeElement.dataset.k : null);
  box.replaceChildren(...kids);
  for (const [n, el] of Object.entries(screens)) el.hidden = n !== name;
  for (const b of $('nav').children) b.dataset.go === name ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  document.title = `${box.querySelector('h1').textContent} – Saltmere`;
  if (top) scrollTo(0, 0);
  if (had) [...box.querySelectorAll('[data-k]')].find(e => e.dataset.k === had)?.focus({ preventScroll: !focus });
}
// Redraws that nobody asked for wait while something is being typed.
let soon;
function refresh() {
  clearTimeout(soon);
  soon = setTimeout(() => {
    if (busy || (screen === 'keep' && open.keep) || document.activeElement?.matches('input')) return;
    render();
  }, 60);
}
function go(name) { screen = name; if (name === 'today') viewDay = null; render({ top: true }); }

// ---------------------------------------------------------------- Today
const keyOf = (day, x) => `${day}:${x.planId ?? x.factId}`;

function place(items, day, offset) { // where each item sits against the clock, in minutes from today's midnight
  return items.map(x => {
    const start = x.time ? mins(x.time) + offset * 1440 : null;
    return { ...x, day, start, end: start == null ? null : start + (x.mins ?? 0) };
  });
}
function findLit(items, now) {
  const live = items.filter(x => x.start != null && x.state !== 'skipped');
  const current = live.filter(x => x.start <= now && now < x.end).pop() ?? null;
  const next = live.find(x => x.start > now && x.state !== 'confirmed') ?? null;
  return { current, next };
}
const at = x => `${x.title} at ${showTime(x.time)}`;

function todayLead(all, now, today) {
  const { current, next } = findLit(all, now), todays = all.filter(x => x.day === today);
  const after = next && stop(next.day === today ? at(next) : `${next.title} tomorrow at ${showTime(next.time)}`);
  if (current) return `${stop(`${current.title} until ${showTime(endOf(current))}`)}${after ? ` Then ${after}` : ''}`;
  if (next?.day === today) return `Next, ${after}`;
  if (next) return `${todays.length ? 'That’s the day.' : 'Nothing on today.'} ${after}`;
  return todays.length ? 'That’s everything for today.' : null;
}

function dayLead(items, day, today) {
  if (!items.length) return day < today ? 'Nothing was written down.' : 'Nothing on this day yet.';
  if (day > today) { const first = items.find(x => x.time && x.state !== 'skipped'); return `${cap(count(items.length, 'thing'))} ahead.${first ? ` ${stop(`It starts with ${at(first)}`)}` : ''}`; }
  const skipped = items.filter(x => x.state === 'skipped').length, guessed = items.filter(x => x.state === 'assumed').length, was = items.length - skipped;
  return `${was ? cap(count(was, 'thing')) + ' happened' : 'Nothing happened'}${skipped ? `, ${count(skipped, 'was', 'were')} skipped` : ''}.${guessed ? ` ${cap(guessed === was ? (was === 1 ? 'it’s' : 'all of it is') : count(guessed, 'is', 'are'))} assumed.` : ''}`;
}

async function drawToday() {
  const today = core.today(), day = viewDay ?? today, isToday = day === today, now = nowMins();
  const [yesterday, items, tomorrow, status, plan, sample] = await Promise.all([
    isToday ? core.day(shift(day, -1)) : [], core.day(day), isToday ? core.day(shift(day, 1)) : [], core.status(), core.plan.list(), core.settings.get('sample', false)]);
  sampleOn = !!sample;
  const here = place(items, day, 0), before = place(yesterday, shift(day, -1), -1), all = [...before, ...here, ...place(tomorrow, shift(day, 1), 1)];
  const { current, next } = isToday ? findLit(all, now) : {};
  const lit = current ?? next;
  const mark = x => x === current ? 'now' : x === next ? 'next' : '';
  const empty = !plan.length && !status.facts && !sampleOn;
  const lead = isToday ? todayLead(all, now, today) ?? (empty ? 'The book is open and nothing’s in it yet.' : 'Nothing on today.') : dayLead(items, day, today);

  const notes = [];
  if (update) notes.push(h('li', {}, h('span', {}, 'Update ready.'), link('Switch to it', useUpdate, { 'data-k': 'update' })));
  if (isToday && gapDays > 3) notes.push(h('li', {}, h('span', {}, `${cap(count(gapDays, 'day'))} away. The plan is taken as having happened, and there’s nothing to catch up on.`)));
  if (isToday && status.backupDue) notes.push(h('li', {}, h('span', {}, status.lastBackupAt ? `Last backup was ${ago(status.lastBackupAt)}.` : 'Nothing is backed up yet.'), link('Make a backup', () => { open.keep = 'backup'; go('keep'); }, { 'data-k': 'due' })));
  if (isToday && sampleOn) notes.push(h('li', {}, h('span', {}, 'This is a made-up week.'), link('Clear it', () => { open.keep = 'sample'; go('keep'); }, { 'data-k': 'to-sample' })));

  const step = n => { const d = shift(day, n); return h('button', { type: 'button', 'data-k': 'step' + n, 'aria-label': `${n < 0 ? 'Back' : 'On'} to ${longDay(d)}`, onclick: () => { viewDay = d === core.today() ? null : d; open.today = null; render({ focus: 'step' + n }); } }, n < 0 && icon('back'), say(d, { weekday: 'short' }), n > 0 && icon('on')); };
  const where = { [-1]: 'Yesterday', 0: 'Today', 1: 'Tomorrow' }[daysBetween(today, day)];

  return [
    sky('h-today', longDay(day), lead, scene('today', { items: here.map(x => ({ state: x.state, lit: x === lit })) })),
    page(
      notes.length > 0 && h('ul', { class: 'notes' }, notes),
      h('div', { class: 'days' }, step(-1), isToday ? h('h2', {}, 'Today') : h('div', {}, h('h2', { class: where ? '' : 'vh' }, where ?? longDay(day)), !where && link('Back to today', () => { viewDay = null; open.today = null; render({ focus: 'step-1' }); })), step(1)),
      here.length > 0 && h('ul', { class: 'list' }, here.map(x => row(x, mark(x), now, isToday))),
      isToday && empty && emptyStart(),
      !here.length && !empty && h('p', { class: 'quiet' }, 'A clear page.'),
      !(isToday && empty && open.today !== 'add') && h('div', { class: 'after-list' }, open.today === 'add' ? addForm(day) : btn('Add something', () => { open.today = 'add'; render({ focus: 'field:title' }); }, { 'data-k': 'add' })),
      isToday && [...yesterday, ...items].some(x => x.state === 'assumed') && h('p', { class: 'quiet' }, 'Assumed things count as done. Tap one to put it right.'),
      before.length > 0 && [h('h2', { class: 'after' }, 'Yesterday'), h('ul', { class: 'list' }, before.map(x => row(x, mark(x), now, true)))],
    ),
  ];
}

function emptyStart() {
  return h('div', { class: 'stack after-list' },
    btn('Write the week’s plan', () => { screen = 'plan'; open.plan = 'new'; render({ top: true, focus: 'field:title' }); }, { class: 'main' }),
    btn('Add one thing to today', () => { open.today = 'add'; render({ focus: 'field:title' }); }),
    btn('Look around with a made-up week', e => save(null, () => core.loadSample(), 'A made-up week is in. Clear it whenever you like.').then(ok => ok && render({ top: true }))));
}

function marker(state, lit) {
  const c = { cx: 12, cy: 12 };
  return s('svg', { class: 'mark', viewBox: '0 0 24 24', 'aria-hidden': 'true' },
    lit ? [s('rect', { class: 'flame', x: 5.5, y: 4, width: 13, height: 16 }), s('path', { class: 'frame', d: 'M12 4v16M5.5 12h13M3.5 20.5h17' })]
      : state === 'skipped' ? [s('circle', { ...c, r: 7 }), s('path', { d: 'M9 9l6 6M15 9l-6 6' })]
      : state === 'assumed' ? [s('circle', { ...c, r: 6 }), s('path', { class: 'half', d: 'M12 6a6 6 0 010 12z' })]
      : s('circle', { ...c, r: 6, class: state === 'planned' ? '' : 'full' }));
}

function row(x, lit, now, nearToday) {
  const key = keyOf(x.day, x), isOpen = open.today === key, end = endOf(x);
  const words = [];
  if (lit === 'now') words.push(`now, until ${showTime(end)}`);
  else if (lit === 'next') words.push('next');
  if (x.state !== 'planned' && !(lit === 'now' && x.state === 'assumed')) words.push({ assumed: 'assumed', confirmed: 'happened', skipped: 'skipped', changed: 'changed' }[x.state]);
  if (x.pinned) words.push('pinned');
  if (!lit && end && x.state === 'planned') words.unshift(`until ${showTime(end)}`);
  const over = x.state === 'skipped' || (!lit && (x.state !== 'planned' || (nearToday && x.end != null && x.end <= now)));
  return h('li', { class: `item ${lit} ${over ? 'past' : ''} ${x.state === 'skipped' ? 'skipped' : ''}` },
    h('button', { type: 'button', class: 'row', 'data-k': key, 'aria-expanded': String(isOpen), onclick: () => { open.today = isOpen ? null : key; mode = {}; render({ focus: key }); } },
      marker(x.state, lit),
      h('span', { class: 'words' }, h('span', { class: 'time' }, x.time ? showTime(x.time) : 'Any time'), ' ',
        h('span', { class: 'what' }, h('span', { class: 'title' }, x.title), ' ', h('span', { class: 'meta' }, cap(words.join(', '))), x.note && [' ', h('span', { class: 'meta' }, x.note)]))),
    isOpen && itemPanel(x, key));
}

function itemPanel(x, key) {
  const today = core.today(), ahead = x.day > today || (x.day === today && x.start != null && x.start > nowMins()), err = errBox();
  const write = changes => x.factId ? core.correct(x.factId, changes)
    : core.add({ planId: x.planId, day: x.day, time: x.time, title: x.title, by: 'player', ...changes, data: { mins: x.mins, ...changes.data } });
  const settle = async (changes, said, box) => {
    const fact = await save(box, () => write(changes), said);
    if (fact) { drafts.delete(key); open.today = null; mode = {}; render({ focus: keyOf(x.day, { planId: x.planId, factId: fact.id }) }); }
  };
  if (mode.change) {
    const d = draft(key, () => ({ title: x.title, time: x.time ?? '', end: endOf(x) ?? '', note: x.note ?? '' }));
    const until = field('Until', d, 'end', { type: 'time' }), when = field('Time', d, 'time', { type: 'time' });
    let length = x.mins;
    until.addEventListener('input', () => { length = span(d); });
    when.addEventListener('input', () => { if (d.time && length) until.querySelector('input').value = d.end = clock(mins(d.time) + length); }); // same length unless told otherwise
    return h('div', { class: 'panel' }, form((box, f) => {
      if (!d.title.trim()) return need(f, box, 'title', 'It needs a name.');
      if (d.end && !d.time) return need(f, box, 'time', 'It needs a start as well as an end.');
      settle({ kind: ahead ? 'planned' : 'done', sure: 'confirmed', title: d.title.trim(), time: d.time || null, data: { note: d.note.trim(), mins: d.time ? span(d) : null } }, `${d.title.trim()} changed.`, box);
    },
      field('What', d, 'title', { maxlength: 120, enterkeyhint: 'done' }),
      h('div', { class: 'pair' }, when, until),
      field('Note', d, 'note', { maxlength: 300, enterkeyhint: 'done' }),
      x.planId && h('p', { class: 'quiet' }, `Only ${say(x.day, { weekday: 'long' })} changes. The plan stays as it is.`),
      'err',
      h('div', { class: 'choice' }, h('button', { class: 'btn main' }, 'Save'), btn('Never mind', () => { drafts.delete(key); mode = {}; open.today = null; render({ focus: key }); }))));
  }
  const pick = (label, state, act) => btn(label, act, { 'aria-pressed': String(x.state === state), 'data-k': `${key}:${state}` });
  return h('div', { class: 'panel' },
    h('div', { class: 'choice', role: 'group', 'aria-label': x.title },
      x.day <= today && pick('Happened', 'confirmed', () => settle({ kind: 'done', sure: 'confirmed' }, `${x.title} happened.`, err)),
      pick(ahead ? 'Skip' : 'Skipped', 'skipped', () => settle({ kind: 'skipped', sure: 'confirmed' }, `${x.title} skipped.`, err)),
      pick(ahead ? 'Change' : 'Changed', 'changed', () => { mode = { change: true }; render({ focus: 'field:time' }); })),
    err);
}

function addForm(day) {
  const key = 'add:' + day, d = draft(key, () => ({ title: '', time: '' })), today = core.today(), name = day === today ? 'today' : say(day, { weekday: 'long' });
  const shut = () => { drafts.delete(key); open.today = null; };
  return h('div', { class: 'panel wide' }, form(async (box, f) => {
    const title = d.title.trim(), time = d.time || null;
    if (!title) return need(f, box, 'title', 'It needs a name.');
    // What's already past is written in the diary. What's ahead is a one-off in the plan.
    const past = day < today || (day === today && time && mins(time) <= nowMins());
    const made = await save(box, () => past ? core.add({ kind: 'done', sure: 'confirmed', by: 'player', title, time, day })
      : core.plan.save({ title, time, mins: null, module: 'player', pinned: false, repeat: { type: 'once', day }, from: day, until: null }), `${title} added.`);
    if (made) { shut(); render({ focus: 'add' }); }
  },
    h('div', { class: 'pair' }, field(`Add to ${name}`, d, 'title', { maxlength: 120, enterkeyhint: 'done' }), field('Time, if it has one', d, 'time', { type: 'time' })),
    'err',
    h('div', { class: 'choice' }, h('button', { class: 'btn main' }, 'Add it'), btn('Never mind', () => { shut(); render({ focus: 'add' }); }))));
}

// ---------------------------------------------------------------- Plan
async function drawPlan() {
  const today = core.today(), all = (await core.plan.list()).filter(p => !(p.until && p.until < today) && !(p.repeat.type === 'once' && p.repeat.day < today));
  const byTime = (a, b) => (a.time ?? '99').localeCompare(b.time ?? '99') || a.title.localeCompare(b.title);
  const weekly = all.filter(p => p.repeat.type === 'weekly').sort(byTime), once = all.filter(p => p.repeat.type === 'once').sort((a, b) => a.repeat.day.localeCompare(b.repeat.day) || byTime(a, b));
  const loads = WEEK.map(({ d }) => weekly.filter(p => p.repeat.days.includes(d)).length), most = Math.max(...loads), least = Math.min(...loads);
  const full = WEEK.filter((_, i) => loads[i] === most), light = WEEK.filter((_, i) => loads[i] === least);
  const lead = !weekly.length ? 'Nothing repeats yet. Put in what a usual week holds, and the days fill themselves.'
    : most === least ? `${cap(count(most, 'thing'))} every day, and no day heavier than another.`
    : `${full.length === 1 ? `${full[0].long} is the fullest day, with ${count(most, 'thing')}.` : `The fullest days hold ${count(most, 'thing')}.`}${light.length === 1 ? ` ${light[0].long} is the lightest.` : light.length === 2 ? ` ${light[0].long} and ${light[1].long} are the lightest.` : ''}`;
  const add = open.plan === 'new' ? planForm(null) : btn('Add to the plan', () => { open.plan = 'new'; render({ focus: 'field:title' }); }, { 'data-k': 'plan-add', class: weekly.length ? '' : 'main' });
  return [
    sky('h-plan', 'The usual week', lead, scene('plan', { loads, today: WEEK.findIndex(x => x.d === noon(today).getDay()) })),
    page(
      weekly.length > 0 && h('ul', { class: 'list week' }, weekly.map(planRow)),
      h('div', { class: 'after-list' }, add),
      once.length > 0 && [h('h2', { class: 'after' }, 'Just once'), h('ul', { class: 'list week' }, once.map(planRow))],
    ),
  ];
}
function planRow(p) {
  const key = 'plan:' + p.id, isOpen = open.plan === key, end = endOf(p), days = p.repeat.days ?? [];
  const when = p.time ? showTime(p.time) + (end ? ` to ${showTime(end)}` : '') : 'Any time';
  const names = WEEK.filter(x => days.includes(x.d)).map(x => x.long).join(', ');
  return h('li', { class: 'item' },
    h('button', { type: 'button', class: 'row', 'data-k': key, 'aria-expanded': String(isOpen), onclick: () => { open.plan = isOpen ? null : key; render({ focus: key }); } },
      h('span', { class: 'title' }, p.title), ' ',
      h('span', { class: 'meta' }, p.repeat.type === 'once' && `${cap(longDay(p.repeat.day))}, `, p.repeat.type === 'once' && !p.time ? 'any time' : when, p.pinned && [', ', icon('pin', 'pin'), 'pinned']),
      p.repeat.type === 'weekly' && [' ', h('span', { class: 'vh names' }, days.length === 7 ? 'Every day' : names),
        h('span', { class: 'strip', 'aria-hidden': 'true' }, WEEK.map(x => h('span', { class: days.includes(x.d) ? 'on' : '' }, x.short.slice(0, 3))))]),
    isOpen && planForm(p));
}
function planForm(p) {
  const key = p ? 'plan:' + p.id : 'plan:new', back = p ? key : 'plan-add', today = core.today();
  const d = draft(key, () => p ? { title: p.title, time: p.time ?? '', end: endOf(p) ?? '', type: p.repeat.type, days: [...p.repeat.days ?? []], day: p.repeat.day ?? today, pinned: !!p.pinned }
    : { title: '', time: '', end: '', type: 'weekly', days: [], day: today, pinned: false });
  const shut = () => { drafts.delete(key); open.plan = null; };
  const radio = (v, label) => h('label', {}, h('input', { type: 'radio', name: 'type' + key, checked: d.type === v, 'data-k': 'type:' + v, onchange: () => { d.type = v; weekly.hidden = v !== 'weekly'; once.hidden = v !== 'once'; } }), h('span', {}, label));
  const weekly = h('fieldset', { hidden: d.type !== 'weekly' }, h('legend', {}, 'On these days'), h('div', { class: 'seg' }, WEEK.map(x => h('label', {},
    h('input', { type: 'checkbox', 'aria-label': x.long, checked: d.days.includes(x.d), 'data-k': 'day:' + x.d, onchange: e => { d.days = e.target.checked ? [...d.days, x.d] : d.days.filter(y => y !== x.d); } }), h('span', { 'aria-hidden': 'true' }, x.short.slice(0, 2))))));
  const once = field('On', d, 'day', { type: 'date' });
  once.hidden = d.type !== 'once';
  return h('div', { class: 'panel wide' }, form(async (box, f) => {
    const title = d.title.trim();
    if (!title) return need(f, box, 'title', 'It needs a name.');
    if (d.type === 'weekly' && !d.days.length) { box.replaceChildren('Pick at least one day.'); return weekly.querySelector('input').focus(); }
    if (d.type === 'once' && !d.day) return need(f, box, 'day', 'It needs a date.');
    if (d.end && !d.time) return need(f, box, 'time', 'It needs a start as well as an end.');
    const repeat = d.type === 'once' ? { type: 'once', day: d.day } : { type: 'weekly', days: [...d.days].sort() };
    const from = d.type === 'once' ? d.day : p?.repeat.type === 'weekly' ? p.from : p && p.repeat.day > today ? p.repeat.day : today;
    const item = { ...(p ?? { module: 'player' }), from, until: d.type === 'weekly' ? p?.until ?? null : null, title, time: d.time || null, mins: span(d), pinned: d.pinned, repeat };
    if (!p && d.type === 'once' && d.day === today && d.time && mins(d.time) <= nowMins()) { // already begun: that is diary, not plan
      if (await save(box, () => core.add({ kind: 'done', sure: 'confirmed', by: 'player', day: today, title, time: d.time, data: { mins: span(d) } }), `${title} is in today’s diary.`)) { shut(); render({ focus: back }); }
      return;
    }
    const kept = await save(box, () => core.plan.save(item));
    if (!kept) return;
    shut();
    const first = d.type === 'weekly' ? await startsOn(kept.id ?? p?.id, item, from) : null;
    tell(`${title} ${p ? 'changed' : 'is in the plan'}${!first || first === today ? p ? ', from today on.' : '.' : `. ${startsText(first)}`}`);
    render({ focus: back });
  },
    field('What', d, 'title', { maxlength: 120, enterkeyhint: 'done' }),
    h('div', { class: 'pair' }, field('Starts', d, 'time', { type: 'time' }), field('Ends', d, 'end', { type: 'time' })),
    h('fieldset', {}, h('legend', { class: 'vh' }, 'How often'), h('div', { class: 'seg two' }, radio('weekly', 'Every week'), radio('once', 'Just once'))),
    weekly, once,
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: d.pinned, 'data-k': 'pinned', onchange: e => { d.pinned = e.target.checked; } }), h('span', {}, 'Pinned, so nothing moves it')),
    'err',
    h('div', { class: 'choice' }, h('button', { class: 'btn main' }, p ? 'Save' : 'Add it'), btn('Never mind', () => { shut(); render({ focus: back }); }),
      p && btn('Remove', async e => { const box = e.currentTarget.closest('form').querySelector('.err'); if (await save(box, () => core.plan.remove(p.id))) {
        shut();
        const still = (await core.day(today).catch(() => [])).some(x => x.planId === p.id);
        tell(`${p.title} is out of the plan. ${still ? 'Today and past days keep it.' : 'Past days keep it.'}`);
        render({ focus: 'plan-add' });
      } }, { class: 'bad' }))));
}

// The first day the saved item really shows, asked of core rather than worked out here.
async function startsOn(id, item, from) {
  const today = core.today(), start = from > today ? from : today;
  try {
    for (let n = 0; n < 8; n++) {
      const day = shift(start, n);
      if ((await core.day(day)).some(x => x.planId === id && x.title === item.title && x.time === item.time && x.mins === item.mins)) return day;
    }
  } catch { /* the item is saved; only the extra words are missing */ }
  return null;
}
function startsText(day) {
  const n = daysBetween(core.today(), day);
  return `Starts ${n === 1 ? 'tomorrow' : n < 7 ? say(day, { weekday: 'long' }) : n === 7 ? `next ${say(day, { weekday: 'long' })}` : longDay(day)}.`;
}

// ---------------------------------------------------------------- Safe keeping
function ago(iso) {
  const n = daysBetween(toDay(new Date(iso)), core.today());
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
}
async function drawKeep() {
  const [st, canUndo, sample, ready] = await Promise.all([core.status(), core.canUndoRestore(), core.settings.get('sample', false), offlineReady()]);
  sampleOn = !!sample;
  const lead = st.lastBackupAt ? `The last backup was ${ago(st.lastBackupAt)}.${st.backupDue ? ' Time for a new one.' : ''}`
    : st.facts || st.planItems ? `Nothing is backed up. If this ${PHONE} is lost, so is the ${st.facts ? 'diary' : 'plan'}.`
    : sampleOn ? 'Nothing to lose yet. Only the made-up week is here.' : 'Nothing to lose yet. A backup starts to matter once there’s something in the book.';
  const shut = key => { open.keep = null; render({ focus: key }); };
  const drawer = (key, title, meta, body) => h('li', {},
    h('button', { type: 'button', class: 'drawer', 'data-k': key, 'aria-expanded': String(open.keep === key), onclick: () => { open.keep = open.keep === key ? null : key; render({ focus: key }); } }, h('span', {}, h('span', { class: 'title' }, title), ' ', meta && h('span', { class: 'meta' }, meta)), icon('on')),
    open.keep === key && h('div', { class: 'panel wide stack' }, body(() => shut(key))));
  return [
    sky('h-keep', 'Safe keeping', lead, scene('keep', { lit: !!st.lastBackupAt && !st.backupDue })),
    page(
      update && h('ul', { class: 'notes' }, h('li', {}, h('span', {}, 'Update ready.'), link('Switch to it', useUpdate, { 'data-k': 'update' }))),
      h('div', { class: 'after-list' }, open.keep === 'backup' ? backupPanel(() => shut('backup')) : btn('Make a backup', () => { open.keep = 'backup'; render({ focus: 'field:one' }); }, { class: 'main', 'data-k': 'backup' })),
      h('ul', { class: 'drawers' },
        canUndo && h('li', {}, h('div', { class: 'panel wide stack after-list' }, h('p', {}, 'A backup was put back. The book it replaced is still kept.'), undoRestoreButton())),
        drawer('restore', 'Put a backup back', 'Nothing changes until you’ve seen what’s in it', restorePanel),
        drawer('promise', st.persisted ? `This ${PHONE} will keep the diary` : `This ${PHONE} hasn’t promised to keep the diary`, st.persisted ? 'It won’t clear it to make room' : 'A weekly backup covers that', shutIt => promisePanel(st.persisted, shutIt)),
        drawer('sample', sampleOn ? 'Clear the made-up week' : 'Try a made-up week', null, shutIt => samplePanel(st.facts || st.planItems, shutIt)),
        drawer('erase', 'Erase everything', null, erasePanel)),
      h('p', { class: 'quiet', id: 'signal' }, ready ? 'Ready with no signal.' : 'Not ready with no signal yet. Open it once with signal.'),
      h('p', { class: 'quiet' }, `${/^\d/.test(st.version) ? `Saltmere ${st.version}. ` : ''}Nothing you write here is sent anywhere.`)),
  ];
}
function undoRestoreButton() {
  const err = errBox();
  return [btn('Swap the two books back', async () => { if (await save(err, () => core.undoRestore(), 'Swapped. The other book is still kept too.')) { drafts.clear(); render({ focus: 'backup' }); } }), err];
}
function backupPanel(shut) {
  const box = h('div', { class: 'panel wide stack' }), d = { one: '', two: '' };
  const pw = (label, key) => field(label, d, key, { type: 'password', autocomplete: 'new-password', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false' });
  const first = pw('Password, 8 characters or more', 'one'), second = pw('The same again', 'two');
  const show = h('label', { class: 'check' }, h('input', { type: 'checkbox', onchange: e => box.querySelectorAll('.field input').forEach(i => { i.type = e.target.checked ? 'text' : 'password'; }) }), h('span', {}, 'Show it'));
  box.append(form(async (err, f) => {
    err.replaceChildren();
    if (d.one.length < 8) return need(f, err, 'one', 'The password needs 8 characters or more.');
    if (d.one !== d.two) return need(f, err, 'two', 'The two don’t match.');
    const go = f.querySelector('.main');
    go.setAttribute('aria-disabled', 'true'); go.textContent = 'Locking it up';
    const made = await save(err, () => core.backup(d.one));
    go.removeAttribute('aria-disabled'); go.textContent = 'Make it';
    if (made) ready(made);
  },
    h('p', {}, 'The file opens only with this password. A forgotten one can’t be recovered, by anyone.'),
    first, second, show, 'err',
    h('div', { class: 'choice' }, h('button', { class: 'btn main' }, 'Make it'), btn('Never mind', shut))));
  return box;

  function ready({ blob, filename }) {
    const file = new File([blob], filename, { type: 'application/octet-stream' });
    let canShare = false;
    try { canShare = !!navigator.canShare?.({ files: [file] }); } catch { /* download instead */ }
    const err = errBox(), send = btn(canShare ? 'Choose where it goes' : 'Download it', async () => {
      err.replaceChildren();
      if (canShare) {
        try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== 'AbortError') err.replaceChildren('The share sheet didn’t open. Tap again.'); return; }
      } else {
        const url = URL.createObjectURL(blob), a = h('a', { href: url, download: filename });
        a.click(); setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
      saved.disabled = false; send.classList.remove('main'); saved.classList.add('main');
    }, { class: 'main' });
    const saved = btn('It’s saved', async () => { if (await save(err, () => core.markBackedUp(), 'Backed up. The lamp’s lit for a week.')) shut(); }, { disabled: true });
    box.replaceChildren(h('p', {}, `The backup is ready. Keep it off this ${PHONE}: in iCloud Drive, an email to yourself, or another computer.`), send, saved, err, link('Not now', shut));
    send.focus();
  }
}
function restorePanel(shut) {
  const box = h('div', { class: 'stack' }), d = { pass: '' };
  let file = null;
  const label = h('span', { class: 'btn', 'aria-hidden': 'true' }, 'Choose the file');
  const pick = h('div', { class: 'file' }, h('input', { type: 'file', 'aria-label': 'Choose the backup file', onchange: e => { file = e.target.files[0] ?? null; label.textContent = file?.name ?? 'Choose the file'; } }), label);
  const ask = form(async (err, f) => {
    err.replaceChildren();
    if (!file) { err.replaceChildren('Choose the backup file first.'); return pick.querySelector('input').focus(); }
    if (!d.pass) return need(f, err, 'pass', 'It needs the password it was made with.');
    const go = f.querySelector('.main');
    go.setAttribute('aria-disabled', 'true'); go.textContent = 'Opening it';
    try { preview(await core.readBackup(file, d.pass)); }
    catch (e) { err.replaceChildren(e instanceof DOMException ? 'That file couldn’t be read.' : reason(e)); }
    go.removeAttribute('aria-disabled'); go.textContent = 'Look inside';
  }, pick, field('Its password', d, 'pass', { type: 'password', autocomplete: 'current-password', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false' }), 'err',
    h('div', { class: 'choice' }, h('button', { class: 'btn main' }, 'Look inside'), btn('Never mind', shut)));
  box.append(ask);
  return box;

  function preview({ summary: m, token }) {
    const err = errBox(), made = new Date(m.madeAt);
    const range = m.firstDay && m.lastDay ? m.firstDay === m.lastDay ? ` on ${shortDate(m.firstDay)}` : `, from ${shortDate(m.firstDay)} to ${shortDate(m.lastDay)}` : '';
    const text = h('p', { class: 'sum', tabindex: '-1' }, `Made ${made.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} ${stop(`at ${made.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`)} It holds ${count(m.facts, 'diary line')}${range}, and ${m.planItems ? count(m.planItems, 'thing') : 'nothing'} in the plan.`);
    box.replaceChildren(text, h('p', {}, 'It replaces everything here now. What’s here is kept aside, so this can be undone.'), err,
      h('div', { class: 'choice' },
        btn('Put it back', async () => { if (await save(err, () => core.restore(token))) { drafts.clear(); open.keep = open.today = open.plan = null; viewDay = null; tell('The backup is back in place.'); render({ focus: 'restore', top: true }); } }, { class: 'main' }),
        btn('Leave things as they are', shut)));
    text.focus();
  }
}
function promisePanel(kept, shut) {
  if (kept) return h('p', {}, 'Deleting Saltmere from the Home Screen still deletes the diary with it. A backup kept elsewhere is the only cure for that.');
  const err = errBox();
  return [h('p', {}, 'When a phone runs short of room it can clear an app’s pages. Phones that see Saltmere used often tend to promise not to.'),
    btn('Ask it to promise', async () => { let ok = false; try { ok = await core.requestPersistence(); } catch { /* same answer */ } if (ok) { tell(`This ${PHONE} will keep the diary.`); shut(); } else err.replaceChildren('Not yet. It may once Saltmere has been used for a while.'); }), err];
}
function samplePanel(used, shut) {
  const err = errBox();
  if (sampleOn) return [h('p', {}, 'The invented things go. Anything you added or put right stays.'),
    btn('Clear it', async () => { if (await save(err, () => core.clearSample(), 'The made-up week is gone.')) fresh(); }, { class: 'main' }), err];
  if (used) return h('p', {}, 'There’s a real diary here, so the made-up week stays out of it. It can be tried on another device.');
  return [h('p', {}, 'A shift worker’s week, invented, to poke at. It clears in one go.'),
    btn('Load it', async () => { if (await save(err, () => core.loadSample(), 'A made-up week is in.')) { open.keep = null; go('today'); } }, { class: 'main' }), err];
}
function erasePanel(shut) {
  const d = { word: '' };
  return form(async (err, f) => {
    if (d.word.trim().toLowerCase() !== 'erase') return need(f, err, 'word', 'Type the word erase to go ahead.');
    if (await save(err, () => core.eraseAll(), 'Everything is erased.')) fresh();
  }, h('p', {}, 'The plan, the diary, every setting and the copy kept from your last restore all go. Undo can’t bring them back, only a backup file can.'),
    field('Type erase to go ahead', d, 'word', { autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'done' }), 'err',
    h('div', { class: 'choice' }, h('button', { class: 'btn bad' }, 'Erase everything'), btn('Keep it all', shut)));
}
function fresh() { drafts.clear(); open.keep = open.today = open.plan = null; viewDay = null; gapDays = 0; go('today'); }

// ---------------------------------------------------------------- undo, updates, waking up
async function undo() {
  const was = armed;
  hush();
  let next, back;
  try { [next, back] = await Promise.all([core.undoNext(), core.redoNext()]); } catch (e) { return tell(reason(e)); }
  if (!next) return tell('Nothing left to undo.', back && putBack);
  const key = `${next.day} ${next.label}`;
  if (!next.today && was !== key) { // older than today: name it first, do it on the second tap
    tell(`Next to undo: ${next.label} on ${longDay(next.day)}. Tap Undo again to do it.`);
    armed = key;
    return;
  }
  const done = await save(null, async () => ({ what: await core.undo() }));
  if (done) settled(done.what ? `Undone: ${stop(done.what)}` : 'Nothing left to undo.', done.what && putBack);
}
const putBack = { label: 'Put it back', act: async () => {
  const done = await save(null, async () => ({ what: await core.redo() }));
  if (done) settled(done.what ? `Put back: ${stop(done.what)}` : 'There’s nothing to put back.');
  $('undo').focus();
} };
function settled(text, action) {
  tell(text, action);
  open.today = open.plan = null; mode = {};
  render();
}
let switching = false;
function useUpdate() { switching = true; update?.postMessage({ type: 'skipWaiting' }); }
// True only when the worker is running and holds every file this page is using.
async function offlineReady() {
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg?.active || !globalThis.caches) return false;
    const files = new Set([new URL('index.html', reg.scope).href, ...performance.getEntriesByType('resource').map(r => r.name.split(/[?#]/)[0]).filter(u => u.startsWith(reg.scope) && !u.endsWith('/sw.js'))]);
    for (const key of await caches.keys()) {
      if (!key.includes(reg.scope)) continue;
      const cache = await caches.open(key), held = new Set((await cache.keys()).map(r => r.url));
      if ([...files].every(f => held.has(f))) return true;
    }
  } catch { /* can't tell, so don't claim it */ }
  return false;
}
let installing = false, installed = false;
async function installWorker() {
  if (installed || installing || !('serviceWorker' in navigator)) return;
  installing = true;
  try {
    const reg = await navigator.serviceWorker.register('sw.js');
    installed = true;
    const found = () => { if (reg.waiting && navigator.serviceWorker.controller) update = reg.waiting; refresh(); };
    found();
    reg.addEventListener('updatefound', () => { const sw = reg.installing; sw?.addEventListener('statechange', () => { if (sw.state === 'redundant' && !reg.active) installed = false; found(); }); });
    if (reg.installing) reg.installing.addEventListener('statechange', e => { if (e.target.state === 'redundant' && !reg.active) installed = false; found(); });
    let last = Date.now();
    document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - last > 36e5) { last = Date.now(); reg.update().catch(() => {}); } });
  } catch (e) { console.warn('No offline copy yet. Safe keeping says so, and it is tried again on the next wake.', e); }
  installing = false;
}
function watchUpdates() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (switching) location.reload(); else { update = null; refresh(); } });
  installWorker();
  addEventListener('online', installWorker);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) installWorker(); });
}
let lastDay;
async function wake() {
  if (document.hidden) return;
  try {
    const { days } = await core.catchUp();
    if (days > 3) gapDays = days;
    else if (lastDay && lastDay !== core.today()) gapDays = 0; // said for one day only
  } catch (e) { tell(`The diary isn’t up to date. ${reason(e)}`); }
  lastDay = core.today();
  refresh();
}

// ---------------------------------------------------------------- start
function installPage() {
  const name = /iPad/.test(navigator.userAgent) || navigator.platform === 'MacIntel' ? 'iPad' : 'iPhone';
  document.title = 'Put Saltmere on your Home Screen';
  const step = (title, ...more) => h('li', {}, h('div', {}, h('strong', {}, title), more));
  $('main').append(h('section', { class: 'screen' },
    sky('h-put', 'Put this on your Home Screen', `Saltmere opens from its own icon and works with no signal. In a browser tab, an ${name} can throw the diary away, so nothing is saved here.`, scene('today', { items: [{ state: 'planned' }, { state: 'planned' }, { state: 'planned', lit: true }, { state: 'planned' }, { state: 'planned' }] })),
    page(h('ol', { class: 'steps' },
      step(['Tap Share ', icon('share')], 'It may be behind the ••• button.'),
      step('Tap Add to Home Screen', 'Scroll down the list to find it. If it’s missing, open this page in Safari.'),
      step('Tap Add', 'If there’s a switch called Open as Web App, leave it on.'),
      step('Open Saltmere from its icon', 'Open it once with signal. After that it needs none.')))));
}
function tooOld(ua) {
  const it = /iPad/.test(ua) ? 'iPad' : /iPhone|iPod/.test(ua) ? 'iPhone' : 'browser';
  $('main').append(h('section', { class: 'screen' }, sky('h-old', `This ${it} needs updating`, 'Saltmere can’t lock its backups or keep its diary safe on a version this old. Nothing has been opened or saved.', scene('today')),
    page(h('p', { class: 'after-list' }, it === 'browser' ? 'Update the browser, then open this page again.' : 'Open Settings, then General, then Software Update. Then open Saltmere again.'))));
}
async function start() {
  const ua = navigator.userAgent, apple = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  $('main').replaceChildren(); // the "needs updating" words for phones too old to run this file
  if (!globalThis.crypto?.subtle || !globalThis.indexedDB || !globalThis.Blob?.prototype.arrayBuffer) return tooOld(ua);
  if (apple && !standalone) return installPage(); // opens no database, saves nothing

  try {
    const { openCore } = await import('./core.js');
    core = await openCore();
  } catch (e) {
    console.error(e);
    $('main').append(h('section', { class: 'screen' }, sky('h-stuck', 'The book won’t open', 'This phone didn’t let Saltmere reach its diary. Nothing has been erased.', scene('today')), page(h('div', { class: 'after-list' }, btn('Try again', () => location.reload(), { class: 'main' })))));
    return;
  }
  for (const name of Object.keys(draw)) $('main').append(screens[name] = h('section', { class: 'screen', 'aria-labelledby': 'h-' + name, hidden: true }));
  for (const [name, label] of [['today', 'Today'], ['plan', 'Plan'], ['keep', 'Safe keeping']]) $('nav').append(h('button', { type: 'button', class: 'tab', 'data-go': name, onclick: () => go(name) }, icon(name), label));
  $('undo').append(icon('undo'), 'Undo');
  $('undo').addEventListener('click', undo);
  // The last message makes way for the next tap. Undo reads it first, to know what it has already named.
  addEventListener('click', e => { if (!e.target.closest?.('#said, #undo')) hush(); }, true);
  $('foot').hidden = false;

  await wake();
  await render();
  core.subscribe(refresh);
  document.addEventListener('visibilitychange', wake);
  setInterval(wake, 60000);
  let wide = innerWidth;
  addEventListener('resize', () => { if (innerWidth !== wide) { wide = innerWidth; refresh(); } });
  watchUpdates();
}
start();
