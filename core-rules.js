// Dates, checks and plan rules. Nothing here touches storage.
import { Plain } from './core-db.js';

export const KINDS = ['planned', 'done', 'skipped', 'stock', 'money', 'measure', 'need'];
export const DAY_KINDS = ['planned', 'done', 'skipped']; // the kinds that answer for a planned item

// ---- Days. A day is only ever text; sums on days use UTC so daylight saving can't bend them.
const two = (n) => String(n).padStart(2, '0');
export const localDay = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
export const isDay = (s) => typeof s === 'string' && /^(19|20|21)\d\d-\d\d-\d\d$/.test(s)
  && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
export const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const weekday = (day) => new Date(`${day}T00:00:00Z`).getUTCDay(); // 0 is Sunday

// When something ends, as a real moment in the phone's present time zone. Untimed things end with the day.
export function endOf(day, time, mins) {
  const [y, m, d] = day.split('-').map(Number);
  if (!time) return new Date(y, m - 1, d + 1).getTime();
  const [h, min] = time.split(':').map(Number);
  return new Date(y, m - 1, d, h, min).getTime() + (mins ?? 0) * 60000;
}

export const startOf = (day, time) => endOf(day, time ?? '00:00', 0);

export const byTime = (a, b) => (a.time ?? '99').localeCompare(b.time ?? '99');

// ---- Checks
export function text(value, max, what, fallback) {
  const s = value === undefined || value === null ? fallback : value;
  if (typeof s !== 'string' || !s.trim()) throw new Plain(`${what} is missing.`);
  if (s.length > max) throw new Plain(`${what} is too long. The limit is ${max} letters.`);
  return s.trim();
}
const day = (d) => { if (!isDay(d)) throw new Plain('That date is not a real one.'); return d; };
const time = (t) => {
  if (t === null || t === undefined || t === '') return null;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) throw new Plain('That time is not a real one.');
  return t;
};
const minutes = (n) => {
  if (n === null || n === undefined) return null;
  if (!Number.isInteger(n) || n < 0 || n > 1440) throw new Plain('The length must be between 0 minutes and 24 hours.');
  return n;
};
// Only plain values are kept, so what is saved is exactly what a backup can carry.
export function plainData(value, max = 20000) {
  let s;
  try { s = JSON.stringify(value); } catch { /* s stays undefined */ }
  if (s === undefined) throw new Plain('Those details can’t be saved.');
  if (s.length > max) throw new Plain('Those details are too long to save.');
  return JSON.parse(s);
}

export function checkFact(f) {
  if (!KINDS.includes(f.kind)) throw new Plain('That kind of entry is not one the diary knows.');
  if (!['assumed', 'confirmed'].includes(f.sure)) throw new Plain('An entry is either assumed or confirmed.');
  if (typeof f.at !== 'string' || Number.isNaN(Date.parse(f.at))) throw new Plain('The time it was written is not a real one.');
  if (f.data === null || typeof f.data !== 'object' || Array.isArray(f.data)) throw new Plain('Those details can’t be saved.');
  const data = plainData(f.data);
  minutes(data.mins);
  if (data.note !== undefined && data.note !== null && (typeof data.note !== 'string' || data.note.length > 2000)) {
    throw new Plain('The note is too long. The limit is 2000 letters.');
  }
  return {
    id: text(f.id, 100, 'The id'), at: f.at, day: day(f.day), time: time(f.time), kind: f.kind,
    by: text(f.by, 40, 'Who wrote it'), sure: f.sure, title: text(f.title, 200, 'The name'),
    planId: f.planId ?? null, fixes: f.fixes ?? null, data,
    slot: f.slot ?? null, // which planned item it answers for; kept even if the entry moves to another day
    gone: f.gone === true, // written by undo: the entry it corrects no longer counts
    planned: f.planned ?? null, // {title, time, mins} the plan had when this was written; 'changed' means different from this
    sample: f.sample ?? null, // which made-up week it came with; null once the player has touched it
  };
}

export function checkItem(i, today) {
  const item = {
    id: text(i.id, 100, 'The id'), title: text(i.title, 200, 'The name'), time: time(i.time), mins: minutes(i.mins),
    module: text(i.module, 40, 'The module', 'player'), pinned: i.pinned === true,
  };
  if (i.repeat?.type === 'once') {
    if (day(i.repeat.day) < today) throw new Plain('That day has passed. Add it to the diary instead.');
    return { ...item, repeat: { type: 'once', day: i.repeat.day }, from: i.repeat.day, until: null };
  }
  const days = i.repeat?.type === 'weekly' && Array.isArray(i.repeat.days) ? [...new Set(i.repeat.days)].sort() : [];
  if (!days.length || !days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) throw new Plain('Pick at least one day.');
  const from = day(i.from ?? today);
  const until = i.until ? day(i.until) : null;
  if (until && until < from) throw new Plain('It ends before it starts.');
  return { ...item, repeat: { type: 'weekly', days }, from, until };
}

// ---- The plan is a list of versions {seq, planId, eff, item|null, sample}. A change is a new version that
// counts from day eff on, so days before it still see the old one. item null means removed.
export const falls = (i, d) => Boolean(i) && (i.repeat.type === 'once' ? i.repeat.day === d
  : d >= i.from && (!i.until || d <= i.until) && i.repeat.days.includes(weekday(d)));

export function readPlan(versions) {
  const byId = new Map();
  for (const v of [...versions].sort((a, b) => b.seq - a.seq)) {
    if (!byId.has(v.planId)) byId.set(v.planId, []);
    byId.get(v.planId).push(v); // newest first
  }
  const row = (planId, d) => byId.get(planId)?.find((v) => v.eff <= d) ?? null;
  const at = (planId, d) => row(planId, d)?.item ?? null;
  return {
    at,
    row,
    has: (planId) => byId.has(planId),
    latest: (planId) => byId.get(planId)?.[0] ?? null, // a version, not an item
    list: () => [...byId.values()].map((v) => v[0].item).filter(Boolean).sort(byTime),
    realCount: () => [...byId.values()].filter((v) => v[0].item && !v[0].sample).length,
    on: (d) => [...byId.keys()].map((id) => at(id, d)).filter((i) => falls(i, d)),
  };
}
