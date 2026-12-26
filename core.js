// Saltmere core: the plan, the diary, undo and backup. The screens use only what openCore returns.
//
// Rules that keep the data safe:
// - Diary entries are only ever added. A correction or an undo is a new entry that replaces an older one.
// - Every write is one transaction: all of it is saved, or none of it.
// - Transactions run one at a time even across tabs, so "look, then write" inside one can't be raced.
import { Plain, openDb, wait } from './core-db.js';
import {
  DAY_KINDS, addDays, byTime, checkFact, checkItem, daysBetween, endOf, falls, isDay, localDay, plainData, readPlan, startOf, text,
} from './core-rules.js';
import { BACKUP_VERSION, checkPassword, seal, unseal } from './core-backup.js';
import { sampleWeek } from './core-sample.js';

const SAVED = ['facts', 'plan', 'actions', 'settings', 'meta']; // what a backup carries
const WEEK = 7 * 864e5;
// Not crypto.randomUUID: the oldest iPhones that can run this don't have it.
const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
const slotOf = (day, planId) => `${day}|${planId}`;
const isAuto = (f) => f.by === 'core' && f.sure === 'assumed' && f.kind === 'done';
const isReal = (f) => !f.gone && !f.sample; // counts towards what the person could lose
const asPlanned = (i) => (i ? { title: i.title, time: i.time, mins: i.mins } : null);

