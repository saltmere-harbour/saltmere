// The backup file: one line of readable header, then everything else encrypted.
// The exact header bytes are authenticated, so changing any of it makes the file fail to open.
import { Plain } from './core-db.js';

const FORMAT = 'saltmere-backup';
// Raise when older apps could not use the file (2: redo and sample tags). Keep reading every older one.
export const BACKUP_VERSION = 2;
const ROUNDS = 600000;
const BAD = 'Wrong password, or the file is damaged. Nothing changed.';
const NOT_OURS = 'That is not a Saltmere backup.';

const toB64 = (bytes) => btoa(String.fromCharCode(...bytes));
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function makeKey(password, salt, rounds) {
  // The same accented letter can be typed as different bytes on different devices. NFKC makes them agree.
  const raw = new TextEncoder().encode(password.normalize('NFKC'));
  const base = await crypto.subtle.importKey('raw', raw, 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, base,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export function checkPassword(password) {
  if (typeof password !== 'string' || [...password].length < 8) throw new Plain('The password needs at least 8 characters.');
}

export async function seal(contents, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const head = new TextEncoder().encode(`${JSON.stringify({
    format: FORMAT, version: BACKUP_VERSION, kdf: 'PBKDF2-SHA-256', rounds: ROUNDS, cipher: 'AES-256-GCM', salt: toB64(salt), iv: toB64(iv),
  })}\n`);
  const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: head },
    await makeKey(password, salt, ROUNDS), new TextEncoder().encode(JSON.stringify(contents)));
  return new Blob([head, body], { type: 'application/octet-stream' });
}

export async function unseal(blob, password) {
  let bytes;
  try { bytes = new Uint8Array(await blob.arrayBuffer()); } catch (e) {
    throw new Plain('That file could not be read. Nothing changed.', { cause: e });
  }
  const start = `{"format":"${FORMAT}"`;
  if (new TextDecoder().decode(bytes.subarray(0, start.length)) !== start) throw new Plain(NOT_OURS);
  const end = bytes.indexOf(10) + 1;
  let head;
  try { head = JSON.parse(new TextDecoder().decode(bytes.subarray(0, end))); } catch { throw new Plain(BAD); }
  if (Number.isInteger(head.version) && head.version > BACKUP_VERSION) {
    throw new Plain('That backup was made by a newer version of Saltmere. Update this one first.');
  }
  // The limits stop a doctored file from freezing the phone.
  if (!Number.isInteger(head.rounds) || head.rounds < 100000 || head.rounds > 5000000) throw new Plain(BAD);
  try {
    const key = await makeKey(String(password ?? ''), fromB64(head.salt), head.rounds);
    const open = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(head.iv), additionalData: bytes.subarray(0, end) }, key, bytes.subarray(end));
    return JSON.parse(new TextDecoder().decode(open));
  } catch (e) {
    throw new Plain(BAD, { cause: e });
  }
}
