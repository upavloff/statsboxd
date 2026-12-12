import { deflate, inflate, isDate, MAX_BYTES, MAX_JSON } from './share.js';
import { recordStats } from './history.js';

const filmKey = (name, year) => `${String(name).trim().toLowerCase()}\0${year || ''}`;
const tmdbId = (ref) => ref?.id ? ref.id * (ref.type === 'tv' ? -1 : 1) : 0;
const day = (v) => isDate(v) ? v : null;
const text = (v, max) => typeof v === 'string' && v.length <= max;
const int = (v) => Number.isSafeInteger(v) && v >= 0;
const stars = (v) => v === null || (Number.isInteger(v * 2) && typeof v === 'number' && v >= .5 && v <= 5);
const yearOk = (v) => v === null || (Number.isInteger(v) && v > 0 && v <= 9999);
const nullableDay = (v) => v === null || isDate(v);
const iso = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;
const fields = ['v', 'at', 'date', 'joined', 'watchlist', 'reviews', 'lists', 'extraLikes', 'exportFilmCount', 'exportExtraLikes', 'films', 'diary', 'favourites', 'added', 'gap'];

// Film tuples: [signed TMDB id, fallback title, year, rating, rating date, liked]. References
// into this table keep repeated watches small and preserve their individual dates and ratings.
// `wanted`, the watchlist as [signed TMDB id, fallback title, year] tuples, latest added first,
// is absent from copies published before watchlists were shared; their readers still accept them.
export function validHistory(o) {
  if (!o || typeof o !== 'object') return false;
  const keys = Object.hasOwn(o, 'wanted') ? [...fields, 'wanted'] : fields;
  if (Object.keys(o).length !== keys.length || !keys.every((k) => Object.hasOwn(o, k))) return false;
  if (o.v !== 1 || !(o.at === null || iso(o.at)) || !nullableDay(o.date) || !nullableDay(o.joined) || typeof o.gap !== 'boolean') return false;
  if (![o.watchlist, o.reviews, o.lists, o.extraLikes, o.exportExtraLikes].every(int)) return false;
  const titled = (f) => Number.isSafeInteger(f[0]) && (f[0] ? f[1] === '' : text(f[1], 300) && !!f[1].trim()) && yearOk(f[2]);
  if (!Array.isArray(o.films) || !o.films.length || !o.films.every((f) => Array.isArray(f) && f.length === 6 &&
    titled(f) && stars(f[3]) && nullableDay(f[4]) && typeof f[5] === 'boolean')) return false;
  if (o.wanted !== undefined && !(Array.isArray(o.wanted) && o.wanted.length === o.watchlist &&
    o.wanted.every((f) => Array.isArray(f) && f.length === 3 && titled(f)))) return false;
  if (!int(o.exportFilmCount) || o.exportFilmCount < 1 || o.exportFilmCount > o.films.length) return false;
  const ref = (i) => int(i) && i < o.films.length;
  const exportRef = (i) => ref(i) && i < o.exportFilmCount;
  if (!Array.isArray(o.favourites) || o.favourites.length > 4 || !o.favourites.every(exportRef)) return false;
  if (!Array.isArray(o.diary) || !o.diary.every((r) => Array.isArray(r) && r.length === 5 && exportRef(r[0]) &&
    nullableDay(r[1]) && stars(r[2]) && typeof r[3] === 'boolean' && text(r[4], 2000))) return false;
  const seen = new Set();
  return Array.isArray(o.added) && o.added.every((r) => {
    if (!(Array.isArray(r) && r.length === 8 && ref(r[0]) && nullableDay(r[1]) && stars(r[2]) &&
      typeof r[3] === 'boolean' && text(r[4], 100) && /^letterboxd-(watch|review)-\d+$/.test(r[4]) &&
      iso(r[5]) && typeof r[6] === 'boolean' && typeof r[7] === 'boolean') || seen.has(r[4])) return false;
    seen.add(r[4]);
    return true;
  });
}

export async function encodeHistory(copy) {
  if (!validHistory(copy)) throw new Error('bad_history');
  const text = JSON.stringify(copy);
  if (new TextEncoder().encode(text).length > MAX_JSON) throw new Error('too_big');
  const bytes = await deflate(text);
  if (bytes.length > MAX_BYTES) throw new Error('too_big');
  return bytes;
}

export async function decodeHistory(bytes, extension = null) {
  if (bytes.length + (extension?.length || 0) > MAX_BYTES) throw new Error('too_big');
  const base = JSON.parse(await inflate(bytes));
  const copy = extension ? await extendHistory(base, extension) : base;
  if (!validHistory(copy)) throw new Error('bad_history');
  return copy;
}

async function extendHistory(base, bytes) {
  const tail = JSON.parse(await inflate(bytes));
  return { ...base, films: base.films.concat(tail.films),
    added: base.added.concat(tail.added).sort((a, b) => a[5].localeCompare(b[5])), gap: tail.gap };
}

