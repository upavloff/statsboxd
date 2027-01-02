// Compression, byte caps, dates and old ?z= ids shared by the page and relay.
// The previous link format remains below for its format tests.

export const SHARE_VERSION = 1;
export const SHARE_DAYS = 7;
export const SHARE_AGE = SHARE_DAYS * 86400000;
// The most a page may send: the compressed copy. An 838-film export takes about 10 KB.
export const MAX_BYTES = 256 * 1024;
// The most a copy may unpack to, so a small body cannot unpack into a huge one on the relay.
export const MAX_JSON = 2 * 1024 * 1024;

// Old links identify the member to redirect to; Letterboxd usernames do not contain hyphens.
export const SHARE_ID = /^([a-z0-9_]{1,40})-(\d{4}-\d{2}-\d{2})-([0-9a-z]{5})$/;

export function isDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T12:00:00Z'); // 2026-02-31 reads as 3 March, 2026-13-01 as no date
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

// The id's username: profile.csv's Username, as Letterboxd writes it in links.
export const idUser = (user) => String(user || '').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 40) || 'letterboxd';

export function parseShareId(id) {
  const m = String(id || '').match(SHARE_ID);
  return m && isDate(m[2]) ? { id: m[0], user: m[1], date: m[2] } : null;
}

// The export's date from the file name Letterboxd gives it (letterboxd-<username>-2026-12-09-21-04-utc.zip),
// or null when the file was renamed without one.
export function exportDate(fileName) {
  const name = String(fileName || '');
  const m = name.match(/(\d{4}-\d{2}-\d{2})-\d{2}-\d{2}-utc(?:\.zip)?$/i) || name.match(/(?:^|\D)(\d{4}-\d{2}-\d{2})(?!\d)/);
  return m && isDate(m[1]) ? m[1] : null;
}

// ---------- packing ----------

// `s` is the page's stats for a .zip (public/stats.js), with each film's TMDB record where the
// page found one; `date` the export's date. Films are written once, and referred to by their place.
export function packStats(s, date) {
  const at = new Map(s.films.map((f, i) => [f, i]));
  const ix = (list) => list.map((f) => at.get(f)).filter((i) => i !== undefined);
  const byKey = new Map(s.films.map((f, i) => [`${f.name}\u0000${f.year || ''}`, i]));
  const ry = s.releaseYears;
  const rowAt = new Map(ry.most.map((r, i) => [r, i]));
  const film = (f) => {
    const ref = f.tmdb ? { type: f.tmdb.type, id: f.tmdb.id } : f.ref;
    const o = ref ? { [ref.type === 'tv' ? 'tv' : 'm']: ref.id } : { n: f.name };
    if (f.year) o.y = f.year;
    if (f.rating) o.r = f.rating;
    return o;
  };
  const y = s.year;
  return {
    v: SHARE_VERSION,
    user: s.user || null,
    date,
    joined: s.joined || null,
    films: s.films.map(film),
    filmsWatched: s.filmsWatched,
    ratedCount: s.ratedCount,
    avgRating: s.avgRating,
    entries: s.entries,
    reviews: s.reviews,
    watchlist: s.watchlist,
    filmsLiked: s.filmsLiked || 0,
    lists: s.lists || 0,
    ratingHist: s.ratingHist.map((h) => h.n),
    weekday: s.weekday,
    months: s.months,
    bigDay: s.bigDay,
    streak: s.streak,
    firstEntry: s.firstEntry,
    year: y && { year: y.year, n: y.n, films: y.films, avg: y.avg, prevAvg: y.prevAvg, released: y.released, months: y.months, tags: y.tags, partial: y.partial, top: ix(y.top) },
    releaseYears: {
      minRated: ry.minRated,
      rows: ry.most.map((r) => ({ key: r.key, n: r.n, rated: r.rated, avg: r.avg, films: ix(r.films), ...(r.worst ? { worst: ix(r.worst) } : {}) })),
      best: ry.best.map((r) => rowAt.get(r)),
      low: ry.low.map((r) => rowAt.get(r)),
    },
    decades: s.decades.map((d) => ({ decade: d.decade, n: d.n, rated: d.rated, avg: d.avg, films: ix(d.films) })),
    favourites: ix(s.favourites),
    fiveStars: ix(s.fiveStars),
    rewatchCount: s.rewatchCount,
    rewatched: s.rewatched.map((r) => [byKey.get(`${r.name}\u0000${r.year || ''}`), r.n]).filter(([i]) => i !== undefined),
    tags: s.tags.map((t) => [t.tag, t.n]),
  };
}

