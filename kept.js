// The page's own copy of what the relay found, kept in this browser's IndexedDB, so a visit asks the
// relay only for films it has not seen yet, and the films it kept still show when the relay
// refuses (its free daily limit, say).
//
// Entries are keyed like the relay's cache (lib/tmdb.js, lib/wikidata.js) and hold { t, v }:
// - a film found: v is its record, t when the relay got it from TMDB (the record's `got`). It
//   leaves 180 days after that date, TMDB's limit for keeping its data. A record the relay sends
//   without that date is not kept.
// - a film TMDB has no match for: v is null, t when the page heard so. It is asked again after
//   MISS_AGE, as TMDB may have it by then.
// - a director's nationalities from the relay's Wikidata route: v is the list of codes, t when the
//   page got it.
// Every read and write is guarded: where the browser keeps nothing (a private window, storage
// turned off, a full disk), the page asks the relay as if nothing were kept.

export const MAX_AGE = 180 * 86400000;
export const MISS_AGE = 30 * 86400000;

// The relay's cache keys (lib/tmdb.js's titleKey and idKey, lib/wikidata.js's people).
export const titleKey = (name, year) => `film:v3:${name}\u0000${year || ''}`;
export const idKey = (ref) => `id:v1:${ref.type}:${ref.id}`;
export const personKey = (id) => `wd:v1:${id}`;

// The keys a film is looked for under, as the relay does: by id when the film carries one (a
// member's feed), and by title and year.
export const filmKeys = (f) => (f.ref ? [idKey(f.ref)] : []).concat(f.name ? [titleKey(f.name, f.year)] : []);

// A film record from before its people carried their TMDB popularity is looked up again (by its
// id, on the relay: lib/tmdb.js), so tied actors and directors can be ordered by fame.
export const hasPopularity = (v) => [...v.directors, ...v.cast].every((p) => 'popularity' in p);

const fresh = (e, now) => !!e && typeof e.t === 'number' && now - e.t < (e.v === null ? MISS_AGE : MAX_AGE);

// The film's kept answer from `entries` (key → { t, v }): its record, null for a kept miss, or
// undefined when nothing usable is kept. As on the relay, a film with an id only takes a title
// entry holding that same film, and never a kept miss.
export function keptFilm(f, entries, now = Date.now()) {
  const byId = f.ref && entries.get(idKey(f.ref));
  if (fresh(byId, now) && byId.v && hasPopularity(byId.v)) return byId.v;
  const byTitle = f.name ? entries.get(titleKey(f.name, f.year)) : null;
  if (!fresh(byTitle, now)) return undefined;
  if (byTitle.v === null) return f.ref ? undefined : null;
  return (!f.ref || (byTitle.v.type === f.ref.type && byTitle.v.id === f.ref.id)) && hasPopularity(byTitle.v) ? byTitle.v : undefined;
}

// What to keep for films the relay answered: key → { t, v }. A record goes under its id, and under
// its title when the film was sent by title; a miss only under the title of a film sent without an id.
export function toKeep(films, now = Date.now()) {
  const out = new Map();
  for (const f of films) {
    const r = f.tmdb;
    if (r && typeof r.got === 'number' && r.got <= now) {
      const { got, ...v } = r;
      out.set(idKey(v), { t: got, v });
      if (!f.ref && f.name) out.set(titleKey(f.name, f.year), { t: got, v });
    } else if (r === null && !f.ref && f.name) {
      out.set(titleKey(f.name, f.year), { t: now, v: null });
    }
  }
  return out;
}

// Three stores: `kept`, the films and people the relay found; `exports`, each member's .zip
// (public/history.js's record), keyed by their username; and `members`, the relay's last answer for
// each member's page (openMembers). Version 2 added `exports`, version 3 `members`.
const DB = 'statsboxd', STORE = 'kept', EXPORTS = 'exports', MEMBERS = 'members';

// An IndexedDB request as a promise; any failure answers `fallback`.
const ask = (req, fallback) => new Promise((ok) => {
  req.onsuccess = () => ok(req.result);
  req.onerror = (e) => { e.preventDefault(); ok(fallback); };
});
const done = (tx) => new Promise((ok) => {
  tx.oncomplete = () => ok(true);
  tx.onerror = tx.onabort = (e) => { if (e && e.preventDefault) e.preventDefault(); ok(false); };
});

function openDb(idb, timeout) {
  return new Promise((ok) => {
    let req;
    const timer = setTimeout(() => ok(null), timeout); // another tab may block the opening
    try { req = idb.open(DB, 3); } catch { clearTimeout(timer); return ok(null); }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE).createIndex('t', 't');
      if (!db.objectStoreNames.contains(EXPORTS)) db.createObjectStore(EXPORTS);
      if (!db.objectStoreNames.contains(MEMBERS)) db.createObjectStore(MEMBERS).createIndex('t', 't');
    };
    req.onsuccess = () => {
      clearTimeout(timer);
      const db = req.result;
      db.onversionchange = () => db.close();
      ok(db);
    };
    req.onerror = (e) => { if (e && e.preventDefault) e.preventDefault(); clearTimeout(timer); ok(null); };
  });
}

// Reads `keys` in one transaction: key → { t, v } for the ones kept.
async function readAll(db, keys) {
  const out = new Map();
  try {
    const store = db.transaction(STORE, 'readonly').objectStore(STORE);
    const got = await Promise.all(keys.map((k) => ask(store.get(k), undefined)));
    keys.forEach((k, i) => { if (got[i]) out.set(k, got[i]); });
  } catch (e) { console.error(e); }
  return out;
}