export async function openCore({ now = () => new Date(), name = 'saltmere' } = {}) {
  if (!globalThis.crypto?.subtle || !globalThis.indexedDB || !globalThis.Blob?.prototype.arrayBuffer) {
    throw new Plain('This device needs a software update before it can run Saltmere. Nothing was opened or saved.');
  }
  const run = await openDb(name);
  const today = () => localDay(now());

  // ---- Telling the screens, here and in other tabs
  const listeners = new Set();
  const channel = 'BroadcastChannel' in globalThis ? new BroadcastChannel(`saltmere-core:${name}`) : null;
  const tell = () => { for (const fn of [...listeners]) try { fn(); } catch (e) { console.error(e); } };
  if (channel) channel.onmessage = tell;
  // Every change to the diary goes through here, so the count is saved in the same step as the entries.
  const change = (work) => run('readwrite', async (t) => {
    t.delta = 0;
    const result = await work(t);
    if (t.delta) t.meta.put({ key: 'count', value: await getMeta(t, 'count') + t.delta });
    return result;
  });
  const write = async (work) => {
    const result = await change(work);
    channel?.postMessage('changed');
    tell();
    return result;
  };
  const read = (work) => run('readonly', work);

  // ---- Small helpers used inside a transaction (t holds the stores)
  const getMeta = async (t, key) => (await wait(t.meta.get(key)))?.value;
  const plan = async (t) => readPlan(await wait(t.plan.getAll()));
  const between = (from, to) => IDBKeyRange.bound(from ?? '', to ?? '\uffff');
  const record = (t, action) => t.actions.add({ at: now().toISOString(), day: today(), ...action });

  // Of these entries, the ones nothing newer has replaced and undo hasn't taken away.
  async function current(t, rows) {
    const replaced = new Set((await wait(t.facts.index('fixes').getAll())).map((f) => f.fixes));
    return rows.filter((f) => !replaced.has(f.id) && !f.gone);
  }
  async function newest(t, id) {
    let fact = await wait(t.facts.get(id));
    for (let next = fact; next; next = await wait(t.facts.index('fixes').get(fact.id))) fact = next;
    return fact;
  }

  // Catch-up looks from 'scanFrom' on. Anything that opens an earlier day again moves it back.
  async function lookAgainFrom(t, day) {
    const from = await getMeta(t, 'scanFrom');
    if (!from || day < from) t.meta.put({ key: 'scanFrom', value: day });
  }
  // The only way an entry is written. 'old' is the one it replaces.
  function addRow(t, fact, old = null) {
    t.facts.add(fact);
    t.delta += (isReal(fact) ? 1 : 0) - (old && isReal(old) ? 1 : 0);
  }
  const remove = (t, f) => addRow(t, { ...f, id: newId(), at: now().toISOString(), fixes: f.id, gone: true }, f);
  async function putFact(t, fact, old = null) {
    addRow(t, fact, old);
    if (fact.slot && !fact.gone) {
      // Redo can bring back an entry after catch-up has answered for the same item: the player's one stands.
      for (const f of await current(t, await wait(t.facts.index('slot').getAll(fact.slot)))) if (f.id !== fact.id) remove(t, f);
    }
    if (fact.gone || fact.kind === 'planned') {
      await lookAgainFrom(t, fact.day);
      if (fact.slot) await lookAgainFrom(t, fact.slot.slice(0, 10));
    }
    return fact;
  }

  // Diaries from version 1.0.0 have no count and no sample tags. Work both out, once.
  async function settle(t) {
    if (await getMeta(t, 'count') !== undefined) return;
    const rows = await wait(t.facts.getAll());
    if ((await wait(t.settings.get('sample')))?.value === true && !await getMeta(t, 'sampleId')) {
      const old = (planId) => planId?.startsWith('sample-');
      const versions = await wait(t.plan.getAll());
      const actions = await wait(t.actions.getAll());
      const edited = new Set();
      for (const a of actions) {
        if (a.type !== 'plan' || !old(a.planId) || edited.has(a.planId)) continue;
        edited.add(a.planId);
        t.actions.put({ ...a, prevSample: 'v1' });
      }
      const seen = new Set();
      for (const v of versions) { // in the order written: the first of each came with the made-up week
        if (old(v.planId) && !seen.has(v.planId)) { v.sample = 'v1'; t.plan.put(v); }
        seen.add(v.planId);
      }
      const items = readPlan(versions);
      const byPlayer = new Set(actions.map((a) => a.factId));
      for (const f of rows) {
        const auto = isAuto(f) && f.slot && items.row(f.planId, f.slot.slice(0, 10))?.sample;
        const loose = f.by === 'player' && !f.planId && !f.fixes && !f.gone && !byPlayer.has(f.id); // the player's own are all in actions
        if (auto || loose) { f.sample = 'v1'; t.facts.put(f); }
      }
      t.meta.put({ key: 'sampleId', value: 'v1' });
    }
    t.meta.put({ key: 'count', value: (await current(t, rows)).filter(isReal).length });
  }

  // Marks what the plan says has finished as done, assumed. Safe to repeat: whether something is already
  // answered for is read from the diary itself. 'scanFrom' only saves time, so a wrong clock can't lose
  // or double anything.
  async function assume(t) {
    const day = today();
    const moment = now().getTime();
    const from = await getMeta(t, 'scanFrom');
    let added = 0;
    if (from) {
      // Two days further back: an item can run past midnight, and a flight can move the date by a day.
      const start = addDays(from < day ? from : day, -2);
      const items = await plan(t);
      const taken = new Set((await current(t, await wait(t.facts.index('slot').getAll(between(start, `${day}|\uffff`))))).map((f) => f.slot));
      const base = { at: now().toISOString(), kind: 'done', by: 'core', sure: 'assumed' };
      for (let d = start; d <= day; d = addDays(d, 1)) {
        for (const i of items.on(d)) {
          if (taken.has(slotOf(d, i.id)) || endOf(d, i.time, i.mins) > moment) continue;
          addRow(t, checkFact({ ...base, id: newId(), day: d, time: i.time, title: i.title, planId: i.id, slot: slotOf(d, i.id),
            data: { mins: i.mins }, planned: asPlanned(i), sample: items.row(i.id, d).sample }));
          added += 1;
        }
      }
      // One-off 'planned' entries that have finished turn into done in the same way.
      for (const f of await current(t, await wait(t.facts.index('day').getAll(between(start, day))))) {
        if (f.kind !== 'planned' || endOf(f.day, f.time, f.data.mins) > moment) continue;
        addRow(t, checkFact({ ...f, ...base, by: f.by, id: newId(), fixes: f.id }), f);
        added += 1;
      }
      t.meta.put({ key: 'scanFrom', value: day });
    }
    return added;
  }

  // ---- The diary
  // Something moved to later hasn't happened yet, whatever the button said. It counts as done when its new end passes.
  function notYet(fact, before) {
    const moved = fact.day !== before.day || fact.time !== before.time || (fact.data.mins ?? null) !== (before.mins ?? null);
    if (fact.kind === 'done' && moved && startOf(fact.day, fact.time) > now().getTime()) fact.kind = 'planned';
    return fact;
  }
  const withMins = (given) => ({ ...given.data, ...(given.mins !== undefined && { mins: given.mins }) });
  const did = (fact, old) => (fact.kind === 'skipped' ? 'skipped' : old ? 'changed' : 'added');

  async function correctIn(t, id, changes) {
    const old = await newest(t, id);
    if (!old) throw new Plain('That entry is not in the diary.');
    if (old.gone) throw new Plain('That entry was undone. Add it again instead.');
    // Entries from version 1.0.0 didn't keep what was planned: take it from the plan as it was that day.
    const planned = old.planned ?? (old.slot ? asPlanned((await plan(t)).at(old.planId, old.slot.slice(0, 10))) : null);
    const before = { ...old, mins: 'mins' in old.data ? old.data.mins : planned?.mins ?? null };
    const allowed = Object.fromEntries(['kind', 'day', 'time', 'title'].filter((k) => changes[k] !== undefined).map((k) => [k, changes[k]]));
    const fact = notYet(checkFact({
      ...old, ...allowed, data: { ...old.data, ...(before.mins !== null && { mins: before.mins }), ...withMins(changes) }, // details not mentioned are kept
      by: changes.by ?? 'player', sure: changes.sure ?? 'confirmed', id: newId(), at: now().toISOString(), fixes: old.id, planned, sample: null,
    }), before);
    await putFact(t, fact, old);
    if (fact.by === 'player') record(t, { type: 'fact', factId: fact.id, prevId: old.id, title: old.title, did: did(fact, old) });
    return fact;
  }

  const add = (given) => write(async (t) => {
    const f = given ?? {};
    if (f.fixes) return correctIn(t, f.fixes, f);
    const by = f.by ?? 'player';
    const day = f.day ?? today();
    let item = null;
    let slot = null;
    if (f.planId) {
      const items = await plan(t);
      if (!items.has(f.planId)) throw new Plain('That is not in the plan.');
      item = items.at(f.planId, day);
      if (DAY_KINDS.includes(f.kind)) slot = slotOf(day, f.planId);
    }
    let fact = checkFact({
      ...f, by, day, slot, gone: false, fixes: null, sample: null, id: f.id ?? newId(), at: f.at ?? now().toISOString(),
      time: f.time === undefined ? item?.time : f.time, title: f.title ?? item?.title, data: { ...(item && { mins: item.mins }), ...withMins(f) },
      sure: f.sure ?? (by === 'player' ? 'confirmed' : 'assumed'), planned: slot ? asPlanned(item) : null,
    });
    if (await wait(t.facts.get(fact.id))) throw new Plain('That entry is already in the diary.');
    if (item) fact = notYet(fact, { ...item, day });
    let before = null;
    if (slot) {
      // Catch-up, or another tab, may have answered for this item already. Then this is a correction:
      // one planned item never ends up with two entries.
      [before = null] = await current(t, await wait(t.facts.index('slot').getAll(slot)));
      if (before) fact.fixes = before.id;
    }
    await putFact(t, fact, before);
    if (by === 'player') record(t, { type: 'fact', factId: fact.id, prevId: fact.fixes, title: fact.title, did: did(fact, before) });
    return fact;
  });

  const correct = (id, changes = {}) => write((t) => correctIn(t, id, changes));

  const facts = ({ from, to, kind, all = false } = {}) => read(async (t) => {
    let rows = await wait(t.facts.index('day').getAll(between(from, to)));
    if (!all) rows = await current(t, rows);
    if (kind) rows = rows.filter((f) => f.kind === kind);
    return rows.sort((a, b) => a.day.localeCompare(b.day) || byTime(a, b) || a.at.localeCompare(b.at));
  });

  const day = (d) => read(async (t) => {
    if (!isDay(d)) throw new Plain('That date is not a real one.');
    const items = await plan(t);
    const moment = now().getTime();
    const answered = new Map((await current(t, await wait(t.facts.index('slot').getAll(between(`${d}|`, `${d}|\uffff`))))).map((f) => [f.slot, f]));
    // Assumed, yet still to come: the clock was wrong when it was written. The plan is shown instead.
    const early = (f) => endOf(f.day, f.time, f.data.mins) > moment;
    const rows = [];
    for (const i of items.on(d)) {
      const f = answered.get(slotOf(d, i.id));
      if (f && !(isAuto(f) && early(f))) continue;
      rows.push({ planId: i.id, factId: f?.id ?? null, title: i.title, time: i.time, mins: i.mins, module: i.module, pinned: i.pinned, state: 'planned', note: '' });
    }
    for (const f of await current(t, await wait(t.facts.index('day').getAll(d)))) {
      if (!DAY_KINDS.includes(f.kind) || (isAuto(f) && early(f))) continue;
      const i = f.slot ? items.at(f.planId, f.slot.slice(0, 10)) : null;
      // What was planned is kept in the entry, so later changes to the plan can't alter how it reads.
      const p = f.planned ?? asPlanned(i); // version 1.0.0 entries didn't keep it
      const mins = 'mins' in f.data ? f.data.mins : p?.mins ?? null;
      const differs = p && (f.time !== p.time || f.title !== p.title || mins !== p.mins || !f.slot.startsWith(f.day));
      const state = f.kind !== 'done' ? f.kind : f.sure === 'assumed' ? 'assumed' : differs ? 'changed' : 'confirmed';
      rows.push({ planId: f.planId, factId: f.id, title: f.title, time: f.time, mins, module: i?.module ?? f.by, pinned: i?.pinned ?? false, state, note: f.data.note ?? '' });
    }
    return rows.sort((a, b) => byTime(a, b) || a.title.localeCompare(b.title));
  });

  async function catchUp() {
    const result = await change(async (t) => {
      const last = await getMeta(t, 'lastRun');
      const added = await assume(t);
      t.meta.put({ key: 'lastRun', value: today() });
      return { days: last ? Math.max(0, daysBetween(last, today())) : 0, added };
    });
    // Only told when something changed, so a screen that catches up on every change can't loop.
    if (result.added) { channel?.postMessage('changed'); tell(); }
    return result;
  }

  // ---- The plan
  // The day a change counts from. If today's one has already started, under the old plan or the new, today
  // is left as it was and the change begins tomorrow.
  function countsFrom(items, planId, item) {
    const d = today();
    const begun = (i) => falls(i, d) && i.time && startOf(d, i.time) <= now().getTime();
    return begun(items.at(planId, d)) || begun(item) ? addDays(d, 1) : d;
  }
  // What stood before a change, so undo can put exactly that back: the newest version, and the one that covered
  // day eff if that differs (after "begins tomorrow", today and tomorrow have different versions).
  function stoodBefore(items, planId, eff) {
    const last = items.latest(planId);
    const then = items.row(planId, eff);
    return { prev: last?.item ?? null, prevSample: last?.sample ?? null, prevEff: last?.eff ?? eff, prevNow: then?.item ?? null, prevNowSample: then?.sample ?? null };
  }
  async function changePlan(t, planId, make) {
    await assume(t); // what has already finished is settled under the old plan first
    const items = await plan(t);
    const old = items.latest(planId)?.item ?? null;
    const item = make(old);
    if (JSON.stringify(item) === JSON.stringify(old)) return item;
    const eff = countsFrom(items, planId, item);
    if (item?.repeat.type === 'once' && item.repeat.day < eff) throw new Plain('That has already started. Put it in today’s diary instead.');
    t.plan.add({ planId, eff, item });
    await lookAgainFrom(t, eff);
    record(t, { type: 'plan', planId, eff, ...stoodBefore(items, planId, eff), title: (item ?? old).title,
      did: !old ? 'added to the plan' : item ? 'changed in the plan' : 'taken out of the plan' });
    return item;
  }
  const planApi = {
    list: () => read(async (t) => (await plan(t)).list()),
    save: (item) => write((t) => {
      const id = item?.id ?? newId();
      return changePlan(t, id, (old) => {
        const next = { ...old, ...item, id };
        // A one-off that becomes weekly starts from its own date, or today if that has gone by.
        if (old?.repeat.type === 'once' && next.repeat?.type === 'weekly') next.from = old.repeat.day > today() ? old.repeat.day : today();
        return checkItem(next, today());
      });
    }),
    remove: (id) => write(async (t) => {
      await changePlan(t, id, (old) => {
        if (!old) throw new Plain('That is not in the plan.');
        return null;
      });
    }),
  };

  // ---- Undo and redo. Actions are listed in order. An undo is another line naming the one it undid, and
  // keeps what was there before it, so a redo can reverse it in the same way.
  async function nextUndo(t) {
    let skip = 0;
    for (let c = await wait(t.actions.openCursor(null, 'prev')); c;) {
      if (c.value.type === 'undo') skip += 1;
      else if (c.value.type === 'redo') skip -= 1;
      else if (skip) skip -= 1;
      else return c.value;
      const req = c.request;
      c.continue();
      c = await wait(req);
    }
    return null;
  }
  async function nextRedo(t) {
    const since = []; // undos and redos after the last new action; a new action clears what could be redone
    for (let c = await wait(t.actions.openCursor(null, 'prev')); c && ['undo', 'redo'].includes(c.value.type);) {
      since.unshift(c.value);
      const req = c.request;
      c.continue();
      c = await wait(req);
    }
    const undone = [];
    for (const row of since) if (row.type === 'undo') undone.push(row); else undone.pop();
    const row = undone.pop();
    return row?.redoable ? { row, action: await wait(t.actions.get(row.undoes)) } : null; // version 1.0.0 undos kept too little
  }
  const dayOf = (action) => action.day ?? localDay(new Date(action.at));
  const label = (a) => (a.type === 'setting' ? 'a setting'
    : `${a.title}, ${a.did ?? (a.type === 'plan' ? (a.prev ? 'changed in the plan' : 'added to the plan') : a.prevId ? 'changed' : 'added')}`);
  const describe = (a) => a && { label: label(a), day: dayOf(a), today: dayOf(a) === today() };

  // Puts a plan item or setting back to what 'change' says was there before it. Returns the same kind of
  // note about what this replaced.
  async function putBack(t, change) {
    if (change.type === 'setting' || change.key) {
      const row = await wait(t.settings.get(change.key));
      if (change.had) t.settings.put({ key: change.key, value: change.prev });
      else t.settings.delete(change.key);
      return { key: change.key, had: Boolean(row), prev: row?.value ?? null };
    }
    const { planId } = change;
    await assume(t);
    const items = await plan(t);
    // Part of a made-up week that has since been cleared: it doesn't come back.
    const sampleId = await getMeta(t, 'sampleId');
    const version = (eff, item, sample = null) => ({ planId, eff, item: sample && sample !== sampleId ? null : item, sample: sample === sampleId ? sample : null });
    const { item } = version('', change.prev, change.prevSample);
    // The same day, it is as if the change had never been made: anything assumed from it is worked out afresh.
    // Later, only the days from now on change. Days already past keep their entries and gain none.
    const exact = dayOf(change) === today();
    const eff = exact ? change.eff : countsFrom(items, planId, item);
    if (exact && change.prevEff > eff) t.plan.add(version(eff, change.prevNow, change.prevNowSample));
    t.plan.add(version(exact && change.prevEff > eff ? change.prevEff : eff, change.prev, change.prevSample));
    if (exact) {
      for (const f of await current(t, await wait(t.facts.index('slot').getAll(between(eff))))) if (f.planId === planId && isAuto(f)) remove(t, f);
    }
    await lookAgainFrom(t, eff);
    return { planId, eff, ...stoodBefore(items, planId, eff) };
  }
  async function putFactBack(t, headOf, before) {
    const head = await newest(t, headOf);
    await putFact(t, { ...(before ?? { ...head, gone: true }), id: newId(), at: now().toISOString(), fixes: head.id }, head);
  }

  const undoNext = () => read(async (t) => describe(await nextUndo(t)));
  const redoNext = () => read(async (t) => describe((await nextRedo(t))?.action ?? null));
  const undo = () => write(async (t) => {
    const action = await nextUndo(t);
    if (!action) return null;
    let kept = {};
    if (action.type === 'fact') {
      let before = action.prevId ? await wait(t.facts.get(action.prevId)) : null;
      if (before?.sample && before.sample !== await getMeta(t, 'sampleId')) before = null; // its made-up week was cleared
      await putFactBack(t, action.factId, before);
    } else kept = await putBack(t, action);
    record(t, { type: 'undo', undoes: action.seq, redoable: true, ...kept });
    await assume(t);
    return label(action);
  });
  const redo = () => write(async (t) => {
    const next = await nextRedo(t);
    if (!next) return null;
    const { row, action } = next;
    if (action.type === 'fact') await putFactBack(t, action.factId, await wait(t.facts.get(action.factId)));
    else await putBack(t, row);
    record(t, { type: 'redo', redoes: action.seq });
    await assume(t);
    return label(action);
  });

  // ---- Settings
  const settings = {
    get: (key, fallback) => read(async (t) => {
      const row = await wait(t.settings.get(key));
      return row ? row.value : fallback;
    }),
    set: (key, given) => write(async (t) => {
      const value = plainData(given);
      const row = await wait(t.settings.get(text(key, 100, 'The setting')));
      if (row && JSON.stringify(row.value) === JSON.stringify(value)) return;
      t.settings.put({ key, value });
      record(t, { type: 'setting', key, had: Boolean(row), prev: row?.value ?? null });
    }),
  };

  // ---- Backup and restore
  async function snapshot(t) {
    const copy = {};
    for (const s of SAVED) copy[s] = await wait(t[s].getAll());
    copy.meta = copy.meta.filter((m) => !['restoredAt', 'count'].includes(m.key)); // about this device; the count is redone
    return copy;
  }
  async function replaceAll(t, copy) {
    for (const s of SAVED) {
      t[s].clear();
      for (const row of copy[s]) t[s].add(row);
    }
    t.meta.delete('count');
    await settle(t);
  }
  const lastAction = async (t) => (await wait(t.actions.openKeyCursor(null, 'prev')))?.key ?? 0;

  let madeAt = null; // when the newest backup of this session was made
  async function backup(password) {
    checkPassword(password);
    const made = now();
    const contents = { version: BACKUP_VERSION, madeAt: made.toISOString(), ...await read(snapshot) };
    const blob = await seal(contents, password);
    madeAt = contents.madeAt;
    const clock = `${String(made.getHours()).padStart(2, '0')}${String(made.getMinutes()).padStart(2, '0')}`;
    return { blob, filename: `saltmere-${localDay(made)}-${clock}.saltmere` };
  }

  let opened = null; // the backup being previewed
  async function readBackup(blob, password) {
    const copy = await unseal(blob, password);
    const whole = copy && !Number.isNaN(Date.parse(copy.madeAt)) && SAVED.every((s) => Array.isArray(copy[s]))
      && copy.facts.every((f) => f && typeof f.id === 'string' && isDay(f.day))
      && copy.plan.every((v) => v && Number.isInteger(v.seq) && isDay(v.eff));
    if (!whole) throw new Plain('That backup is damaged. Nothing changed.');
    const replaced = new Set(copy.facts.map((f) => f.fixes));
    const live = copy.facts.filter((f) => !replaced.has(f.id) && !f.gone);
    const days = live.map((f) => f.day).sort();
    opened = { token: newId(), copy };
    return {
      token: opened.token,
      summary: { madeAt: copy.madeAt, facts: live.length, planItems: readPlan(copy.plan).list().length, firstDay: days[0] ?? null, lastDay: days[days.length - 1] ?? null },
    };
  }

  async function restore(token) {
    if (!opened || opened.token !== token) throw new Plain('Open the backup file again first.');
    const { copy } = opened;
    await write(async (t) => {
      // Two restores in a row, with nothing done between: keep the first safety copy, because that is the
      // person's own diary. The second would only hold the backup just restored.
      const untouched = await getMeta(t, 'restoredAt') === await lastAction(t);
      if (!untouched) t.safety.put({ key: 'copy', value: await snapshot(t) });
      await replaceAll(t, copy);
      t.meta.put({ key: 'lastBackupAt', value: copy.madeAt }); // this data is safe in that file
      t.meta.put({ key: 'restoredAt', value: Math.max(0, ...copy.actions.map((a) => a.seq)) });
    });
    opened = null;
  }
  // Swaps the two, so entries made since the restore aren't lost: doing it again brings them back.
  const undoRestore = () => write(async (t) => {
    const kept = await wait(t.safety.get('copy'));
    if (!kept) throw new Plain('There is no restore to undo.');
    t.safety.put({ key: 'copy', value: await snapshot(t) });
    await replaceAll(t, kept.value);
  });
  const canUndoRestore = () => read(async (t) => await wait(t.safety.count()) > 0);

  // ---- The rest
  async function status() {
    const { count, planItems, last } = await read(async (t) => ({
      count: await getMeta(t, 'count'), planItems: (await plan(t)).realCount(), last: await getMeta(t, 'lastBackupAt') ?? null,
    }));
    const age = last ? now().getTime() - Date.parse(last) : Infinity;
    return {
      persisted: await navigator.storage?.persisted?.().catch(() => null) ?? null,
      facts: count, planItems, lastBackupAt: last, // the made-up week isn't counted
      backupDue: count + planItems > 0 && (age >= WEEK || age < -864e5), // a date in the future means a wrong clock: don't trust it
      version: await appVersion(),
    };
  }

  const loadSample = () => write(async (t) => {
    if (await getMeta(t, 'count') || (await plan(t)).list().length || await getMeta(t, 'sampleId')) {
      throw new Plain('There is already a diary here. The made-up week only goes into an empty one.');
    }
    const tag = newId(); // a new one each time, so an old undo can't bring back a cleared week
    const { from, items, facts: entries } = sampleWeek(today(), tag);
    for (const item of items) t.plan.add({ planId: item.id, eff: from, item, sample: tag });
    for (const f of entries) addRow(t, checkFact({ data: {}, ...f, id: newId(), at: now().toISOString(), by: 'player', sure: 'confirmed', sample: tag }));
    t.settings.put({ key: 'sample', value: true });
    t.meta.put({ key: 'sampleId', value: tag });
    await lookAgainFrom(t, from);
    await assume(t);
  });
  // Takes out only what came with the made-up week and was never touched. Like undo, it adds lines and erases none.
  const clearSample = () => write(async (t) => {
    for (const f of await current(t, await wait(t.facts.getAll()))) if (f.sample) remove(t, f);
    const versions = await wait(t.plan.getAll());
    for (const planId of new Set(versions.filter((v) => v.sample).map((v) => v.planId))) {
      const own = versions.filter((v) => v.planId === planId);
      t.plan.add({ planId, eff: own.map((v) => v.eff).sort()[0], item: null }); // gone from past days too
      // Then its history again without the made-up parts: an item the player changed is theirs from that day on.
      for (const v of own) t.plan.add({ planId, eff: v.eff, item: v.sample ? null : v.item });
    }
    t.settings.delete('sample');
    t.meta.delete('sampleId');
  });

  // Now, before anyone reads: a diary from version 1.0.0 gets its count.
  if (await read((t) => getMeta(t, 'count')) === undefined) await run('readwrite', settle);

  return {
    today, add, correct, undo, undoNext, redo, redoNext, facts, day, plan: planApi, catchUp, settings, backup, readBackup, restore, undoRestore, canUndoRestore, status, loadSample, clearSample,
    markBackedUp: () => write((t) => { t.meta.put({ key: 'lastBackupAt', value: madeAt ?? now().toISOString() }); }),
    requestPersistence: async () => await navigator.storage?.persist?.().catch(() => null) ?? null,
    eraseAll: async () => {
      opened = null;
      madeAt = null;
      await write(async (t) => { // the only thing that removes the safety copy
        for (const s of [...SAVED, 'safety']) t[s].clear();
        await settle(t);
      });
    },
    subscribe: (fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
  };
}

// The version lives only in sw.js. Ask the one that served this page.
function appVersion() {
  const worker = globalThis.navigator?.serviceWorker?.controller;
  if (!worker) return Promise.resolve('not installed');
  return new Promise((ok) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = (e) => ok(e.data);
    setTimeout(() => ok('unknown'), 1000);
    worker.postMessage({ type: 'version' }, [port2]);
  });
}