// ---------- checking ----------

const int = (x, min = 0, max = 1e9) => Number.isSafeInteger(x) && x >= min && x <= max;
const num = (x) => typeof x === 'number' && Number.isFinite(x);
const numOrNull = (x) => x === null || num(x);
const str = (x, max) => typeof x === 'string' && x.length <= max;
const arr = (x, max, each) => Array.isArray(x) && x.length <= max && x.every(each);
const obj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const RATING = (x) => num(x) && x >= 0.5 && x <= 5 && Number.isInteger(x * 2);
const YEAR = (x) => int(x, 1800, 2200);
const DATE = (x) => x === null || isDate(x);
// A film: its TMDB id as m (a film) or tv (a series), or its title as n; y its year, r its rating.
const FILM_KEYS = new Set(['m', 'tv', 'n', 'y', 'r']);

// Whether `o` is a copy packStats() could have made. Every value the page draws is checked for its
// type here, so a copy cannot carry markup into the page.
export function validShare(o) {
  if (!obj(o) || o.v !== SHARE_VERSION) return false;
  if (!(o.user === null || str(o.user, 60)) || !isDate(o.date) || !DATE(o.joined)) return false;
  const films = o.films;
  const film = (f) => obj(f) && Object.keys(f).every((k) => FILM_KEYS.has(k))
    && [int(f.m, 1), int(f.tv, 1), str(f.n, 300)].filter(Boolean).length === 1
    && (f.y === undefined || YEAR(f.y)) && (f.r === undefined || RATING(f.r));
  if (!arr(films, 50000, film)) return false;
  const fi = (i) => int(i, 0, films.length - 1);
  const fis = (x) => arr(x, films.length, fi);
  const counts = (x, len) => Array.isArray(x) && x.length === len && x.every((v) => int(v));
  if (![o.filmsWatched, o.ratedCount, o.entries, o.reviews, o.watchlist, o.rewatchCount].every((v) => int(v))) return false;
  // Films liked and lists joined the copy later: a copy made before holds neither.
  if (![o.filmsLiked, o.lists].every((v) => v === undefined || int(v))) return false;
  if (!numOrNull(o.avgRating) || !counts(o.ratingHist, 10) || !counts(o.weekday, 7) || !counts(o.months, 12)) return false;
  if (!(o.bigDay === null || (obj(o.bigDay) && isDate(o.bigDay.date) && int(o.bigDay.n)))) return false;
  if (!(obj(o.streak) && int(o.streak.n) && (o.streak.n === 0 || (isDate(o.streak.from) && isDate(o.streak.to))))) return false;
  if (!DATE(o.firstEntry)) return false;
  const tag = (t) => Array.isArray(t) && t.length === 2 && str(t[0], 200) && int(t[1]);
  const y = o.year;
  if (!(y === null || (obj(y) && YEAR(y.year) && int(y.n) && int(y.films) && numOrNull(y.avg) && numOrNull(y.prevAvg) && int(y.released)
    && counts(y.months, 12) && arr(y.tags, 2, tag) && typeof y.partial === 'boolean' && fis(y.top)))) return false;
  const ry = o.releaseYears;
  const row = (r) => obj(r) && YEAR(r.key) && int(r.n) && int(r.rated) && numOrNull(r.avg) && fis(r.films) && (r.worst === undefined || fis(r.worst));
  if (!(obj(ry) && int(ry.minRated) && arr(ry.rows, 500, row))) return false;
  const ri = (i) => int(i, 0, ry.rows.length - 1);
  if (!arr(ry.best, 500, ri) || !arr(ry.low, 500, ri)) return false;
  if (!arr(o.decades, 50, (d) => obj(d) && int(d.decade, 1800, 2200) && int(d.n) && int(d.rated) && numOrNull(d.avg) && fis(d.films))) return false;
  if (!fis(o.favourites) || o.favourites.length > 4 || !fis(o.fiveStars)) return false;
  if (!arr(o.rewatched, films.length, (r) => Array.isArray(r) && r.length === 2 && fi(r[0]) && int(r[1]))) return false;
  return arr(o.tags, 5000, tag);
}