// An immutable compressed export plus a compressed suffix avoids recompressing an entire archive
// whenever Letterboxd publishes a diary item. Both parts count against the same copy limit.
export async function encodeExtension(base, copy, baseBytes) {
  if (copy === base) return null;
  const known = new Set(base.added.map((r) => r[4]));
  const tail = { films: copy.films.slice(base.films.length), added: copy.added.filter((r) => !known.has(r[4])), gap: copy.gap };
  const bytes = await deflate(JSON.stringify(tail));
  if (baseBytes + bytes.length > MAX_BYTES) throw new Error('too_big');
  return bytes;
}

// The relay calls this only for records it has already checked before writing.
export async function readStoredHistory(bytes, extension) {
  const base = JSON.parse(await inflate(bytes));
  return { base, copy: extension ? await extendHistory(base, extension) : base };
}

// `resolved`: the watched films with TMDB's answers; `wanted`: record.wanted's rows, in order, with
// theirs, kept apart so a watchlist row never changes a watched film's id or the reverse.
export function shareableHistory(record, resolved, wanted = []) {
  const base = recordStats({ ...record, added: [] });
  const matched = new Map(resolved.map((f) => [filmKey(f.name, f.year), f.tmdb || f.ref]));
  const refs = new Map();
  const dates = new Map(record.rows.ratings.map((r) => [filmKey(r.Name, r.Year), day(r.Date)]));
  const likes = new Set(record.liked);
  const copy = { v: 1, at: record.at, date: record.date, joined: base.joined, watchlist: record.watchlist,
    reviews: base.reviews, lists: base.lists, extraLikes: 0, exportExtraLikes: 0, exportFilmCount: 0, films: [], diary: [], favourites: [], added: [], gap: record.gap };
  const film = (name, year, rating, ref) => {
    const k = filmKey(name, year);
    if (!refs.has(k)) {
      const id = tmdbId(matched.get(k) || ref);
      refs.set(k, copy.films.length);
      copy.films.push([id, id ? '' : name, +year || null, rating, dates.get(k) || null, likes.delete(k)]);
    }
    return refs.get(k);
  };
  for (const f of base.films) film(f.name, f.year, f.rating, f.ref);
  copy.diary = record.rows.diary.map((r) => [film(r.Name, r.Year, null, r.tmdb), day(r['Watched Date'] || r.Date),
    +r.Rating || null, r.Rewatch === 'Yes', r.Tags || '']);
  copy.favourites = base.favourites.map((f) => film(f.name, f.year, f.rating, f.ref));
  // Export indices are a stable prefix; publisher and relay RSS rows can only extend it.
  copy.exportFilmCount = copy.films.length;
  copy.exportExtraLikes = likes.size;
  copy.added = record.added.map((e) => [film(e.name, e.year, null, e.tmdb), e.date, e.rating, e.rewatch, e.id, e.logged, e.liked, e.review]);
  copy.extraLikes = likes.size;
  // A record kept before watchlists were kept publishes, as before, only their count.
  if (record.wanted) copy.wanted = record.wanted.map((w, i) => {
    const id = tmdbId(wanted[i]?.tmdb || wanted[i]?.ref);
    return [id, id ? '' : w.name, w.year || null];
  });
  return copy;
}

// The copy's film indices by signed TMDB id, and by title and year for films TMDB has no id for,
// and its diary rows as film, watch date and rewatch mark.
function filmIndices(copy) {
  const byId = new Map(), byTitle = new Map();
  copy.films.forEach(([id, title, year], i) => (id ? byId.set(id, i) : byTitle.set(filmKey(title, year), i)));
  const diary = new Set(copy.diary.map(([i, d, , rewatch]) => `${i}\0${d}\0${rewatch}`));
  return { byId, byTitle, diary };
}

// Whether a copy is the export of the feed's member: the feed's diary entries logged before the
// export, with a watch date, are in its diary (same film, watch date and rewatch mark). At least one
// must be, and four in five, so a film TMDB matched differently in the browser does not refuse it.
// An export older than every entry in the feed cannot be checked, and is refused.
export function matchesFeed(copy, entries) {
  const { byId, byTitle, diary } = filmIndices(copy);
  let checked = 0, matched = 0;
  for (const e of entries) {
    if (!iso(e.logged) || !isDate(e.date) || !(copy.at ? e.logged <= copy.at : copy.date && e.logged.slice(0, 10) < copy.date)) continue;
    checked++;
    const i = byId.get(tmdbId(e.tmdb)) ?? (e.name ? byTitle.get(filmKey(e.name, e.year)) : undefined);
    if (diary.has(`${i}\0${e.date}\0${e.rewatch}`)) matched++;
  }
  return matched > 0 && matched * 5 >= checked * 4;
}

