// Opening the database and running one all-or-nothing transaction.

// An error whose message is fit to show a person.
export class Plain extends Error {}

export const STORES = ['facts', 'plan', 'actions', 'settings', 'meta', 'safety'];
// Raise when an older app must not write here any more (2: it would let the counts drift). Never delete a store.
const DB_VERSION = 2;

export const wait = (req) => new Promise((ok, no) => {
  req.onsuccess = () => ok(req.result);
  req.onerror = () => no(req.error);
});

function open(name, lost) {
  return new Promise((ok, no) => {
    const req = indexedDB.open(name, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = req.result;
      if (e.oldVersion < 1) {
        const facts = db.createObjectStore('facts', { keyPath: 'id' });
        facts.createIndex('day', 'day');
        facts.createIndex('fixes', 'fixes'); // null is not indexed, so this lists only corrections
        facts.createIndex('slot', 'slot'); // 'day|planId': the planned item a fact answers for
        db.createObjectStore('plan', { keyPath: 'seq', autoIncrement: true });
        db.createObjectStore('actions', { keyPath: 'seq', autoIncrement: true });
        db.createObjectStore('settings', { keyPath: 'key' });
        db.createObjectStore('meta', { keyPath: 'key' });
        db.createObjectStore('safety', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      // Let a newer version of the app, in another window, upgrade the database.
      db.onversionchange = () => { db.close(); lost(); };
      db.onclose = lost; // iPhones sometimes drop the connection in the background
      ok(db);
    };
    req.onerror = () => no(req.error?.name === 'VersionError'
      ? new Plain('A newer version of Saltmere has been used here. Close this and open it again.')
      : new Plain('The diary could not be opened. Close Saltmere and open it again.', { cause: req.error }));
  });
}

export async function openDb(name) {
  let db = null;
  const connect = async () => { db ??= await open(name, () => { db = null; }); return db; };
  await connect();

  // Runs work(t) in one transaction, where t.facts, t.plan... are the stores.
  // Resolves only when the browser says the whole transaction is saved. Any failure undoes all of it.
  // work must wait for nothing except database requests, or the transaction would close early.
  return async function run(mode, work) {
    const begin = async () => (await connect()).transaction(STORES, mode, { durability: 'strict' });
    let tx;
    try {
      tx = await begin();
    } catch (e) {
      if (e instanceof Plain) throw e;
      db = null; // the connection had gone: open it again, once
      tx = await begin();
    }
    const finished = new Promise((ok, no) => {
      tx.oncomplete = ok;
      tx.onabort = () => no(tx.error ?? new Error('stopped'));
    });
    finished.catch(() => {}); // it is always awaited below, but maybe not yet
    try {
      const result = await work(Object.fromEntries(STORES.map((s) => [s, tx.objectStore(s)])));
      await finished;
      return result;
    } catch (e) {
      try { tx.abort(); } catch { /* already stopped */ }
      await finished.catch(() => {});
      if (e instanceof Plain) throw e;
      if (mode === 'readonly') throw new Plain('The diary could not be read. Close Saltmere and open it again.', { cause: e });
      throw new Plain(e?.name === 'QuotaExceededError'
        ? 'This device is out of space, so that was not saved. Nothing changed.'
        : 'That was not saved. Nothing changed.', { cause: e });
    }
  };
}