// ---------- unpacking ----------

// The page's stats from a checked copy. A film shared by its TMDB id takes its name from its TMDB
// record once the page finds it (f.tmdb), and has none before.
export function unpackStats(o) {
  const films = o.films.map((p) => {
    const f = { year: p.y || null, rating: p.r || null };
    if (p.m || p.tv) {
      f.ref = { type: p.tv ? 'tv' : 'movie', id: p.tv || p.m };
      Object.defineProperty(f, 'name', { enumerable: true, get() { return this.tmdb ? this.tmdb.title : ''; } });
    } else f.name = p.n;
    return f;
  });
  const fs = (list) => list.map((i) => films[i]);
  const rows = o.releaseYears.rows.map((r) => ({ key: r.key, n: r.n, rated: r.rated, avg: r.avg, films: fs(r.films), ...(r.worst ? { worst: fs(r.worst) } : {}) }));
  const steps = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
  const y = o.year;
  return {
    films,
    user: o.user,
    joined: o.joined,
    filmsWatched: o.filmsWatched,
    ratedCount: o.ratedCount,
    avgRating: o.avgRating,
    entries: o.entries,
    reviews: o.reviews,
    watchlist: o.watchlist,
    filmsLiked: o.filmsLiked || 0,
    lists: o.lists || 0,
    ratingHist: o.ratingHist.map((n, i) => ({ step: steps[i], n })),
    weekday: o.weekday,
    months: o.months,
    bigDay: o.bigDay,
    streak: o.streak,
    year: y && { ...y, top: fs(y.top) },
    releaseYears: { most: rows, best: o.releaseYears.best.map((i) => rows[i]), low: o.releaseYears.low.map((i) => rows[i]), minRated: o.releaseYears.minRated },
    decades: o.decades.map((d) => ({ decade: d.decade, n: d.n, rated: d.rated, avg: d.avg, films: fs(d.films) })),
    favourites: fs(o.favourites),
    rewatchCount: o.rewatchCount,
    // `film` lets the page find a rewatched film among the first it looks up, for its name.
    rewatched: o.rewatched.map(([i, n]) => ({ film: films[i], get name() { return films[i].name; }, year: films[i].year, n })),
    tags: o.tags.map(([tag, n]) => ({ tag, n })),
    fiveStars: fs(o.fiveStars),
    firstEntry: o.firstEntry,
  };
}

// ---------- bytes ----------

// Raw deflate, as browsers, Node and Workers all have CompressionStream.
export async function deflate(text) {
  const stream = new Blob([new TextEncoder().encode(text)]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// Unpacks `bytes`, refusing (error 'too_big') past `max` bytes unpacked.
export async function inflate(bytes, max = MAX_JSON) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) { reader.cancel().catch(() => {}); throw new Error('too_big'); }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return new TextDecoder().decode(out);
}

export function toBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

// 18 random bytes as 24 URL-safe characters (KEY): the relay's publisher keys, and the rejoin tokens a
// party page makes before it asks for a seat.
export const newKey = () => toBase64(crypto.getRandomValues(new Uint8Array(18))).replace(/\+/g, '-').replace(/\//g, '_');
export const KEY = /^[A-Za-z0-9_-]{24}$/;

export function fromBase64(text) {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