export function appendHistory(copy, entries, { detectGap = true } = {}) {
  const films = copy.films.slice(), added = copy.added.slice();
  const { byId, byTitle, diary } = filmIndices(copy);
  const stored = new Set(added.map((r) => r[4])), seen = new Set(stored);
  let count = 0, overlap = false;
  for (const e of [...entries].reverse()) {
    const id = tmdbId(e.tmdb), k = e.name ? filmKey(e.name, e.year) : null;
    if (!iso(e.logged) || !/^letterboxd-(watch|review)-\d+$/.test(e.id) || (!id && !k) ||
      !stars(e.rating) || !yearOk(e.year) || !text(e.name, 300)) continue;
    let i = byId.get(id) ?? byTitle.get(k);
    const inDiary = diary.has(`${i}\0${e.date}\0${e.rewatch}`);
    if (stored.has(e.id) || inDiary) overlap = true;
    if (seen.has(e.id) || (copy.at ? e.logged <= copy.at : !copy.date || e.logged.slice(0, 10) < copy.date || inDiary)) continue;
    if (i === undefined) {
      i = films.length;
      (id ? byId : byTitle).set(id || k, i);
      films.push([id, id ? '' : e.name, e.year, null, null, false]);
    }
    seen.add(e.id);
    added.push([i, day(e.date), e.rating, e.rewatch, e.id, e.logged, e.liked, e.review]);
    count++;
  }
  const gap = copy.gap || (detectGap && !!entries.length && !overlap);
  if (!count && gap === copy.gap) return copy;
  return { ...copy, films, added: added.sort((a, b) => a[5].localeCompare(b[5])), gap };
}

export function carryHistory(copy, previous) {
  const entries = previous.added.map(([i, date, rating, rewatch, id, logged, liked, review]) => {
    const [tmdb, name, year] = previous.films[i];
    return { id, logged, name, year, date, rating, rewatch, liked, review,
      tmdb: tmdb ? { type: tmdb < 0 ? 'tv' : 'movie', id: Math.abs(tmdb) } : null };
  });
  const sameExport = (copy.at || copy.date) === (previous.at || previous.date);
  const base = sameExport && previous.gap && !copy.gap ? { ...copy, gap: true } : copy;
  return appendHistory(base, entries, { detectGap: false });
}

const sharedTitle = (id, title) => title || `TMDB ${id}`;
// Whether a shared copy's film still has the stand-in name above: its copy kept only its TMDB id,
// and TMDB has not given its title (public/app.js nameShared).
export const untitled = (film) => !!film.ref && film.name === sharedTitle(film.ref.type === 'tv' ? -film.ref.id : film.ref.id);

export function sharedFilmCount(copy) {
  return new Set(copy.films.map(([id, title, year]) => filmKey(sharedTitle(id, title), year))).size;
}

export function sharedStats(copy, user, { exportOnly = false } = {}) {
  if (exportOnly) copy = { ...copy, films: copy.films.slice(0, copy.exportFilmCount),
    added: [], extraLikes: copy.exportExtraLikes, gap: false };
  const film = ([id, title, year], i) => ({ Name: sharedTitle(id, title), Year: year || '', 'Letterboxd URI': String(i),
    tmdb: id ? { type: id < 0 ? 'tv' : 'movie', id: Math.abs(id) } : undefined });
  const watched = copy.films.map(film);
  const ratings = copy.films.flatMap((f, i) => f[3] ? [{ ...watched[i], Rating: String(f[3]), Date: f[4] || '' }] : []);
  const diary = copy.diary.map(([i, date, rating, rewatch, tags]) => ({ ...watched[i], Date: date || '', 'Watched Date': date || '', Rating: rating || '', Rewatch: rewatch ? 'Yes' : 'No', Tags: tags }));
  const added = copy.added.map(([i, date, rating, rewatch, id, logged, liked, review]) => ({ id, logged,
    name: watched[i].Name, year: watched[i].Year, tmdb: watched[i].tmdb, date, rating, rewatch, liked, review }));
  const profile = { Username: user, 'Date Joined': copy.joined || '', 'Favorite Films': copy.favourites.join(',') };
  const liked = copy.films.flatMap((f, i) => f[5] ? [filmKey(watched[i].Name, f[2])] : []);
  const wanted = copy.wanted && copy.wanted.map(([id, title, year]) => ({ name: sharedTitle(id, title), year,
    ref: id ? { type: id < 0 ? 'tv' : 'movie', id: Math.abs(id) } : undefined }));
  const stats = recordStats({ date: copy.date, rows: { watched, ratings, diary, profile, reviews: [] }, added,
    liked, lists: copy.lists, watchlist: copy.watchlist, wanted, gap: copy.gap });
  stats.reviews += copy.reviews;
  stats.filmsLiked += copy.extraLikes;
  for (const f of stats.films) f.uri = undefined;
  return stats;
}