async function writeAll(db, entries) {
  if (!entries.size) return;
  try {
    const tx = db.transaction(STORE, 'readwrite', { durability: 'relaxed' });
    const store = tx.objectStore(STORE);
    for (const [k, e] of entries) store.put(e, k);
    await done(tx);
  } catch (e) { console.error(e); }
}

// The browser's kept copy, or null where it keeps nothing.
export async function openKept({ idb = globalThis.indexedDB, timeout = 2000 } = {}) {
  if (!idb) return null;
  const db = await openDb(idb, timeout);
  if (!db) return null;
  return {
    // Sets f.tmdb on each kept film (its record, or null for a kept miss), in one transaction.
    // Answers the films it set.
    async films(list) {
      const entries = await readAll(db, [...new Set(list.flatMap(filmKeys))]);
      const now = Date.now();
      return list.filter((f) => {
        const r = keptFilm(f, entries, now);
        if (r !== undefined) f.tmdb = r;
        return r !== undefined;
      });
    },
    keepFilms: (films) => writeAll(db, toKeep(films)),
    // Kept nationalities: id → codes.
    async people(ids) {
      const entries = await readAll(db, ids.map(personKey));
      const now = Date.now(), out = {};
      for (const id of ids) { const e = entries.get(personKey(id)); if (fresh(e, now) && Array.isArray(e.v)) out[id] = e.v; }
      return out;
    },
    keepPeople(people) {
      const t = Date.now();
      return writeAll(db, new Map(Object.entries(people).filter(([, v]) => Array.isArray(v)).map(([id, v]) => [personKey(id), { t, v }])));
    },
    // Entries past their date leave: every entry older than MAX_AGE, misses older than MISS_AGE.
    async forgetOld() {
      try {
        const now = Date.now();
        const tx = db.transaction(STORE, 'readwrite');
        const req = tx.objectStore(STORE).index('t').openCursor(IDBKeyRange.upperBound(now - MISS_AGE));
        req.onsuccess = () => {
          const c = req.result;
          if (!c) return;
          if (!fresh(c.value, now)) c.delete();
          c.continue();
        };
        await done(tx);
      } catch (e) { console.error(e); }
    },
  };
}

// Each member's kept .zip, or null where the browser keeps nothing. Nothing expires it: a newer
// .zip of the same username replaces it, and "Forget this .zip" removes it.
export async function openExports({ idb = globalThis.indexedDB, timeout = 2000 } = {}) {
  if (!idb) return null;
  const db = await openDb(idb, timeout);
  if (!db) return null;
  const write = async (f) => {
    try {
      const tx = db.transaction(EXPORTS, 'readwrite');
      f(tx.objectStore(EXPORTS));
      return await done(tx);
    } catch (e) { console.error(e); return false; }
  };
  return {
    async get(user) {
      try { return (await ask(db.transaction(EXPORTS, 'readonly').objectStore(EXPORTS).get(user), null)) || null; } catch (e) { console.error(e); return null; }
    },
    async all() {
      try { return await ask(db.transaction(EXPORTS, 'readonly').objectStore(EXPORTS).getAll(), []); }
      catch (e) { console.error(e); return []; }
    },
    // Each answers whether the browser kept the change.
    put: (user, record) => write((store) => store.put(record, user)),
  };
}

// The relay's last full answer for each member's feed (GET /api/rss/<username>: their diary entries
// and any published history, still compressed), kept as { t, v }: v the answer, t when the page read
// it. A page opened again draws from it at once while the relay is asked again, and keeps it on
// screen when the relay cannot be read. Like the films, an answer leaves MAX_AGE after it was read;
// past MAX_MEMBERS members, the ones read longest ago leave. Null where the browser keeps nothing.
export const MAX_MEMBERS = 50;
export async function openMembers({ idb = globalThis.indexedDB, timeout = 2000 } = {}) {
  if (!idb) return null;
  const db = await openDb(idb, timeout);
  if (!db) return null;
  const write = async (f) => {
    try {
      const tx = db.transaction(MEMBERS, 'readwrite', { durability: 'relaxed' });
      f(tx.objectStore(MEMBERS));
      return await done(tx);
    } catch (e) { console.error(e); return false; }
  };
  return {
    // The member's kept answer, { t, v }, or null when none is kept or it is past MAX_AGE.
    async get(user, now = Date.now()) {
      try {
        const e = await ask(db.transaction(MEMBERS, 'readonly').objectStore(MEMBERS).get(user), null);
        return e && typeof e.t === 'number' && now - e.t < MAX_AGE ? e : null;
      } catch (e) { console.error(e); return null; }
    },
    // Keeps `v` as the member's answer read now, then lets the oldest answers go.
    async put(user, v, now = Date.now()) {
      await write((store) => {
        store.put({ t: now, v }, user);
        // Newest first: past MAX_MEMBERS, or past MAX_AGE, an answer leaves.
        let n = 0;
        const req = store.index('t').openCursor(null, 'prev');
        req.onsuccess = () => {
          const c = req.result;
          if (!c) return;
          if (++n > MAX_MEMBERS || now - c.value.t >= MAX_AGE) c.delete();
          c.continue();
        };
      });
    },
    forget: (user) => write((store) => store.delete(user)),
  };
}
