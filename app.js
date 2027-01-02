import { readZip } from './zip.js';
import { feedStats, FILES, pickFile, LIKED_FILMS, pickLiked, listFiles, monthIndex, weekdayIndex } from './stats.js';
import { tmdbStats, MIN } from './tmdbstats.js';
import { MIN_RATED_FILMS } from './rated-ranking.js';
import { STRINGS, pickLang, APP_NAME } from './i18n.js';
import { SHAPES, VIEWBOX } from './world.js';
import { RELAY as RELAY_SET } from './config.js';
import { relayLookup } from './lookup.js';
import { openKept, openExports, openMembers, filmKeys } from './kept.js';
import { SAMPLE } from './sample.js';
import { createArrival } from './arrive.js';
import { createSampleSwap } from './sample-swap.js';
import { fromBase64, parseShareId } from './share.js';
import { decodeHistory, encodeHistory, shareableHistory, sharedStats } from './shared-history.js';
import { heatBody, wireHeat, daysWithFilms } from './heat.js';
import { moveYear, moveFilm, openFromDay, reduceMotion } from './year-motion.js';
import { makeRecord, joinFeed, recordStats, loggedFilms, stillWanted, HISTORY_VERSION } from './history.js';
import { zipSteps } from './zipcard.js';
import { esc, placeTip, press, segmented } from './markup.js';
import { compareGroup, compareMembers, filmsTogether, watchTogether } from './compare.js';
import { compareView, groupCompareView, memberName, memberPicture, memberPill, posterShelf, slotOf, watchCard, wireCompareTips } from './compare-view.js';
import { personality } from './personality.js';
import { personalityCard, wirePersonality } from './personality-view.js';
import { MAX_MEMBERS, USERNAME, openComparePicker, rememberCompareName } from './compare-picker.js';
import { gameNightSlot, mountGameNight, selectedMode } from './game-night-view.js';
import { partyPage, posterWall } from './party-view.js';
import { logoMark } from './logo.js';
import { createDoorMotion } from './door-motion.js';

// ?lang=fr|en and ?theme=light|dark override the browser's choice.
const params = new URLSearchParams(location.search);
const lang = pickLang([params.get('lang'), ...(navigator.languages || [navigator.language])].filter(Boolean));
const appearance = document.documentElement.dataset;
const PALETTES = ['blue', 'orange', 'green'];
function readPreference(name) {
  try { return localStorage.getItem(`statsboxd-${name}`); } catch { return null; }
}
function writePreference(name, value) {
  try { localStorage.setItem(`statsboxd-${name}`, value); } catch { /* Keep the choice for this visit. */ }
}
function setPreference(name, value) {
  appearance[name] = value;
  writePreference(name, value);
}
const themeAsked = [params.get('theme'), readPreference('theme')].find((t) => /^(light|dark)$/.test(t || ''));
if (themeAsked) appearance.theme = themeAsked;
const savedPalette = readPreference('palette');
appearance.palette = PALETTES.includes(savedPalette) ? savedPalette : 'blue';
const T = STRINGS[lang];
// The quiet mark beside a page's title while a page drawn from this browser's kept copy is read again.
const updatingMark = `<span class="muted updating" id="updating" role="status">${esc(T.updating)}</span>`;
// Keep the original key so film and people sheets share the choice already saved by this browser.
const SHEET_VIEW = 'filmSheetView';
let sheetView = readPreference(SHEET_VIEW) === 'list' ? 'list' : 'poster';
// The relay: the page's own server (RELAY empty), or the Cloudflare Worker config.js names when
// the page is published on a static host.
const RELAY = RELAY_SET && !RELAY_SET.endsWith('/') ? RELAY_SET + '/' : RELAY_SET;
const api = (p) => RELAY + p;
const locale = T.locale;
document.documentElement.lang = T.htmlLang;

const app = document.getElementById('app');
const nf = new Intl.NumberFormat(locale);
const n = (x) => nf.format(x);
const r2 = (x) => new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(x);
const r1 = (x) => new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(x);
const stars = (x) => (x == null ? '–' : r2(x) + T.star);
const ratedLine = (r) => T.ratedLine(stars(r.avg), r.rated);
const half = (x) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(x);
const dateLong = (iso) => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso + 'T12:00:00Z'));
// The day of a time (ms) in the visitor's own time zone, as an ISO date.
const localDay = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const monthYear = (iso) => new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso + 'T12:00:00Z'));
const monthShort = (m) => new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, m, 15))).replace(/\.$/, '');
const monthName = (m) => new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, m, 15)));
const regions = new Intl.DisplayNames([locale], { type: 'region' });
const country = (code) => { try { return regions.of(code) || code; } catch { return code; } };
const languages = new Intl.DisplayNames([locale], { type: 'language' });
const language = (code) => { try { const l = languages.of(code) || code; return l[0].toLocaleUpperCase(locale) + l.slice(1); } catch { return code; } };
const film = (f) => `${esc(f.name)}${f.year ? ` <small>${f.year}</small>` : ''}`;

// ---------- pictures ----------

// TMDB pictures come straight from TMDB's image server.
const tmdbImg = (p, size = 'w185') => `https://image.tmdb.org/t/p/${size}${p}`;
const initials = (name) => String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
// A picture's place shows as a blank shape until it loads, then the picture fades in (style.css,
// .fade). Pictures this page already loaded are drawn marked .ok, so drawing the page again does
// not fade them a second time.
const loaded = new Set();
const shown = (src) => (loaded.has(src) ? ' ok' : '');
document.addEventListener('load', (e) => {
  const t = e.target;
  if (t.tagName !== 'IMG') return;
  loaded.add(t.getAttribute('src'));
  if (t.classList.contains('ok')) return;
  t.classList.add('ok');
  if (!t.closest('.posters[aria-busy], .fs-art:has(.wipe-out)')) t.classList.add('fade');
}, true);
// Loads pictures ahead of drawing them, so they show at once. It waits at most `ms`.
const preload = (paths, ms) => new Promise((done) => {
  const srcs = [...new Set(paths.filter(Boolean).map((p) => tmdbImg(p)))].filter((src) => !loaded.has(src));
  let left = srcs.length;
  if (!left) return done();
  const timer = setTimeout(done, ms);
  for (const src of srcs) {
    const img = new Image();
    img.onload = img.onerror = () => { if (img.complete && img.naturalWidth) loaded.add(src); if (--left === 0) { clearTimeout(timer); done(); } };
    img.src = src;
  }
});
// While TMDB is still being asked, a film it has not answered yet keeps an empty poster's place.
let waiting = false;
// The films a poster's sheet moves through with its arrows (a card's films), and that card's title.
let reels = [];
const reel = (title, films, compareRatings) => reels.push({ title, films, compareRatings }) - 1;
const missingArt = (name) => `<span class="po none"><span>${esc(name)}</span></span>`;
const missingPhoto = (name) => `<span class="ph ini" aria-hidden="true">${esc(initials(name))}</span>`;
// Keep the rank inside the art without adding a trigger or repeating the number in its name.
const rankedArt = (art, rank) => rank == null ? art : `<span class="sr">${esc(T.placement(rank))}:</span><span class="ranked-art">${art}<span class="poster-rank" aria-hidden="true" style="--rank-digits:${String(rank).length}">${rank}</span></span>`;
// A failed image uses the same fallback as one without an image path.
document.addEventListener('error', (e) => {
  const img = e.target;
  if (img.tagName !== 'IMG' || img.classList.contains('wipe-out')) return;
  const name = img.closest('.year-card .pob')?.title || img.dataset.filmArt;
  if (name) img.outerHTML = missingArt(name);
  else if (img.dataset.personArt != null) img.outerHTML = missingPhoto(img.dataset.personArt);
  else if (img.dataset.memberInitial != null) img.replaceWith(img.dataset.memberInitial);
}, true);
// A film's art: its TMDB poster at `size`, an empty poster's place while TMDB has not answered
// for it (`pending`), or its title on a blank poster. `sheet` names the film on the picture, so a
// picture that fails to load falls back to its title.
const filmArt = (f, { size, lazy = true, sheet = false, pending = waiting } = {}) => {
  const src = f && f.tmdb && f.tmdb.poster && tmdbImg(f.tmdb.poster, size);
  return src
    ? `<img class="po${shown(src)}" src="${src}" alt="${esc(f.name)}${f.year ? ` (${f.year})` : ''}"${lazy ? ' loading="lazy"' : ''}${sheet ? ` data-film-art="${esc(f.name)}"` : ''}>`
    : pending && f && f.tmdb === undefined ? '<span class="po"></span>'
      : missingArt(f.name);
};
// The button that opens the sheet of film `i` in reel `r` (the page's one click handler reads
// data-r and data-i), around `inner`; `attrs` adds its name.
const filmTrigger = (r, i, cls, inner, attrs = '') => `<button type="button" class="${cls}" data-r="${r}" data-i="${i}" aria-haspopup="dialog"${attrs}>${inner}</button>`;
// A poster: its art, and with a reel (`r`) inside the trigger for its film at `i` when known.
const poster = (f, r, i, { label, caption = '', sheet = false, rank } = {}) => {
  const art = filmArt(f, { sheet });
  return r == null ? art : filmTrigger(r, i ?? reels[r].films.indexOf(f), 'pob', `${rankedArt(art, rank)}${caption}`,
    label ? ` aria-label="${esc(label)}"` : ` title="${esc(f.name)}"`);
};
// A film's row: its trigger holding an optional rank and art, the title with its `line` in a
// `body` (tag.class, each list's own), then an optional trailing rating or vote count.
const filmRow = ({ r, i, cls, rank, art = '', body = 'span', title, line = '', trailing }) => {
  const [tag, ...classes] = body.split('.');
  return filmTrigger(r, i, cls, `${rank == null ? '' : `<span class="rk">${rank}</span>`}${art}<${tag}${classes.length ? ` class="${classes.join(' ')}"` : ''}>${title}${line}</${tag}>${trailing == null ? '' : `<span class="c num">${trailing}</span>`}`);
};
// `load` false draws the person's initials instead of their photo (past each ranking's first 20).
const photo = (p, load = true) => (p.photo && load
  ? `<img class="ph${shown(tmdbImg(p.photo))}" src="${tmdbImg(p.photo)}" alt="" loading="lazy" data-person-art="${esc(p.name)}">`
  : missingPhoto(p.name));
const flag = (code) => `<img class="flag" src="flags/${esc(code.toLowerCase())}.svg" alt="">`;
// While TMDB is being asked, every film may still get a poster, so the posters keep their place.
const hasPosters = (list) => list.some((f) => f && (f.tmdb ? f.tmdb.poster : waiting && f.tmdb === undefined));
const withPoster = (list) => list.filter((f) => f && (f.tmdb ? f.tmdb.poster : waiting && f.tmdb === undefined));
// Posters in one row as wide as the card (.posters.row hides those that do not fit): at most
// ROW of them, which fills the widest card. `list` comes best rated first; films left unrated
// fill what is left of the row, best rated on TMDB first (with at least 50 votes, as elsewhere).
const ROW = 8;
const tmdbGrade = (f) => (f.tmdb && f.tmdb.votes >= MIN.gapVotes ? f.tmdb.vote : 0);
const posterRow = (list, title) => {
  const found = withPoster(list);
  const graded = found.filter((f) => f.rating).concat(found.filter((f) => !f.rating).sort((a, b) => tmdbGrade(b) - tmdbGrade(a)));
  const r = reel(title, graded);
  return `<div class="posters row">${graded.slice(0, ROW).map((f) => poster(f, r)).join('')}</div>`;
};
// A ranking in List view shows photos for the first PHOTOS people.
const PHOTOS = 20;
// The Most niche films card shows its first NICHE_SHOWN films and counts those under a limit of ratings on TMDB:
// NICHE_FEW when any film has fewer than that, otherwise NICHE_FALLBACK.
const NICHE_FEW = MIN.nicheVotes, NICHE_FALLBACK = 100, NICHE_SHOWN = 6;

// ---------- home ----------

let runId = 0;

// Letterboxd usernames are letters, digits and underscores; a profile link or @name works too.
const usernameOf = (v) => {
  const s = String(v || '').trim().replace(/^@/, '');
  const m = s.match(/letterboxd\.com\/([^/?#\s]+)/i);
  return (m ? m[1] : s).toLowerCase();
};

// Keep the comma separator literal in comparison links, without unescaping other query values.
const queryString = (q) => q.toString().replace(/(^|&)u=([^&]*)/, (_, sep, value) => `${sep}u=${value.replaceAll('%2C', ',')}`);

const SITE = new URL('.', document.baseURI);
const GAME_PAGE = new URL('game-night/', SITE);
const partyAddress = () => new URLSearchParams(location.search).has('party') || location.pathname === GAME_PAGE.pathname;

// A member or ordered comparison owns the `u` parameter. Home drops it and any legacy `z`.
function userAddress(user) {
  const q = new URLSearchParams(location.search);
  q.delete('u');
  q.delete('z');
  if (user) {
    q.delete('requestedBy');
    q.set('u', Array.isArray(user) ? user.join(',') : user);
  }
  const qs = queryString(q);
  return SITE.pathname + (qs ? '?' + qs : '');
}

function setUser(user) {
  const address = userAddress(user);
  if (address !== location.pathname + location.search + location.hash) history.replaceState(null, '', address);
}

// The logo (public/logo.js), sized in em by .mark, so it is as tall as the name beside it.
const LOGO = logoMark();
// The logo opens Color palette; the name beside it is a link to the home page, the page's own address
// without a query (https://statsboxd.pavloffulysse.com/ once published).
const logoButton = () => `<button type="button" class="logo-button" id="palette" aria-haspopup="dialog" aria-label="${esc(T.paletteTitle)}" title="${esc(T.paletteTitle)}">${LOGO}</button><a class="logo-name" href="${esc(SITE.pathname)}">${esc(APP_NAME)}</a>`;

// Under the two cards, one of the results page's drawings, picked at random and swapped for another
// every 5 seconds (home()), on a made-up member's films (public/sample.js), marked as a sample: a
// podium of actors or directors, the map of directors' countries, the best rated genres or the decades.
const PEEKS = [
  () => ({ k: T.actors, t: T.bestRatedP, html: podium(SAMPLE.actors.best, ratedLine, {}) }),
  () => ({ k: T.actors, t: T.mostSeenP, html: podium(SAMPLE.actors.most, (r) => T.films(r.n), {}) }),
  () => ({ k: T.directors, t: T.bestRatedP, html: podium(SAMPLE.directors.best, ratedLine, {}) }),
  ...(SAMPLE.directors.low.length ? [() => ({ k: T.directors, t: T.lowRatedP, html: podium(SAMPLE.directors.low, ratedLine, {}) })] : []),
  () => ({ k: T.countries, t: T.mapTitle, html: worldMap(SAMPLE.countries.most.map(([id, k]) => ({ id, n: k }))) }),
  () => {
    const g = SAMPLE.genres.best, name = (id) => T.genreNames[id] || String(id);
    return { k: T.genres, t: T.bestRatedP, html: `<div class="lead"><span class="mid">${esc(name(g[0].id))}</span><span class="sub">${esc(T.onRated(stars(g[0].avg), g[0].rated))}</span></div>
      ${ranked(g.slice(1).map((r) => ({ name: esc(name(r.id)), value: esc(ratedLine(r)) })), 4, { start: 2 })}` };
  },
  () => {
    const d = SAMPLE.decades, top = d.reduce((a, b) => (b.n > a.n ? b : a));
    return { k: T.decades, t: T.theDecade(top.decade), html: bars(d.map((x) => ({ v: x.n, l: T.decadeShort(x.decade) })), 250) };
  },
];
let peekAt = -1, peekTimer = 0;
const SAMPLE_COUNTRIES = new Map(SAMPLE.countries.most.map(([id, k]) => [id, { n: k }]));
function peek() {
  // Another sample than the one shown.
  peekAt = (peekAt + 1 + Math.floor(Math.random() * (PEEKS.length - 1))) % PEEKS.length;
  return peekHtml(peekAt);
}
function peekHtml(i) {
  const p = PEEKS[i]();
  return `<div class="head"><div><div class="k"><span class="tag">${esc(T.sample)}</span>${esc(p.k)}</div><div class="pt">${esc(p.t)}</div></div>
    <button type="button" class="btn2" id="peekagain">${esc(T.anotherSample)}</button></div><div class="pb">${p.html}</div>`;
}

const doorMotion = createDoorMotion(app);
// Only entries opened by a door in this document can shrink back to it. Reloads and invite links
// render normally, even if a restored history entry still carries the old door state.
const doorSession = performance.timeOrigin;
let activeDoor;
const plainClick = (event) => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
const doorPage = {
  stats: { title: ':scope > h1', content: ':scope > :not(h1)', page: '.home:not(.doors)' },
  party: { title: '.pt-hero-title', content: ':scope > header, :scope > footer, .pt-hero > :not(h1), .pt-poster-wall', page: '.party[data-screen="choose"]' },
};
function moveDoor(kind, render, reverse = false, scroll = 0) {
  const { title, content } = doorPage[kind];
  doorMotion.move({ reverse, render, scroll,
    findDoor: (root) => root.querySelector(`#door-${kind}`)?.closest('.door'),
    findTitle: (page) => page.querySelector(title),
    pageContent: (page) => page.querySelectorAll(content),
  });
}
function atDoorDestination() {
  return activeDoor && app.firstElementChild?.matches(doorPage[activeDoor.kind].page) ? activeDoor : null;
}
app.addEventListener('click', (event) => {
  if (!event.target.closest('.logo-name') || !plainClick(event) || !atDoorDestination()) return;
  event.preventDefault();
  history.back();
});

// The home page opens on two doors of equal weight: Your film stats, over the sample's decades
// chart, and the Movie games party, over the party page's drifting poster rows (posterWall). Show my
// stats opens the two ways to read a history (homeWays()) in place, kept in history.state so Back
// returns to the doors. A message for those cards (`error`), a username typed there or a comparison
// invite (?requestedBy=) opens them directly.
function home(error, typed = '', where = 'user') {
  const asker = new URLSearchParams(location.search).get('requestedBy');
  if (error || typed || asker || history.state?.homeStep === 'stats') return homeWays(error, typed, where, asker);
  runId++;
  arrive(null);
  setUser(null);
  reels = [];
  clearTimeout(peekTimer);
  const d = SAMPLE.decades;
  app.innerHTML = `<main class="home doors">
    <div class="corner">${themeButton()}</div>
    <h1 class="logo">${logoButton()}</h1>
    <div class="door-pair">
      <section class="door" aria-labelledby="door-stats">
        <div class="door-chart" aria-hidden="true">${bars(d.map((x) => ({ v: x.n, l: T.decadeShort(x.decade) })), 180)}</div>
        <h2 id="door-stats">${esc(T.homeStats)}</h2>
        <button type="button" class="btn" id="show-stats">${esc(T.homeStatsGo)}</button>
      </section>
      <section class="door door-party" aria-labelledby="door-party">
        ${posterWall({ esc, tmdbImg })}
        <h2 id="door-party">${esc(T.party.title)}</h2>
        <a class="btn2" href="${esc(GAME_PAGE.pathname)}" aria-describedby="door-party">${esc(T.party.play)}</a>
      </section>
    </div>
  </main>`;
  wireAppearance();
  document.getElementById('show-stats').addEventListener('click', () => openDoor('stats'));
  app.querySelector('.door-party a').addEventListener('click', (event) => {
    if (!plainClick(event)) return;
    event.preventDefault();
    openDoor('party', '?party');
  });
}
function openDoor(kind, url = location.href) {
  const fromDoor = { kind, session: doorSession, home: location.href, scroll: window.scrollY };
  const state = kind === 'stats' ? { homeStep: 'stats', fromDoor } : { fromDoor };
  history.pushState(state, '', url);
  activeDoor = fromDoor;
  moveDoor(kind, kind === 'stats' ? openStats : openParty);
  const title = app.firstElementChild.querySelector(doorPage[kind].title);
  title.tabIndex = -1;
  title.focus({ preventScroll: true });
}
function openStats() { homeWays(); }

// `error` shows in the card it is about: under the username field (`where` "user"), or under the
// .zip card's button ("zip").
function homeWays(error, typed = '', where = 'user', asker = null) {
  runId++;
  arrive(null);
  setUser(null);
  reels = [];
  const err = (w) => (error && where === w ? `<p class="err" id="err-${w}" role="alert">${esc(error)}</p>` : '');
  // The .zip card (public/zipcard.js), which Add more data also shows in front of a results page.
  app.innerHTML = `<main class="home">
    <div class="corner">${themeButton()}</div>
    <div class="logo">${logoButton()}</div>
    <h1 tabindex="-1">${esc(T.homeH1)}</h1>
    <div class="ways">
      <section class="way drop" id="drop" aria-labelledby="way-zip">
        <h2 id="way-zip">${esc(T.zipTitle)}</h2>
        ${USERNAME.test(asker || '') ? `<p class="sub">${esc(T.compare.askedBy(asker))}</p>` : ''}
        ${zipSteps(T, { fileId: 'file', error: where === 'zip' ? error : '' })}
      </section>
      <section class="way" aria-labelledby="way-user">
        <div><h2 id="way-user">${esc(T.userTitle)}</h2><p class="sub">${esc(T.userSub)}</p></div>
        <div class="field"><form class="act user" id="userform"><label class="sr" for="user">${esc(T.userLabel)}</label>
          <input id="user" name="user" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${esc(T.userPlaceholder)}" value="${esc(typed)}"${error && where === 'user' ? ' aria-invalid="true" aria-describedby="err-user"' : ''}>
          <button type="submit" class="btn2">${esc(T.userGo)}</button></form>${err('user')}</div>
      </section>
    </div>
    <p class="fine">${esc(T.fine)}</p>
    <section class="peek" id="peek" aria-label="${esc(T.sampleLabel)}">${peek()}</section>
  </main>`;
  wireAppearance();
  // A new sample every 5 seconds, waiting while the pointer is over it (the map lights the country
  // under it, as on the results page); Another sample shows one at once and starts the 5 seconds again.
  // Only the kicker word, the title and the drawing change (sample-swap.js), and the sample keeps the
  // tallest sample's height at its width, so the page never moves.
  const peekEl = document.getElementById('peek');
  let over = false;
  const later = () => { clearTimeout(peekTimer); peekTimer = setTimeout(() => peekEl.isConnected && !over && swap(), 5000); };
  const wirePeek = () => { const map = peekEl.querySelector(':scope > .pb .map'); if (map) wireMap(map, SAMPLE_COUNTRIES); };
  const sw = createSampleSwap({ reduced: matchMedia('(prefers-reduced-motion: reduce)').matches, locale });
  const all = PEEKS.map((_, i) => peekHtml(i));
  let width = 0;
  const hold = () => { width = peekEl.offsetWidth; sw.hold(peekEl, all); };
  hold();
  if (document.fonts) document.fonts.ready.then(() => peekEl.isConnected && hold());
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => { if (peekEl.isConnected && peekEl.offsetWidth !== width) hold(); }).observe(peekEl);
  const swap = () => {
    sw.swap(peekEl, peek());
    wirePeek();
    later();
  };
  wirePeek();
  later();
  peekEl.addEventListener('pointerenter', () => { over = true; });
  peekEl.addEventListener('pointerleave', () => { over = false; later(); });
  peekEl.addEventListener('click', (e) => {
    if (!e.target.closest('#peekagain')) return;
    swap();
  });
  document.getElementById('userform').addEventListener('submit', (e) => {
    e.preventDefault();
    loadUser(document.getElementById('user').value, { fromHome: true });
  });
  document.getElementById('file').addEventListener('change', (e) => e.target.files[0] && load(e.target.files[0]));
}

// The light/dark button, beside the other buttons: it switches away from the theme shown now.
const darkNow = () => (appearance.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
const themeButton = () => `<button type="button" class="btn2 theme" id="theme" aria-label="${esc(darkNow() ? T.themeLight : T.themeDark)}" title="${esc(darkNow() ? T.themeLight : T.themeDark)}">${darkNow()
  ? '<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><circle cx="10" cy="10" r="4" fill="currentColor"/><g stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M10 1.5v2M10 16.5v2M1.5 10h2M16.5 10h2M4 4l1.4 1.4M14.6 14.6 16 16M4 16l1.4-1.4M14.6 5.4 16 4"/></g></svg>'
  : '<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M16.5 12.6A7 7 0 0 1 7.4 3.5a7 7 0 1 0 9.1 9.1z" fill="currentColor"/></svg>'}</button>`;
function wireTheme() {
  const b = document.getElementById('theme');
  if (!b) return;
  b.addEventListener('click', () => {
    const next = darkNow() ? 'light' : 'dark';
    setPreference('theme', next);
    b.outerHTML = themeButton();
    wireTheme();
    document.getElementById('theme').focus();
  });
}

function wireAppearance() {
  wireTheme();
  document.getElementById('palette').addEventListener('click', () => openDetail({
    title: T.paletteTitle,
    cls: 'palette-picker',
    html: `<ul class="palette-options">${PALETTES.map((value) =>
      `<li><button type="button" class="palette-option" data-palette="${value}" aria-pressed="${value === appearance.palette}">${esc(T.palettes[value])}${CHECK_ICON}</button></li>`).join('')}</ul>`,
  }));
}

// A file dropped anywhere on the page is read, and the browser never opens the .zip itself.
// While a file is dragged over the page, the .zip card says where to drop it: the home page's, or
// the one Add more data shows in front of a results page. Without either, a dropped file is still
// read, and the file read replaces the page, so the card in front closes (load()). A comparison and
// a Game night party are the exceptions: each is left only by its own links, so a file dropped on
// it is read only by a member's .zip card in front of it (the card's `onFile`), which says what
// becomes public and checks whose .zip it is, and a drop anywhere else does nothing. On a party,
// that is a drop on the card itself: the dimmed page around it (the dialog element, as a click
// there closes it) does nothing either.
// The page counts
// enters and leaves, since each element the pointer crosses sends its own pair. A cancelled drag
// (Escape) may send no last leave, but it stops the dragover events the browser sends at least
// every 350 ms or so (HTML's drag-and-drop model), so the card also goes back a second after they stop.
const dragsFile = (e) => !!e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
let dragDepth = 0, dragQuiet = 0;
function showDrop(on) {
  clearTimeout(dragQuiet);
  // A file dragged over Home's two doors opens the .zip card to drop it on.
  if (on && app.querySelector('.home.doors')) openStats();
  if (on) dragQuiet = setTimeout(() => showDrop(false), 1000); else dragDepth = 0;
  for (const drop of document.querySelectorAll('#drop, dialog.zipcard')) drop.classList.toggle('over', on);
}
window.addEventListener('dragenter', (e) => { if (!dragsFile(e)) return; e.preventDefault(); dragDepth++; showDrop(true); });
window.addEventListener('dragover', (e) => { if (!dragsFile(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; showDrop(true); });
window.addEventListener('dragleave', (e) => { if (!dragsFile(e)) return; if (--dragDepth <= 0) showDrop(false); });
window.addEventListener('drop', (e) => {
  if (!dragsFile(e)) return;
  e.preventDefault();
  showDrop(false);
  const f = e.dataTransfer.files[0];
  const card = dlg?.open ? trail[trail.length - 1] : null;
  if (!f) return;
  const party = partyAddress();
  if (card?.onFile) { if (!party || e.target !== dlg) card.onFile(f); }
  else if (!compareShown() && !party) load(f);
});

// A .zip, read in the browser. It is kept under its username (public/history.js, public/kept.js)
// and the page takes that member's address, ?u=<username>, joined with their RSS feed: the same
// address whether the username or the .zip came first.
async function load(file) {
  const run = ++runId;
  closeDetail();
  document.querySelector('dialog.cmp-field[open]')?.close();
  const query = new URLSearchParams(location.search);
  const was = query.get('u');
  app.innerHTML = `<div class="load" role="status">${esc(T.reading)}</div>`;
  let record, s;
  try {
    record = await readExport(file);
    s = recordStats(record);
  } catch (e) {
    console.error(e);
    if (run !== runId) return;
    return home(exportError(e), '', 'zip');
  }
  if (run !== runId) return;
  // An export without a username has no address: it shows for this visit only.
  if (!record.user) {
    setUser(null);
    return show(s, run);
  }
  const exports = await openExports();
  const kept = !!exports && await exports.put(record.user, record);
  if (run !== runId) return;
  rememberCompareName(record.user);
  setUser(record.user);
  app.innerHTML = `<div class="load" role="status">${esc(T.readingFeed(record.user))}</div>`;
  const { stats } = await readMember(record.user, { record, exports: kept ? exports : null,
    other: was && usernameOf(was) !== record.user, alive: () => run === runId });
  if (run !== runId) return;
  show(stats, run);
}

// What the browser keeps of a Letterboxd export .zip (public/history.js makeRecord).
async function readExport(file) {
  const zip = await readZip(await file.arrayBuffer());
  const files = {};
  for (const f of FILES) { const name = pickFile(zip.names, f); files[f] = name ? await zip.text(name) : ''; }
  const liked = pickLiked(zip.names);
  files[LIKED_FILMS] = liked ? await zip.text(liked) : '';
  files.lists = listFiles(zip.names).length;
  return makeRecord(files, file.name);
}

function exportError(e) {
  const m = String(e && e.message);
  return m === 'not_zip' ? T.errNotZip : m === 'empty_export' ? T.errEmpty : T.errOther;
}

const ownerKeyName = (user) => `statsboxd-history-owner:${user.toLowerCase()}`;
function ownerKey(user) {
  try { return localStorage.getItem(ownerKeyName(user)); } catch { return null; }
}
const ownerHeaders = (key) => key ? { Authorization: `Bearer ${key}` } : {};

// The relay's feed answer for `user`: their RSS entries and any published history (copy), or
// { error }. `raw` is the answer as the relay sent it, which openMembers keeps.
async function readFeed(user, signal) {
  try {
    const r = await fetch(api(`api/rss/${encodeURIComponent(user)}`), { headers: ownerHeaders(ownerKey(user)), signal });
    if (r.status === 404) return { error: 'not_found' };
    if (!r.ok) throw new Error(`rss ${r.status}`);
    return (await feedOf(await r.json())) || { error: 'failed' };
  } catch (e) {
    console.error(e);
    return { error: 'failed' };
  }
}

// A feed answer, read the same way from the relay or from this browser's kept copy; null when it
// holds neither entries nor a history the page can read.
async function feedOf(raw) {
  const feed = { ...raw, raw };
  if (feed.history) {
    try { feed.copy = await decodeHistory(fromBase64(feed.history), feed.historyTail && fromBase64(feed.historyTail)); } catch (e) { console.error(e); }
  }
  return feed.copy || Array.isArray(feed.entries) ? feed : null;
}

// A feed answer worth drawing again on the next visit: the relay read both the diary and any history.
const keepsWell = (feed) => Array.isArray(feed.entries) && !feed.refreshFailed && !feed.historyUnavailable && (!feed.history || !!feed.copy);
const sameAnswer = (a, b) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b);

// The member as this browser last read them (public/kept.js openMembers), drawn while the relay is
// asked again: null when nothing is kept. Nothing is written or published from it.
async function keptMember(user, { exports, record, members, ...opts } = {}) {
  const kept = await members?.get(user);
  const feed = kept && await feedOf(kept.v);
  if (!feed) return null;
  const local = record || await exports?.get(user);
  return { ...(await memberFrom(user, local, feed, { ...opts, exports, write: false })), raw: kept.v };
}

// `preferShared` (a comparison) takes the member's published copy over a .zip this browser keeps,
// so everyone on the link compares the same history. `signal` bounds the feed's read. With
// `members`, a full answer is kept for the next visit, and when the relay cannot be read the kept
// answer stands in (stats.staleAt: when it was read).
async function readMember(user, { exports, record, members, signal, alive = () => true, ...opts } = {}) {
  const local = record || await exports?.get(user);
  let feed = await readFeed(user, signal), staleAt = null;
  if (!alive()) return { error: 'failed' };
  if (members && !feed.error && keepsWell(feed)) await members.put(user, feed.raw);
  else if (members && feed.error === 'not_found') await members.forget(user);
  else if (members && feed.error) {
    const kept = await members.get(user);
    const old = kept && await feedOf(kept.v);
    if (old) { feed = old; staleAt = kept.t; }
  }
  if (!alive()) return { error: 'failed' };
  const member = { ...(await memberFrom(user, local, feed, { ...opts, exports })), raw: feed.raw };
  if (member.stats && staleAt) member.stats.staleAt = staleAt;
  return member;
}

// The member from their kept .zip (`local`) and the feed answer, as readMember describes; `write`
// keeps the .zip joined with newer entries.
async function memberFrom(user, local, feed, { exports, other = false, exportOnly = false, requireArchive = false, preferShared = false, write = true }) {
  if (local?.v === HISTORY_VERSION && !(preferShared && feed.copy)) {
    const j = Array.isArray(feed.entries) ? joinFeed(local, feed.entries) : { record: local, added: [] };
    if (write && exports && (j.added.length || j.record.gap !== local.gap)) await exports.put(user, j.record);
    const stats = recordStats(exportOnly ? { ...j.record, added: [], gap: false } : j.record);
    Object.assign(stats.zip, { user, kept: !!exports, other, feedFailed: !exportOnly && !Array.isArray(feed.entries) });
    stats.exportRecord = j.record;
    // An export the relay does not have yet is published (publishExport): a newer one than its
    // public copy, or the same one with its watchlist, even an empty one, where the public copy was
    // published before watchlists were. Another browser's publication of the same export is kept.
    const exported = (r) => r.at || r.date || '';
    stats.publishNeeded = !feed.copy || exported(local) > exported(feed.copy)
      || (exported(local) === exported(feed.copy) && Array.isArray(j.record.wanted) && !feed.copy.wanted);
    return { stats, source: 'zip' };
  }
  if (feed.error) return { error: feed.error };
  if (feed.copy) {
    const stats = sharedStats(feed.copy, user, { exportOnly });
    Object.assign(stats.zip, { user, shared: true, name: feed.name || user, feedFailed: !exportOnly && (!feed.entries || feed.refreshFailed) });
    return { stats, source: 'shared' };
  }
  if (requireArchive) return { error: feed.history || feed.historyUnavailable || feed.refreshFailed ? 'failed' : 'missing_zip' };
  if (!feed.entries.length) return { error: 'empty_feed' };
  return { stats: feedStats(feed), source: 'feed' };
}

// `top` scrolls to the page's top; without `relay` (a member's kept copy, drawn while the relay is
// asked again) TMDB comes only from this browser's kept films and nothing is published.
function show(s, run, { top = true, relay = true } = {}) {
  s.run = run;
  s.prog = { done: 0, total: lookups(s).length };
  if (top) window.scrollTo(0, 0); // first, so the arrival sees the results' first screen
  render(s);
  s.lookupDone = enrich(s, run, { relay });
  if (relay) publishExport(s);
}

// The relay's new answer for a member page drawn from its kept copy (`s`). The same answer, or the
// kept one again when the relay could not be read, keeps the page as drawn, its Updating mark gone,
// and lets the TMDB lookup ask the relay for what the kept films lacked; a newer answer is drawn in
// its place, where the page is scrolled.
function refreshMember(s, member) {
  s.updating = false;
  if (sameAnswer(s.raw, member.raw)) {
    s.staleAt = member.stats.staleAt;
    if (s.staleAt) render(s);
    else document.getElementById('updating')?.remove();
    if (!s.whole) {
      s.run = ++runId;
      s.prog = { done: 0, total: lookups(s).length };
      s.lookupDone = enrich(s, s.run);
    } else findWanted(s);
    publishExport(s);
    return;
  }
  if (arrivalFor === s) arrivalFor = member.stats;
  show(member.stats, ++runId, { top: false });
}

function memberError(error, user, limited) {
  if (error === 'not_found') return T.errNoUser(user);
  if (error === 'empty_feed') return T.errEmptyFeed(user);
  return limited ? T.errLimit(limitWhen()) : T.errFeed;
}

async function loadUser(typed, { fromHome = false } = {}) {
  const user = usernameOf(typed);
  if (!USERNAME.test(user)) return home(T.errBadUser, typed);
  rememberCompareName(user);
  const run = ++runId;
  if (!fromHome) setUser(user);
  app.innerHTML = `<div class="load" role="status">${esc(T.readingFeed(user))}</div>`;
  // A member this browser read before shows at once from its kept copy, marked Updating, while the
  // relay is asked again (public/kept.js openMembers).
  const [exports, members] = await Promise.all([openExports(), openMembers()]);
  if (run !== runId) return;
  let early = null, member;
  try { early = await keptMember(user, { exports, members }); } catch (e) { console.error(e); }
  if (run !== runId) return;
  if (early?.stats) {
    if (fromHome) history.pushState(null, '', userAddress(user));
    Object.assign(early.stats, { updating: true, raw: early.raw });
    show(early.stats, run, { relay: false });
  }
  try { member = await readMember(user, { exports, members, alive: () => run === runId }); }
  catch (e) { console.error(e); member = { error: 'failed' }; }
  if (run !== runId) return;
  if (early?.stats && member.stats) refreshMember(early.stats, member);
  else if (member.error) {
    const limited = member.error === 'failed' && await relayRefuses();
    if (run === runId) home(memberError(member.error, user, limited), user);
  } else {
    // Only a successful Home submission adds an entry; errors stay on the original Home entry.
    if (fromHome) history.pushState(null, '', userAddress(user));
    show(member.stats, run);
  }
}

// Add more data, left of Share on a page from the RSS feed alone: the home page's .zip card, in
// front of the page. The file chosen there, or dropped anywhere on the page, is read as on the home
// page (load()). A page from a .zip or a published history has no Add more data.
// Add more data's card, which a comparison also shows for a member without a .zip: what the .zip
// publishes, said before the file is chosen, then the export's steps (`state` as zipSteps takes it).
const zipSheet = (state) => `<p class="sub zip-public">${esc(T.zipPublic)}</p>${zipSteps(T, state)}`;

function addMore() {
  openDetail({ cls: 'zipcard', title: T.zipTitle, html: zipSheet() });
}

// ---------- TMDB and Wikidata, through the relay ----------

// The films to find on TMDB: every film, and any favourites outside them.
const lookups = (s) => s.films.concat(s.favourites.filter((f) => !s.films.includes(f)));

// The decade the Decades card is about: the one with the most films.
const topDecade = (s) => (s.decades.length ? s.decades.reduce((a, b) => (b.n > a.n ? b : a)) : null);

// The films whose posters the results page shows before TMDB's stats (favourites, the year,
// release years, the decade, five stars), in page order, with a few more for films TMDB has no
// poster for. They are found first and drawn at once; the other films follow.
function shownFirst(s) {
  const spare = 4, ry = s.releaseYears, dec = topDecade(s);
  return [...new Set([
    ...s.favourites,
    ...(s.year ? s.year.top.slice(0, 8 + spare) : []),
    ...(ry.most[0] ? ry.most[0].films.slice(0, ROW + spare) : []),
    ...(ry.best[0] ? ry.best[0].films.slice(0, ROW + spare) : []),
    ...(ry.low[0] ? ry.low[0].worst.slice(0, ROW + spare) : []),
    ...(dec ? dec.films.slice(0, ROW + spare) : []),
    ...s.fiveStars.slice(0, 10 + spare),
  ])];
}

async function postJson(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw Object.assign(new Error(`${url} ${r.status}`), { status: r.status });
  return r.json();
}

// The worker's free plan sometimes refuses a call (503, error 1102, with no CORS header, so the
// browser sees a failed request): such a call is sent once more, a moment later.
async function postAgain(url, body) {
  try {
    return await postJson(url, body);
  } catch (e) {
    if (e.status && e.status !== 503) throw e;
    await new Promise((ok) => setTimeout(ok, 300));
    return postJson(url, body);
  }
}

const filmRelay = (status) => relayLookup(status, (films) => postAgain(api('api/films'), { retry: true, films: films.map((f) => ({ name: f.name, year: f.year, tmdb: f.ref })) }));

// The Cloudflare relay's free plan answers 100,000 calls a day, counted again at midnight UTC.
// Past that, Cloudflare answers every call itself with error 1027 (its Workers limits page),
// reported as status 429 with the body "error code: 1027". That answer may carry no CORS header,
// and the browser then sees a failed request instead. So the relay counts as refusing when its
// status call answers 429, or fails outright while the browser is online. The page's own server
// (no RELAY) has no such limit.
async function relayRefuses() {
  if (!RELAY || navigator.onLine === false) return false;
  try { return (await fetch(api('api/status'), { cache: 'no-store' })).status === 429; } catch { return true; }
}

// When the day's calls are counted again (midnight UTC), in the visitor's own time.
function limitWhen() {
  const now = new Date();
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(reset);
  return T.limitWhen(time, reset.toDateString() !== now.toDateString());
}

// Directors' nationalities: the page's own table (public/nat/, from Wikidata, built by
// tools/build-nationalities.js), split by the last two digits of the TMDB person id, then the ones
// this browser kept (public/kept.js); the relay is asked only for people neither lists, and not at
// all once it stopped answering. Its answers are kept.
async function nationalities(ids, askRelay, kept) {
  const out = {};
  const shards = [...new Set(ids.map((id) => String(id % 100).padStart(2, '0')))];
  await Promise.all(shards.map(async (k) => {
    try {
      const table = await (await fetch(`nat/${k}.json`)).json();
      for (const id of ids) if (String(id % 100).padStart(2, '0') === k && id in table) out[id] = table[id] ? table[id].split(',') : [];
    } catch (e) { console.error(e); }
  }));
  if (kept) Object.assign(out, await kept.people(ids.filter((id) => !(id in out))));
  const missing = ids.filter((id) => !(id in out));
  if (missing.length && askRelay) {
    try {
      const { people } = await postAgain(api('api/people'), { ids: missing });
      Object.assign(out, people);
      if (kept) kept.keepPeople(people);
    } catch (e) { console.error(e); }
  }
  return out;
}

// The header's TMDB indicator follows each answer: its bar fills, its count and labels change.
function setProg(s, done) {
  s.prog.done = done;
  const el = document.getElementById('prog');
  if (!el) return;
  const { total } = s.prog, label = T.tmdbLoading(done, total);
  el.title = label;
  el.setAttribute('aria-valuenow', done);
  el.setAttribute('aria-valuetext', label);
  el.querySelector('.fill').style.transform = `scaleX(${total ? done / total : 1})`;
  el.querySelector('.now').textContent = `${n(done)} / ${n(total)}`;
}

// Without `relay`, only the films and people this browser kept are drawn: TMDB's stats show once they
// cover every film, and s.whole says they covered every director's nationalities too; what is
// missing waits for a later enrich with the relay.
async function enrich(s, run, { relay = true } = {}) {
  const list = lookups(s);
  let done = 0, found = 0;
  const count = (got) => {
    done += got.length;
    found += got.filter((f) => f.tmdb).length;
    setProg(s, done);
  };
  // The films this browser kept from earlier visits (public/kept.js), read in one transaction and
  // drawn at once; the relay is asked only for the others.
  const kept = await openKept();
  if (run !== runId) return;
  if (kept) count(await kept.films(list));
  if (run !== runId) return;
  const rest = list.filter((f) => f.tmdb === undefined);
  if (found && rest.length) render(s);
  if (!relay && rest.length) return;

  let limited = false, stopped = false;
  if (rest.length) {
    let st = null, refused = false;
    try { st = await (await fetch(api('api/status'))).json(); } catch { st = null; refused = await relayRefuses(); }
    if (run !== runId) return;
    if (!st || !st.tmdb) {
      // Past the relay's daily limit, the kept films still show.
      if (!found) { s.prog = null; s.note = refused ? T.tmdbLimit(limitWhen()) : T.tmdbOff; return render(s); }
      limited = refused;
      stopped = true;
    } else {
      // public/lookup.js sends the films in as few calls as the relay takes, and stops after three
      // failed calls in a row, keeping what it found.
      const relay = filmRelay(st);
      const opts = {
        alive: () => run === runId,
        onAnswer: (got) => { count(got); if (kept) kept.keepFilms(got); },
      };
      // The posters the page shows first, drawn as soon as they are found; then every other film.
      const todo = new Set(rest);
      const first = shownFirst(s).filter((f) => todo.has(f));
      const firstSet = new Set(first);
      await relay.find(first, opts);
      if (run !== runId) return;
      if (found) render(s);
      await relay.find(rest.filter((f) => !firstSet.has(f)), opts);
      // Calls that failed may mean the relay reached its daily limit along the way.
      limited = relay.failed > 0 && await relayRefuses();
      stopped = relay.stopped;
      if (run !== runId) return;
      if (!found) { s.prog = null; s.note = limited ? T.tmdbLimit(limitWhen()) : T.tmdbFail; return render(s); }
    }
  }

  // While the directors' nationalities load, the indicator stays full.
  setProg(s, list.length);
  const ids = [...new Set(s.films.flatMap((f) => (f.tmdb ? f.tmdb.directors.map((d) => d.id) : [])))];
  const people = await nationalities(ids, !stopped && relay, kept);
  if (run !== runId) return;
  // Directors' nationalities this browser lacks are asked when the relay is.
  const lacking = !relay && !ids.every((id) => id in people);
  const tm = tmdbStats(s.films, people);
  // The faces the page shows without a click (each ranking's podium and first rows, on the sort
  // picked) load before the cards are drawn, so they show at once; then the faces of the other
  // sorts, and the full rankings' photos only when they are opened.
  const sorts = ['most', 'best', 'low'];
  const both = [{ title: T.actors, list: tm.actors }, { title: T.directors, list: tm.directors }];
  const faces = (list) => list.slice(0, 8 + FILL).map((p) => p.photo);
  await preload(both.flatMap((d) => faces(d.list[sorts[tabState.get(d.title) ?? BEST]]).slice(0, 8)), 2500);
  if (run !== runId) return;
  s.tm = tm;
  s.note = limited ? T.tmdbLimitPart(limitWhen()) : null;
  // Release the indicator’s width only after its fade so the actions can use that space.
  s.prog.end = true;
  render(s);
  setTimeout(() => {
    if (run !== runId || !s.prog) return;
    s.prog.gone = true;
    document.getElementById('prog')?.classList.add('gone');
  }, 700);
  if (kept) kept.forgetOld();
  preload(both.flatMap((d) => sorts.flatMap((k) => faces(d.list[k]))), 30000);
  s.whole = !lacking;
  if (relay) findWanted(s);
}

// The watchlist tile's press: the films still unseen, newest added first, once TMDB answered. The
// press waits through the page's redraws (the tile keeps aria-busy) and is dropped only when the
// page is left.
async function openWatchlist(s) {
  if (s.wantedPress) return;
  s.wantedPress = true;
  document.getElementById('watchlist')?.setAttribute('aria-busy', 'true');
  await findWanted(s);
  s.wantedPress = false;
  if (s.run !== runId) return;
  document.getElementById('watchlist')?.removeAttribute('aria-busy');
  if (!s.wanted.length) return;
  const title = T.watchlistTitle;
  openDetail({ kicker: T.watchlist(s.wanted.length), title, filmGroups: [filmGroup(s.wanted, reel(title, s.wanted))] });
}

// ---------- building blocks ----------

// The rows above and under a bar: its number (11.5px type at line-height 1.35, and 3px) and its
// label (the same, and 5px), as .bars .v and .bars .l in style.css set them.
const BAR_ROWS = 18.5 + 20.5;

// A bar with a group (`g`) is a button: it opens that group's films. The tallest bar fills what the
// chart's height leaves after its number and label, so every bar stands at its true height.
function bars(items, height) {
  const max = Math.max(1, ...items.map((i) => i.v));
  const top = items.reduce((b, i, k) => (i.v > items[b].v ? k : b), 0);
  const room = height - BAR_ROWS;
  return `<div class="bars" style="height:${height}px">${items.map((i, k) => {
    const inner = `<span class="v num">${i.v ? n(i.v) : ''}</span><i style="height:${+((i.v / max) * room).toFixed(1)}px"></i><span class="l">${i.s ? `<span class="lw">${esc(i.l)}</span><span class="ls">${esc(i.s)}</span>` : esc(i.l)}</span>`;
    const cls = k === top && i.v ? 'hl' : '';
    const label = i.title ? ` aria-label="${esc(`${T.films(i.v)} · ${i.title}`)}"` : '';
    return i.g ? `<button type="button" class="${cls}" data-g="${esc(i.g)}" aria-haspopup="dialog"${label}>${inner}</button>` : `<div class="${cls}">${inner}</div>`;
  }).join('')}</div>`;
}

// ---------- groups: what a ranking row opens ----------

// Every selection the page shows, by key, with its films; a row, podium step, lead or bar
// with that key opens them. Rebuilt by every render.
let groups = new Map();
const group = (key, g) => { groups.set(key, g); return key; };
// Use the same group as Decades, but look up the films only when someone opens a bar.
function filmBar(key, kicker, title, l, v, select) {
  let films;
  return { v, l, title, g: v && select ? group(key, { kicker, title, get films() { return films ??= select(); } }) : null };
}

// A bar in these charts counts diary entries, so include rewatches just as the count does.
function diarySelection(dayFilms, index, pick) {
  const films = [];
  for (const [date, watched] of dayFilms) if (index(date) === pick) {
    for (const f of watched) films.push(f);
  }
  return films;
}

// What each "show all" button opens in the detail card, rebuilt by every render.
let details = [];
const showAll = (total, d) => `<button type="button" class="all" aria-haspopup="dialog" data-d="${details.push(d) - 1}">${esc(T.showAll(total))}</button>`;

// One row of a ranking. A row with a group (`g`) is a button: it opens that group's films; a
// country's (`c`) also lights it on the map. `x` marks a row that waits hidden until fill()
// finds room for it in the card.
function row(r, rank, numbered, x) {
  const inner = `${numbered ? `<span class="rk">${rank}</span>` : ''}${r.img || ''}<span class="n">${r.name}</span><span class="c num">${r.value}</span>`;
  const cls = x ? ' x' : '';
  return r.g ? `<button type="button" class="go${cls}" data-g="${esc(r.g)}"${r.c ? ` data-c="${esc(r.c)}"` : ''} aria-haspopup="dialog">${inner}</button>` : `<div${x ? ' class="x"' : ''}>${inner}</div>`;
}

// Each ranking keeps up to FILL more rows hidden in its card, which fill() shows when the card has room.
const FILL = 15;

// A ranked list: the first `shown` rows stay in the card, and "show all" opens the whole ranking,
// from rank 1 (`all`, which includes rows drawn above the list: podium, lead), in the detail card.
// `kicker`, `title` and `foot` head and close that card. `data-more` counts the rows left out of the card.
const rankingRows = (rows, numbered = true) => `<div class="rest">${rows.map((r, i) => row(r, i + 1, numbered)).join('')}</div>`;

function ranked(rows, shown, { start = 1, numbered = true, all = rows, kicker, title, foot, filmGroups, peopleRows } = {}) {
  const head = rows.slice(0, shown + FILL);
  return `${head.length ? `<div class="rest" data-more="${rows.length - head.length}">${head.map((r, i) => row(r, start + i, numbered, i >= shown)).join('')}</div>` : ''}${rows.length > shown
    ? showAll(all.length, { kicker, title, foot, ...(filmGroups ? { filmGroups } : peopleRows ? { peopleRows } : { html: rankingRows(all, numbered) }) })
    : ''}`;
}

// A rated tab's note on its minimum ("Best rated needs at least …") closes the whole ranking behind
// "show all" (`foot`). In the card it shows only on a tab with no rows, so switching tabs does not
// move the cards around it.
const emptyFoot = (list, foot) => (foot && !list.length ? `<div class="foot">${esc(foot)}</div>` : '');

// A card beside a taller one in its row of the grid shows as many more rows of its ranking as fit
// in the room left at its bottom; "show all" goes once the card holds every row. Every list starts
// again from its first rows, since one card's rows can change the height of the whole grid row.
function fill() {
  const lists = [...app.querySelectorAll('.rest[data-more]:not(.month-group *)')];
  const more = (l) => (l.nextElementSibling && l.nextElementSibling.classList.contains('all') ? l.nextElementSibling : null);
  for (const l of lists) {
    l.querySelectorAll(':scope>.in').forEach((r) => r.classList.replace('in', 'x'));
    if (more(l)) more(l).hidden = false;
  }
  for (const l of lists) {
    const xs = [...l.querySelectorAll(':scope>.x')];
    if (!xs.length || !l.offsetParent) continue; // nothing waiting, or in a hidden tab
    // The room under the card's content, in rows as tall as its first one; then one fewer row
    // at a time if the card grew (a row's line takes a pixel too).
    const card = l.closest('.card'), box = card.getBoundingClientRect();
    const end = Math.max(...[...card.children].map((c) => c.getBoundingClientRect().bottom));
    const room = box.bottom - parseFloat(getComputedStyle(card).paddingBottom) - end;
    let k = Math.min(xs.length, Math.max(0, Math.floor(room / l.firstElementChild.getBoundingClientRect().height)));
    xs.slice(0, k).forEach((r) => r.classList.replace('x', 'in'));
    while (k && card.getBoundingClientRect().height > box.height + 0.5) xs[--k].classList.replace('in', 'x');
    if (k === xs.length && l.dataset.more === '0' && more(l)) more(l).hidden = true;
  }
}
// The month group has its own intrinsic stacks. Fit real rewatch rows first, then try the
// milestone prefix at the receiving width. Always start without the previous pass's additions.
function fitMonthGroup(group, bottom) {
  const [left, right] = group.querySelectorAll('.month-stack');
  const stars = group.querySelector('.month-stars');
  const tags = group.querySelector('.month-tags');
  const list = left?.querySelector('.month-rewatches .rest[data-more]');
  const more = list?.nextElementSibling;
  const extra = [...(list?.querySelectorAll(':scope > :is(.x,.in)') || [])];
  const tiles = [...(bottom?.children || [])];
  const eligible = ['day', 'streak'].map((id) => tiles.find((tile) => tile.dataset.milestone === id)).filter(Boolean);
  const strip = document.createElement('div');
  strip.className = 'month-milestones';
  const height = (el) => el.getBoundingClientRect().height;
  return () => {
    // Restore the original bottom order without touching the watchlist or film controls.
    for (let i = tiles.length - 1; i >= 0; i--) {
      if (tiles[i].parentNode === strip) bottom.insertBefore(tiles[i], tiles[i + 1] || null);
    }
    strip.remove();
    extra.forEach((row) => row.classList.replace('in', 'x'));
    if (more) more.hidden = false;
    const phone = getComputedStyle(left).display === 'contents';
    // Match the DOM (and Tab order) to the single-column reading order, without duplicating cards.
    if (stars && tags && phone === (stars.nextElementSibling === tags)) {
      const focused = tags.contains(document.activeElement) ? document.activeElement : null;
      if (phone) stars.before(tags); else stars.after(tags);
      focused?.focus({ preventScroll: true });
    }
    let moved = 0;
    if (right && !phone) {
      const target = height(right);
      if (more && extra.length && height(left) < target) {
        const show = (row) => row.classList.replace('x', 'in');
        const hide = (row) => row.classList.replace('in', 'x');
        // A complete ranking does not need its button. Try that height before fitting a prefix.
        if (list.dataset.more === '0') {
          extra.forEach(show);
          more.hidden = true;
          if (height(left) > target) { extra.forEach(hide); more.hidden = false; }
        }
        if (!more.hidden) {
          for (const row of extra) {
            show(row);
            if (height(left) > target) { hide(row); break; }
          }
        }
      }
      const shorter = height(left) < target ? left : right;
      const limit = Math.max(height(left), target);
      if (height(shorter) < limit && eligible.length) {
        shorter.append(strip);
        for (const tile of eligible) strip.append(tile);
        // A single tile spans the strip, so measure again if the pair doesn't fit.
        while (strip.childElementCount && height(shorter) > limit) {
          const tile = strip.lastElementChild;
          bottom.insertBefore(tile, tiles[tiles.indexOf(tile) + 1] || null);
        }
        moved = strip.childElementCount;
        if (!moved) strip.remove();
      }
    }
    if (bottom) {
      const count = bottom.childElementCount;
      bottom.hidden = !count;
      bottom.classList.toggle('tiles-reflow', moved > 0);
      bottom.classList.toggle('t3', count === 5 || count === 6);
      bottom.classList.toggle('tw', count === 5 || count === 7);
    }
  };
}

// One frame batches all layout reads and writes outside ResizeObserver delivery. Observe both
// stacks as well as the grid: fonts can change their relative heights without resizing the grid.
let resultFrame, fitResults;
const filler = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
  cancelAnimationFrame(resultFrame);
  resultFrame = requestAnimationFrame(fitResults);
}) : null;

function watchResultLayout(grid) {
  const group = grid.querySelector('.month-group');
  const fitMonths = group && fitMonthGroup(group, grid.querySelector(':scope > .tiles, :scope > .persona-row > .tiles'));
  const refresh = () => {
    if (!grid.isConnected) return;
    fill();
    fitMonths?.();
  };
  cancelAnimationFrame(resultFrame);
  filler?.disconnect();
  fitResults = refresh;
  refresh();
  if (document.fonts?.status === 'loading') document.fonts.ready.then(refresh);
  if (filler) {
    filler.observe(grid);
    for (const stack of group?.children || []) filler.observe(stack);
  }
}

// Ranks 1 to 3 on a podium (2, 1, 3 from left to right), 4 and 5 below, the whole ranking behind "show all".
// `gk` gives each person's group key; without it nothing opens (the home page's sample).
function podium(list, value, d, gk) {
  if (!list.length) return '';
  const p = (r, k) => {
    if (!r) return '<div></div>';
    const inner = `${photo(r)}<div class="nm">${esc(r.name)}</div><div class="vl num">${esc(value(r))}</div><div class="ped">${k}</div>`;
    return gk ? `<button type="button" class="p r${k}" data-g="${esc(gk(r))}" aria-haspopup="dialog">${inner}</button>` : `<div class="p r${k}">${inner}</div>`;
  };
  const rows = list.map((r, k) => ({ g: gk && gk(r), img: photo(r, k < PHOTOS), name: esc(r.name), value: esc(value(r)), person: r }));
  return `<div class="pod">${p(list[1], 2)}${p(list[0], 1)}${p(list[2], 3)}</div>` + ranked(rows.slice(3), 2, { start: 4, all: rows, ...d, peopleRows: gk && rows });
}

// A ranking card: its title and sort control (most watched, best rated, lowest rated …) over one
// pane per sort (`panes`), between what the card shows above and under them (`before`, `after`).
// The title names the card, so the sort picked stays picked when the page is drawn again (tabState).
// Until one is picked, a card opens on Best rated (BEST, its place in T.sorts and T.sortsF), or on
// `first` for a card with other choices.
// While TMDB answers, `loading` takes the panes' place under the same head with its control greyed,
// a body of the same shape, so the cards around it never move.
const tabState = new Map();
const BEST = 1;
function rankingCard({ title, width, labels = T.sorts, first = BEST, fresh = '', before = '', panes, after = '', loading }) {
  const on = tabState.get(title) ?? first;
  const head = (control) => `<div class="head"><div class="k">${esc(title)}</div>${control}</div>`;
  const choices = labels.map((label, i) => ({ label, pressed: i === on, attrs: loading ? {} : { 'data-t': i } }));
  return loading
    ? `<section class="card ${width} wait" aria-busy="true">${head(segmented(choices, { disabled: true, 'aria-hidden': 'true' }))}${loading}</section>`
    : `<section class="card ${width}${fresh}">${head(segmented(choices, { 'data-tabs': title }))}${before}${panes.map((pane, i) => `<div class="pane${i === on ? ' on' : ''}">${pane}</div>`).join('')}${after}</section>`;
}

// A ranking whose first entry is drawn large (`lead`), the next four listed under it as rows (`row`);
// "show all" opens every row, the lead's included, from rank 1.
function ledRanking(list, row, lead, d) {
  if (!list.length) return '';
  const rows = list.map(row);
  return `${lead(list[0])}${ranked(rows.slice(1), 4, { start: 2, all: rows, ...d })}`;
}

// Posters in the card; "show all" opens every one, with its title, in the detail card.
function posterGrid(list, shown, d) {
  const r = reel(d.title, list);
  return `${posterShelf(list.slice(0, shown), 'posters', (f, i) => poster(f, r, i))}${list.length > shown ? showAll(list.length, { ...d, filmGroups: [filmGroup(list, r)] }) : ''}`;
}

const filmGroup = (films, r, options = {}) => ({ films, r, offset: 0, ...options });

// A rating as stars. A compared member's (`member`: their user and slot) is named for screen
// readers and drawn in their colour.
function posterRating(rating, member) {
  const label = (member ? `${member.user}: ` : '') + (rating ? half(rating) + T.star : T.unratedFilm);
  const glyphs = rating ? '★'.repeat(Math.floor(rating)) + (rating % 1 ? '½' : '') : '–';
  return `<span class="pd-rating${member ? ` cmp-${member.slot}` : ''}"><span class="sr">${esc(label)}</span><span aria-hidden="true">${glyphs}</span></span>`;
}

// A note's `rating` takes the place of the film's own in both layouts; under a poster it goes below
// the year, as it may hold several lines (comparedFilms).
function posterSheet({ films, r, offset, notes, textOnly, showRank }) {
  return posterShelf(films, 'posters pd', (f, i) => {
    const { line = '', trailing = '', chart = '', rating } = notes?.[i] || {};
    return `<figure>${poster(f, r, offset + i, { sheet: true, rank: showRank ? i + 1 : undefined })}<figcaption><span class="pd-title">${esc(f.name)}</span><div class="pd-meta num">${f.year ? `<span>${f.year}</span>` : ''}${textOnly || rating ? '' : posterRating(f.rating)}</div>${textOnly ? '' : rating ?? ''}${line}${trailing ? `<div class="pd-note">${trailing}</div>` : ''}${chart}</figcaption></figure>`;
  });
}

// ---------- countries: map, list and detail ----------

// Each country with films (code → its row: films, count, average), and the films linked to a country.
let countries = new Map(), linked = 0;

function worldMap(rows) {
  const by = new Map(rows.map((r) => [r.id, r.n]));
  const bin = (v) => (v >= 300 ? 5 : v >= 100 ? 4 : v >= 30 ? 3 : v >= 10 ? 2 : 1);
  const paths = SHAPES.map(([code, d]) => {
    const v = code && by.get(code);
    return `<path d="${d}" class="m${v ? bin(v) : 0}"${v ? ` data-c="${esc(code)}"` : ''}></path>`;
  }).join('');
  const legend = [[1, 1], [2, 10], [3, 30], [4, 100], [5, '300+']].map(([k, l]) => `<i class="m${k}"></i><span>${l}</span>`).join('');
  return `<div class="mapbox"><svg class="map" viewBox="${VIEWBOX}" role="img" aria-label="${esc(T.mapLabel)}">${paths}<path class="hi" d=""></path></svg>
    <div class="tip" hidden></div></div><div class="leg"><span>${esc(T.legend)}</span>${legend}</div>`;
}

// Lights a country on the map. On the map itself (`at`, the pointer) it is also named with its
// film count, and its row in the countries list lights too; a row of the list already says both.
// `rows` are the map's countries: the results' own, or the home page's sample's.
function mapShow(code, at, rows = countries) {
  const svg = app.querySelector('.map');
  if (!svg) return;
  const box = svg.parentElement, tip = box.querySelector('.tip'), hi = svg.querySelector('.hi');
  const path = svg.querySelector(`path[data-c="${code}"]`);
  app.querySelectorAll('.go.on').forEach((x) => x.classList.remove('on'));
  if (at) app.querySelectorAll(`.go[data-c="${code}"]`).forEach((x) => x.classList.add('on'));
  const r = rows.get(code);
  if (!path || !r) { mapHide(); return; }
  // The country is drawn again on top, in its own colour, while the others fade.
  hi.setAttribute('d', path.getAttribute('d'));
  hi.setAttribute('class', `hi ${path.getAttribute('class')}`);
  svg.classList.add('lit');
  if (!at) { tip.hidden = true; return; }
  tip.innerHTML = `${flag(code)}<b>${esc(country(code))}</b><span class="num">${esc(T.films(r.n))}</span>`;
  tip.hidden = false;
  const rect = svg.getBoundingClientRect();
  placeTip(tip, rect.width, at.clientX - rect.left, at.clientY - rect.top - 14, at.clientY - rect.top + 22);
}

function mapHide() {
  const svg = app.querySelector('.map');
  if (svg) {
    svg.classList.remove('lit');
    svg.querySelector('.hi').setAttribute('d', '');
    svg.parentElement.querySelector('.tip').hidden = true;
  }
  app.querySelectorAll('.go.on').forEach((x) => x.classList.remove('on'));
}

// A group's films, best rated first, each a button that opens its film's sheet.
const directorsOf = (f) => (f.tmdb ? f.tmdb.directors.map((d) => d.name).join(', ') : '');
function filmList(list, title) {
  const films = list.slice().sort((a, b) => (b.rating || 0) - (a.rating || 0) || (b.year || 0) - (a.year || 0) || a.name.localeCompare(b.name));
  return filmGroup(films, reel(title, films));
}

// A comparison's films (`compared`: each member's user, slot and films), each film once with
// every member who logged it: their stars in their colour under the poster, and their rating on
// the film's sheet. A member who has not logged a film is left out of its ratings.
function comparedFilms(compared, title) {
  const together = filmsTogether(compared.map(({ films }) => films)).map(({ film, logged }) => ({
    film, members: compared.flatMap(({ user, slot }, i) => logged[i] ? [{ user, slot, rating: logged[i].rating }] : []),
  }));
  const films = together.map((e) => e.film);
  const r = reel(title, films, together.map(({ members }) => members.map(({ user, slot, rating }) => `${memberName(user, slot, esc)} ${ratingLabel(rating)}`).join(' · ')));
  return filmGroup(films, r, {
    notes: together.map(({ members }) => ({ rating: `<span class="pd-stars">${members.map((m) => posterRating(m.rating, m)).join('')}</span>` })),
  });
}

// Calendar groups index into the diary reel instead of starting at index zero.
function filmRows({ films, r, offset, notes, textOnly }) {
  return `<div class="films">${films.map((f, i) => {
    const { line, trailing, chart = '', rating } = notes?.[i] || {};
    return filmRow({
      r, i: offset + i, cls: 'fr', art: textOnly ? '' : filmArt(f, { sheet: true }), body: 'div.t', title: film(f),
      line: line ?? `<span>${esc(directorsOf(f))}</span>`, trailing: textOnly ? undefined : trailing ?? rating ?? (f.rating ? esc(half(f.rating) + T.star) : '–'), after: chart,
    });
  }).join('')}</div>`;
}

function filmSheetContents(groups) {
  return groups.map(sheetView === 'list' ? filmRows : posterSheet).join('');
}

function peoplePosters(rows) {
  return posterShelf(rows, 'posters pd people-posters', (r, i) => `<figure>
    <button type="button" class="pob" data-g="${esc(r.g)}" aria-haspopup="dialog">${rankedArt(photo(r.person), i + 1)}<span class="person-caption">
      <span class="pd-title">${r.name}</span><span class="pd-meta num"><span>${r.value}</span></span>
    </span></button></figure>`);
}

const hasSheetView = (d) => Boolean(d?.filmGroups || d?.peopleRows);
const sheetContents = (d) => d.filmGroups ? filmSheetContents(d.filmGroups)
  : sheetView === 'list' ? rankingRows(d.peopleRows) : peoplePosters(d.peopleRows);

// A country's detail: its share, its average, and every film, best rated first.
function countryDetail(code) {
  const r = countries.get(code);
  const line = [T.countryLead(r.n, Math.round((r.n / linked) * 100)), r.rated ? T.onRated(stars(r.avg), r.rated) : ''].filter(Boolean).join(' · ');
  return {
    head: `<div class="ctry">${flag(code)}<div><h2 class="mid" id="dtitle">${esc(country(code))}</h2><div class="sub num">${esc(line)}</div></div></div>`,
    filmGroups: [filmList(r.films, country(code))],
  };
}

// Any other group's detail: the card it comes from, its name (with a person's photo), its
// count and average, and every film, best rated first.
function groupDetail(key) {
  const g = groups.get(key);
  if (!g) return null;
  if (g.country) return countryDetail(g.country);
  // A comparison's sheet names each member's colour and how many of the films they logged.
  if (g.compared) return {
    head: `<div class="ctry">${g.person ? photo(g.person) : ''}<div><div class="k">${esc(g.kicker)}</div><h2 class="mid" id="dtitle">${esc(g.title)}</h2></div></div>
      <div class="sub num cmp-legend">${g.compared.map(({ user, slot, films }) => `<span>${memberName(user, slot, esc)} · ${esc(T.films(films.length))}</span>`).join('')}</div>`,
    filmGroups: [comparedFilms(g.compared, g.title)],
  };
  const rated = g.films.filter((f) => f.rating);
  const avg = rated.length ? rated.reduce((t, f) => t + f.rating, 0) / rated.length : null;
  const line = [T.films(g.films.length), rated.length ? T.onRated(stars(avg), rated.length) : ''].filter(Boolean).join(' · ');
  return {
    head: `<div class="ctry">${g.person ? photo(g.person) : ''}<div><div class="k">${esc(g.kicker)}</div><h2 class="mid" id="dtitle">${esc(g.title)}</h2><div class="sub num">${esc(line)}</div></div></div>`,
    filmGroups: [filmList(g.films, g.title)],
  };
}

// ---------- a film's sheet ----------

// A review as plain text: its line breaks kept, its HTML (Letterboxd keeps some, such as <i>) read as text.
const reviewText = (html) => new DOMParser().parseFromString(String(html).replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>\s*<p>/gi, '\n\n'), 'text/html').body.textContent.trim();
// The film's Letterboxd page: its link from the export, or, for a film from the feed, Letterboxd's
// own address for a TMDB film id.
const letterboxdLink = (f) => {
  if (/^https:\/\/(boxd\.it|letterboxd\.com)\//.test(f.uri || '')) return f.uri;
  const t = f.ref || (f.tmdb && { type: f.tmdb.type, id: f.tmdb.id });
  return t && t.type === 'movie' && t.id ? `https://letterboxd.com/tmdb/${t.id}/` : null;
};
const ARROW = { prev: 'M10 3 5 8l5 5', next: 'm6 3 5 5-5 5' };

// The arrows stay within the card’s films. Comparison reels label ratings by member and omit
// private review text because their film may represent either member's copy.
function filmSheet(r, i) {
  const { films, titles, compareRatings } = reels[r];
  const title = titles ? titles[i] : reels[r].title;
  const f = films[i];
  if (!f) return null;
  return { ...filmCard(f, title, { ratings: compareRatings?.[i] }), film: { r, i }, first: i === 0, last: i === films.length - 1 };
}

function filmCard(f, title, { ratings, ratingClass = '' } = {}) {
  const art = filmArt(f, { size: 'w342', lazy: false, sheet: true, pending: false });
  const dirs = directorsOf(f), link = letterboxdLink(f);
  return {
    title, cls: 'fsheet', art,
    info: `<div class="fst">${film(f)}</div>${dirs ? `<div class="fsd">${esc(dirs)}</div>` : ''}
      ${ratings != null ? `<div class="cmp-sheet-ratings num ${ratingClass}">${ratings}</div>` : f.rating ? `<div class="fsr num">${esc(T.yourRating(half(f.rating) + T.star))}</div>` : ''}
      ${ratings == null && f.review ? `<div class="fsv"><p class="rv">${esc(reviewText(f.review))}</p><button type="button" class="link" data-x="more" hidden>${esc(T.more)}</button></div>` : ''}
      ${link ? `<a class="lbx" href="${esc(link)}" target="_blank" rel="noopener">${esc(T.openLetterboxd)}</a>` : ''}`,
  };
}

function filmBody(d) {
  const arrow = (x, disabled) => `<button type="button" class="ic nav" data-x="${x}" aria-label="${esc(x === 'prev' ? T.prevFilm : T.nextFilm)}"${disabled ? ' disabled' : ''}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="${ARROW[x]}"/></svg></button>`;
  return `<div class="fs"><div class="fsp">${d.film ? arrow('prev', d.first) : ''}<div class="fs-art">${d.art}</div>${d.film ? arrow('next', d.last) : ''}</div><div class="fs-info">${d.info}</div></div>`;
}

// ---------- the detail card, in front of the page ----------

let dlg = null, settleDetail = () => {}, pointerBar;
const trail = []; // the cards opened from one another; the last one is shown

const resumeBarHover = ({ currentTarget: bar }) => { bar.dataset.barDismissed = 'moved'; };
function resetBarDismissal({ currentTarget: bar }) {
  delete bar.dataset.barDismissed;
  bar.removeEventListener('pointermove', resumeBarHover);
}

function detailDialog() {
  if (dlg) return dlg;
  dlg = document.createElement('dialog');
  dlg.className = 'detail';
  dlg.setAttribute('aria-labelledby', 'dtitle');
  document.body.appendChild(dlg);
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) return closeDetail(); // the dimmed page around the card
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    const x = b.dataset.x;
    if (x === 'close') closeDetail();
    else if (x === 'back') { trail.pop(); drawDetail(); }
    else if (b.dataset.sheetView) switchSheetView(b.dataset.sheetView);
    else if (x === 'prev' || x === 'next') step(x === 'next' ? 1 : -1);
    else if (x === 'more') { dlg.querySelector('.rv').classList.add('open'); b.hidden = true; }
    else if (b.dataset.palette) {
      setPreference('palette', b.dataset.palette);
      closeDetail();
    }
    else {
      const d = b.dataset.r != null ? filmSheet(+b.dataset.r, +b.dataset.i) : b.dataset.g ? groupDetail(b.dataset.g) : null;
      if (d) {
        const selector = d.film ? `button[data-r="${d.film.r}"][data-i="${d.film.i}"]`
          : `button[data-g="${CSS.escape(b.dataset.g)}"]`;
        pushDetail(d, hasSheetView(trail.at(-1)) ? selector : null);
      }
    }
  });
  const resetTip = (e) => {
    const choice = e.target.closest('.sheet-view-choice');
    if (choice && !choice.contains(e.relatedTarget)) delete choice.dataset.dismissed;
  };
  dlg.addEventListener('pointerout', resetTip);
  dlg.addEventListener('focusout', resetTip);
  dlg.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const tips = [...dlg.querySelectorAll('.sheet-view-tip')].filter((tip) => getComputedStyle(tip).visibility === 'visible');
      if (tips.length) {
        e.preventDefault();
        for (const tip of tips) tip.parentElement.dataset.dismissed = '';
      }
    }
    // On a film's sheet, the left and right arrow keys move within the card's films.
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && trail.at(-1)?.film) { e.preventDefault(); step(e.key === 'ArrowRight' ? 1 : -1); }
  });
  // Add more data's card: the .zip chosen there is read; a comparison member's card reads it for them.
  dlg.addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    e.target.value = '';
    const card = trail[trail.length - 1];
    (card?.onFile || load)(f);
  });
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); closeDetail(); });
  dlg.addEventListener('close', () => {
    settleDetail();
    dlg.classList.remove('out', 'day-entry');
    document.documentElement.classList.remove('locked');
    detailReturn?.()?.focus({ preventScroll: true });
    detailReturn = null;
    if (!pointerBar) return;
    // Keep restored focus, but don't highlight a pointer-opened bar until the pointer moves or focus returns again.
    pointerBar.dataset.barDismissed = '';
    pointerBar.addEventListener('pointermove', resumeBarHover, { once: true });
    pointerBar.addEventListener('focus', resetBarDismissal, { once: true });
    pointerBar = null;
  });
  return dlg;
}

// A film's sheet moves to the previous or next film of its card, in place.
function step(by) {
  const d = trail[trail.length - 1];
  if (!d || !d.film) return;
  const next = filmSheet(d.film.r, d.film.i + by);
  if (!next) return;
  settleDetail();
  trail[trail.length - 1] = next;
  const frame = dlg.querySelector('.fs-art'), old = frame.firstElementChild;
  const focus = document.activeElement;
  frame.innerHTML = next.art;
  dlg.querySelector('#dtitle').textContent = next.title;
  dlg.querySelector('.fs-info').innerHTML = next.info;
  dlg.querySelector('[data-x="prev"]').disabled = next.first;
  dlg.querySelector('[data-x="next"]').disabled = next.last;
  finishDetailDraw();
  if (!focus.isConnected || focus.disabled) dlg.querySelector('.sheet').focus();
  settleDetail = moveFilm(frame, old, by);
}

const SHEET_VIEW_ICONS = {
  list: 'M3 4h10M3 8h10M3 12h10',
  poster: 'M2 2h4v4H2zM10 2h4v4h-4zM2 10h4v4H2zM10 10h4v4h-4z',
};

function sheetViewControls() {
  return `<div class="sheet-view" role="group" aria-label="${esc(T.sheetView)}">${Object.entries(SHEET_VIEW_ICONS).map(([view, path]) => {
    const label = esc(view === 'list' ? T.listView : T.posterView);
    return `<span class="sheet-view-choice"><button type="button" data-sheet-view="${view}" aria-label="${label}" aria-pressed="${view === sheetView}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="${path}"/></svg></button><span class="sheet-view-tip" aria-hidden="true">${label}</span></span>`;
  }).join('')}</div>`;
}

function switchSheetView(view) {
  const d = trail.at(-1);
  if (!hasSheetView(d) || view === sheetView) return;
  sheetView = view;
  writePreference(SHEET_VIEW, view);
  dlg.querySelectorAll('[data-sheet-view]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.sheetView === view));
  });
  dlg.querySelector('.sheet-view-content').innerHTML = sheetContents(d);
  dlg.querySelector('.dbody').scrollTop = 0;
}

function drawDetail() {
  settleDetail();
  const d = trail[trail.length - 1];
  const icon = (x, label, path) => `<button type="button" class="ic" data-x="${x}" aria-label="${esc(label)}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="${path}"/></svg></button>`;
  const close = icon('close', T.close, 'M4 4l8 8M12 4l-8 8');
  const hasView = hasSheetView(d);
  for (const cls of ['fsheet', 'zipcard', 'palette-picker', 'pt-example', 'pt-mix-detail']) dlg.classList.toggle(cls, d.cls === cls);
  dlg.innerHTML = `<div class="sheet" tabindex="-1">
    <header class="dh">${trail.length > 1 ? icon('back', T.back, 'M10 3 5 8l5 5') : ''}
      <div class="dt">${d.head || `${d.kicker ? `<div class="k">${esc(d.kicker)}</div>` : ''}<h2 class="${d.film ? 'ft' : 'mid'}" id="dtitle">${esc(d.title)}</h2>`}</div>
      ${hasView ? `<div class="sheet-actions">${close}${sheetViewControls()}</div>` : close}</header>
    <div class="dbody">${d.cls === 'fsheet' ? filmBody(d) : hasView ? `<div class="sheet-view-content">${sheetContents(d)}</div>` : d.html}${d.foot ? `<div class="foot">${esc(d.foot)}</div>` : ''}</div></div>`;
  d.mount?.(dlg.querySelector('.dbody'));
  finishDetailDraw();
  const target = d.resume && dlg.querySelector(d.resume.selector);
  if (target && d.resume.view !== sheetView) target.focus();
  else {
    (target || dlg.querySelector('.sheet')).focus({ preventScroll: true });
    if (target) dlg.querySelector('.dbody').scrollTop = d.resume.top;
  }
}

function finishDetailDraw() {
  dlg.querySelector('.dbody').scrollTop = 0;
  // A review longer than its few lines gets its "more" button.
  const rv = dlg.querySelector('.rv');
  if (rv && rv.scrollHeight > rv.clientHeight + 1) dlg.querySelector('[data-x="more"]').hidden = false;
}

// A closing card hands the focus back to what opened it (the browser's own dialog return); when a
// comparison redrew its opener meanwhile, to that member's chip drawn in its place (drawRoster), or
// else to the selected view's button.
let detailReturn = null;
function returnPoint(opener) {
  if (!opener?.closest?.('#cmp-roster, #compare-stats, #compare-game')) return null;
  const member = opener.closest('[data-cmp-scope]')?.dataset.cmpScope;
  return () => (opener.isConnected ? null : member != null
    ? document.querySelector(`#cmp-roster [data-cmp-scope="${CSS.escape(member)}"]`)?.querySelector('button, [tabindex]')
    : selectedMode());
}

function openDetail(d, cell, bar) {
  if (!d) return;
  pointerBar = bar;
  const from = cell && !reduceMotion() && cell.getBoundingClientRect();
  detailDialog();
  dlg.classList.toggle('day-entry', !!from);
  mapHide();
  trail.length = 0;
  trail.push(d);
  dlg.classList.remove('out');
  if (!dlg.open) {
    const opener = document.activeElement;
    detailReturn = d.returnFocus ? () => opener.isConnected ? null : d.returnFocus() : returnPoint(opener);
    dlg.showModal();
    document.documentElement.classList.add('locked');
  }
  // Drawn once the card is shown: a closed dialog has no size, so its review could not be
  // measured for its "more" button.
  drawDetail();
  if (from) settleDetail = openFromDay(dlg, from);
}

function pushDetail(d, selector) {
  if (selector) {
    const parent = trail.at(-1);
    trail[trail.length - 1] = { ...parent, resume: { selector, view: sheetView, top: dlg.querySelector('.dbody').scrollTop } };
  }
  trail.push(d);
  drawDetail();
}

function closeDetail() {
  if (!dlg || !dlg.open || dlg.classList.contains('out')) return;
  settleDetail();
  if (reduceMotion()) return dlg.close();
  dlg.classList.add('out'); // fades out, then closes
  setTimeout(() => dlg.close(), 150);
}

const wireAll = (root) => root.querySelectorAll('.all').forEach((b) => b.addEventListener('click', () => openDetail(details[+b.dataset.d])));

// A ranking card's sort control (rankingCard) shows the pane of the sort pressed.
const wireTabs = (root) => root.querySelectorAll('[data-tabs]').forEach((tabs) => {
  const card = tabs.closest('.card');
  tabs.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    press(b);
    card.querySelectorAll('.pane').forEach((p, i) => p.classList.toggle('on', String(i) === b.dataset.t));
    tabState.set(tabs.dataset.tabs, +b.dataset.t);
    fill();
  }));
});

function wire(root) {
  wireTabs(root);
  wireAll(root);
  // Countries: a row lights its country on the map (the click opens it, as every group's, below).
  root.querySelectorAll('button[data-c]').forEach((b) => {
    const code = b.dataset.c;
    b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') mapShow(code); });
    b.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') mapHide(); });
    b.addEventListener('focus', () => { if (b.matches(':focus-visible')) mapShow(code); });
    b.addEventListener('blur', mapHide);
  });
  const map = root.querySelector('.map');
  if (map) {
    wireMap(map);
    map.addEventListener('click', (e) => { const p = e.target.closest('path[data-c]'); if (p) openDetail(countryDetail(p.dataset.c)); });
  }
}

// The pointer on the map lights the country under it (`rows`, as mapShow's).
function wireMap(map, rows) {
  // Crossing a little sea between two countries does not flash the whole map back.
  let off = 0;
  map.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const p = e.target.closest && e.target.closest('path[data-c]');
    if (p) { clearTimeout(off); off = 0; mapShow(p.dataset.c, e, rows); } else if (!off) off = setTimeout(() => { off = 0; mapHide(); }, 120);
  });
  map.addEventListener('pointerleave', () => { clearTimeout(off); off = 0; mapHide(); });
}

// A ranking's row, podium step, lead or bar opens its group's films; a poster opens its film's sheet.
app.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-g],button[data-r]');
  if (!b || !app.contains(b) || b.closest('.posters[aria-busy="true"]')) return;
  const bar = e.detail && b.matches('.bars > button') ? b : null;
  openDetail(b.dataset.r != null ? filmSheet(+b.dataset.r, +b.dataset.i) : groupDetail(b.dataset.g), null, bar);
});

// ---------- share a page's link ----------

// A shared link carries only the username(s), so the recipient keeps their own language and theme.
const pageLink = (user) => `${location.origin}${SITE.pathname}?u=${[user].flat().map(encodeURIComponent).join(',')}`;

// Share copies the link and says only that: "Link copied" fades in over its label for two seconds,
// on a .zip page as on a feed's. Where the browser refuses the clipboard, the link is shown
// selected under the button, to copy by hand.
// The header's Share and the closing card's button (#share2) run the same copy and say it on the
// header's one status line.
const CHECK_ICON = '<svg class="ck" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5 6.5 12 13 4.5"/></svg>';
const shareLabel = (id, cls, label, disabled) => `<button type="button" class="${cls} share" id="${id}" title="${esc(T.shareLink)}"${disabled ? ' disabled' : ''}><span class="sw"><span class="a">${esc(label)}</span><span class="b" aria-hidden="true">${CHECK_ICON}${esc(T.linkCopied)}</span></span></button>`;
// Keep footer popovers in the visible viewport before focusing them. Prefer below the button,
// then above it; clamp to the viewport if neither side has enough room.
function openSharePopover(btn, box, control = box) {
  const spot = btn.closest('.top, .eshare .ebtn');
  spot.appendChild(box);
  box.style.top = '';
  if (btn.id !== 'share2') { control?.focus(); return; }
  const viewport = window.visualViewport;
  const inset = 8;
  const top = (viewport?.offsetTop ?? 0) + inset;
  const bottom = top + (viewport?.height ?? document.documentElement.clientHeight) - 2 * inset;
  box.style.maxHeight = `${Math.max(0, bottom - top)}px`;
  const rect = box.getBoundingClientRect();
  const anchor = spot.getBoundingClientRect();
  const above = anchor.top - (rect.top - anchor.bottom) - rect.height;
  const preferred = rect.bottom > bottom && above >= top ? above : rect.top;
  const y = Math.max(top, Math.min(preferred, bottom - rect.height));
  if (y !== rect.top) box.style.top = `${anchor.height + y - rect.top}px`;
  if (control && control !== box) box.scrollTop = Math.max(0, control.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom);
  control?.focus({ preventScroll: true });
}
let copiedTimer = 0;
function copied(btn) {
  const said = document.getElementById('shared');
  for (const other of document.querySelectorAll('.share.done')) other.classList.remove('done');
  btn.classList.add('done');
  if (said) said.textContent = T.linkCopied;
  clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => {
    btn.classList.remove('done');
    if (said) said.textContent = '';
  }, 2000);
}

// Puts `text` on the clipboard, or a promise of it. The write starts within the click: Safari
// refuses one that starts after a wait, such as the relay's answer, so the link goes to the
// clipboard as a promise (ClipboardItem) where the browser takes one. Answers whether it worked.
async function toClipboard(text) {
  if (typeof text !== 'string' && typeof ClipboardItem === 'function' && navigator.clipboard && navigator.clipboard.write) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': Promise.resolve(text).then((t) => new Blob([t], { type: 'text/plain' })) })]);
      return true;
    } catch { /* a browser without promised clipboard items: written below once the text is there */ }
  }
  try {
    await navigator.clipboard.writeText(await text);
    return true;
  } catch {
    return false;
  }
}

async function copyLink(btn, link) {
  if (await toClipboard(link)) copied(btn); else showLink(btn, link);
}

// The link a page shares: its member's ?u=, whether the page comes from their feed or their .zip
// ('' for a .zip without a username).
const shareLinkOf = (s) => (s.user ? pageLink(s.user) : '');

async function historyWrite(action, user, options) {
  const res = await fetch(api(`api/${action}/${encodeURIComponent(user)}`), options);
  const value = await res.json();
  if (!res.ok) throw new Error(value.error || 'store');
  return value;
}

// A member's kept export that the relay does not have yet (publishNeeded) is published without a
// question once TMDB has answered for its films and watchlist, while its page is still shown. The
// relay takes it from the browser that published it before (its publisher key), or when it matches
// the member's public RSS feed (lib/histories.js); otherwise the page says the link shows the feed.
async function publishExport(s) {
  if (!s.exportRecord || !s.publishNeeded || !s.user) return;
  await s.lookupDone;
  await findWanted(s);
  if (s.run !== runId) return;
  try {
    await publishHistory(s.user, s.exportRecord, s.films, s.wantedAll || [], () => s.run === runId);
    s.publishNeeded = false;
  } catch (e) {
    console.error(e);
    s.zip.unpublished = e.message === 'no_match' ? 'no_match' : 'failed';
    if (s.run === runId) render(s);
  }
}

// Publishes a kept export's shareable copy (no review text) with the films TMDB found for it. The
// relay takes it with this browser's publisher key, or when it matches the member's public RSS feed;
// its error (no_match, …) is thrown.
async function publishHistory(user, record, films, wanted, alive = () => true) {
  const bytes = await encodeHistory(shareableHistory(record, films, wanted));
  if (!alive()) throw new Error('left');
  const out = await historyWrite('history', user, { method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', ...ownerHeaders(ownerKey(user)) }, body: bytes });
  if (out.key) try { localStorage.setItem(ownerKeyName(user), out.key); } catch { /* the next export matches the feed again */ }
}

function showLink(btn, link) {
  const old = document.getElementById('linkbox');
  if (old) old.remove();
  const box = document.createElement('input');
  box.id = 'linkbox';
  box.className = 'linkbox';
  box.readOnly = true;
  box.setAttribute('aria-label', T.shareLink);
  box.addEventListener('blur', () => box.remove());
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape') btn.focus(); }); // the blur removes it
  box.value = link;
  openSharePopover(btn, box);
  box.select();
}

// ---------- every day of a year ----------

const dateDay = (iso) => new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso + 'T12:00:00Z'));
const heatCtx = (s) => ({
  count: (d) => (s.dayFilms.get(d) || []).length,
  today: new Date().toISOString().slice(0, 10),
  from: s.feed ? s.feed.from : null,
  T, monthShort, esc,
});
// A day's films: one film opens its sheet, several open the day's list. Either way a film's sheet
// walks the year's diary in watched order, each film titled with its day.
function dayDetail(s, date) {
  const day = s.dayFilms.get(date) || [];
  if (!day.length) return null;
  const year = date.slice(0, 4);
  const list = [...s.dayFilms.entries()].filter(([d]) => d.startsWith(year)).sort(([a], [b]) => a.localeCompare(b));
  const films = [], titles = [];
  let at = 0;
  for (const [d, fs] of list) { if (d === date) at = films.length; for (const f of fs) { films.push(f); titles.push(dateDay(d)); } }
  const r = reels.push({ title: dateDay(date), films, titles }) - 1;
  if (day.length === 1) return filmSheet(r, at);
  const rated = day.filter((f) => f.rating);
  const avg = rated.length ? rated.reduce((t, f) => t + f.rating, 0) / rated.length : null;
  const line = [T.films(day.length), rated.length ? T.onRated(stars(avg), rated.length) : ''].filter(Boolean).join(' · ');
  return {
    head: `<div class="ctry"><div><div class="k">${esc(T.everyDay)}</div><h2 class="mid" id="dtitle">${esc(dateDay(date))}</h2><div class="sub num">${esc(line)}</div></div></div>`,
    filmGroups: [filmGroup(day, r, { offset: at })],
  };
}

function yearCard(s) {
  const heat = s.dayFilms ? heatCtx(s) : null;
  const hy = heat && s.years.includes(s.heatYear) ? s.heatYear : s.year.year;
  const y = hy === s.year.year ? s.year : s.yearOf(hy);
  // From the feed, a year that began before its first entry is only partly there.
  const yearTitle = s.feed && s.feed.from > `${y.year}-01-01` ? T.yourYearFeed(y.year) : T.yourYear(y.year, y.partial);
  const r = reel(yearTitle, y.top);
  const pick = heat && s.years.length > 1
    ? `<div class="yhead"><div class="k">${esc(T.yourYearPick)}</div>${segmented(s.years.map((x) => ({ label: x, pressed: x === hy, attrs: { 'data-hy': x } })), { class: 'hm-yrs' })}</div>`
    : `<div class="k">${esc(yearTitle)}</div>`;
  return `<section class="card s12 year-card"><div class="head"><div>${pick}<div class="mid num">${esc(T.films(y.n))}</div></div>
    <div class="kv yk" style="margin-top:0">${y.tags.map(([t, k]) => `<div><b class="num">${n(k)}</b>${esc(T.tagged(t))}</div>`).join('')}
    ${y.avg != null ? `<div><b class="num">${stars(y.avg)}</b>${esc(T.avgYear(y.year - 1, y.prevAvg != null ? r2(y.prevAvg) : null))}</div>` : ''}
    <div><b class="num">${n(y.released)}</b>${esc(T.releasedIn(y.year))}</div></div></div>
    ${hasPosters(y.top) ? `<div class="posters p8">${y.top.slice(0, 8).map((f) => poster(f, r)).join('')}</div>` : heat ? '' : bars(y.months.map((v, i) => ({ v, l: monthShort(i), s: T.monthsShort[i] })), 110)}
    ${heat ? `<div class="year-hm"><div class="k">${esc(T.daysWith(daysWithFilms(hy, heat)))}</div>${heatBody(hy, heat)}</div>` : ''}</section>`;
}

let settleYear = () => {};
function wireYear(card, s) {
  const hm = card?.querySelector('.hm');
  if (!hm) return;
  const focusDay = wireHeat(hm, {
    tip: (d, k, state) => `<b>${esc(dateDay(d))}</b><span class="num">${esc(state === 'out' ? T.beforeFeed : k ? T.films(k) : T.noFilms)}</span>`,
    open: (d, cell) => openDetail(dayDetail(s, d), cell),
  });
  card.querySelector('.hm-yrs')?.addEventListener('click', (e) => {
    const button = e.target.closest('[data-hy]');
    if (!button || button.getAttribute('aria-pressed') === 'true') return;
    const start = document.timeline.currentTime ?? performance.now();
    const previous = +card.querySelector('[data-hy][aria-pressed="true"]').dataset.hy;
    const year = s.heatYear = +button.dataset.hy;
    settleYear(); // Settle the prior selection before sweeping to the latest one.
    card.insertAdjacentHTML('afterend', yearCard(s));
    const next = card.nextElementSibling;
    card.remove();
    const focus = wireYear(next, s);
    next.querySelector(`[data-hy="${year}"]`).focus({ preventScroll: true });
    settleYear = moveYear(card, next, Math.sign(year - previous), start, focus);
  });
  return focusDay;
}

// ---------- results ----------

// The results' arrival (arrive.js): one per set of results, carried on by each of its draws.
let arrival = null, arrivalFor = null;
function arrive(s) {
  if (arrivalFor === s && arrival) return arrival;
  if (arrival) arrival.stop();
  arrivalFor = s;
  arrival = s ? createArrival({ reduced: matchMedia('(prefers-reduced-motion: reduce)').matches, locale }) : null;
  return arrival;
}

function resolveSharedTitles(stats) {
  if (stats.zip?.shared) nameShared(stats.films);
}

function render(s) {
  settleYear();
  resolveSharedTitles(s);
  details = [];
  groups = new Map();
  const c = [];
  const tm = s.tm;
  waiting = !!(s.prog && !tm);

  // Films watched: totals and favourites, across the page
  const favs = s.favourites.length
    ? (hasPosters(s.favourites)
      ? `<div class="fv"><div class="k">${esc(T.favs)}</div><div class="favp">${(() => { const r = reel(T.favs, s.favourites); return s.favourites.map((f) => poster(f, r)).join(''); })()}</div></div>`
      : `<div class="fv"><div class="k">${esc(T.favs)}</div><div class="favs">${s.favourites.map((f) => `<div class="fav"><b>${esc(f.name)}</b><span class="num">${f.year || ''}</span></div>`).join('')}</div></div>`)
    : '';
  // Under the member's initial and username, two figures a row: hours of film (diary entries on a
  // .zip until TMDB answers) and reviews, then films liked and lists. A figure at 0, or one the
  // source does not hold (a feed has no lists), is left out and the next takes its place. The
  // member's picture is their Letterboxd profile picture, which the relay reads (avatarAnswer), in
  // the same circle as Game night's players; their initial stands in when Letterboxd has none.
  const figs = [
    tm ? (tm.hours ? [T.hoursN(tm.hours), T.hours] : null) : s.feed ? null : [n(s.entries), T.diaryN(s.entries)],
    s.reviews ? [n(s.reviews), T.reviewsOf(s.reviews)] : null,
    s.filmsLiked ? [n(s.filmsLiked), T.likedOf(s.filmsLiked)] : null,
    s.lists ? [n(s.lists), T.listsOf(s.lists)] : null,
  ].filter(Boolean);
  const me = s.user ? `<div class="me">${memberPicture(s.user, esc, 52)}<h1 class="nm">${esc(s.user)}</h1></div>` : '';
  const act = figs.length ? `<div class="act">${figs.map(([b, t]) => `<div><b class="num">${esc(b)}</b><span>${esc(t)}</span></div>`).join('')}</div>` : '';
  c.push(`<section class="card s12 band"><div class="hero${favs ? '' : ' nofav'}">
      ${me || act ? `<div class="pf">${me}${act}</div>` : ''}
      <div class="nb"><div class="k">${esc(s.feed ? T.filmsFeed(s.feed.entries) : T.filmsSeen)}</div><div class="big num${s.filmsWatched >= 10000 ? ' n5' : ''}">${n(s.filmsWatched)}</div></div>
      ${favs}
    </div></section>`);

  // Your ratings and Your day side by side, their charts at the foot of the cards so they line up.
  // Either one alone spans the row.
  const both = s.ratedCount && s.entries;
  if (s.ratedCount) {
    const most = s.ratingHist.reduce((b, h) => (h.n > b.n ? h : b));
    c.push(`<section class="card ${both ? 's7' : 's12'} fl"><div class="k">${esc(T.yourRatings)}</div><div class="mid num">${stars(s.avgRating)}</div>
      <div class="sub">${esc(T.ratingsLine(s.ratedCount, half(most.step) + T.star))}</div>
      <div class="chart">${bars(s.ratingHist.map(({ step, n }) => filmBar(`r:${step}`, T.yourRatings, half(step) + T.star, half(step), n,
        () => s.films.filter((f) => f.rating === step))), 120)}</div></section>`);
  }
  if (s.entries) {
    const w = s.weekday, top = w.indexOf(Math.max(...w));
    const second = w.reduce((b, x, i) => (i !== top && x > w[b] ? i : b), top === 0 ? 1 : 0);
    const ratio = w[top] / Math.max(1, w[second]);
    c.push(`<section class="card ${both ? 's5' : 's12'} fl"><div class="k">${esc(T.yourDay)}</div><div class="mid">${esc(T.theDay(T.daysLong[top]))}</div>
      <div class="sub">${esc(T.dayLine(w[top], s.entries, ratio, T.daysLong[second]))}</div>
      <div class="chart">${bars(w.map((v, i) => filmBar(`w:${i}`, T.yourDay, T.theDay(T.daysLong[i]), T.days[i], v,
        s.dayFilms && (() => diarySelection(s.dayFilms, weekdayIndex, i)))), 120)}</div></section>`);
  }

  if (s.year) c.push(yearCard(s));

  // The cards that need TMDB's stats. Until they are ready, each keeps its place with an empty
  // card of the same shape, so the cards around it never move; they then fade in once.
  const fresh = tm && !s.tmShown ? ' in' : '';
  if (tm) s.tmShown = true;
  const blank = (w) => `<i class="sk" style="width:${w}"></i>`;
  const blankRows = (k, img = '') => `<div class="rest">${Array.from({ length: k }, () => `<div>${img}<span class="n">${blank('55%')}</span>${blank('64px')}</div>`).join('')}</div>`;

  // Actors and directors
  if (tm) {
    const people = (title, kind, d, bestFoot) => {
      const gk = (r) => group(`${kind}:${r.id}`, { kicker: title, title: r.name, person: r, films: r.films });
      const pane = (list, value, dd) => `${podium(list, value, dd, gk)}${emptyFoot(list, dd.foot)}`;
      return rankingCard({ title, width: 's6', fresh, panes: [
        pane(d.most, (r) => T.films(r.n), { kicker: title, title: T.mostSeenP }),
        pane(d.best, ratedLine, { kicker: title, title: T.bestRatedP, foot: bestFoot }),
        pane(d.low, ratedLine, { kicker: title, title: T.lowRatedP, foot: T.lowFoot(MIN_RATED_FILMS) }),
      ] });
    };
    c.push(people(T.actors, 'a', tm.actors));
    c.push(people(T.directors, 'd', tm.directors, T.directorFoot(MIN_RATED_FILMS)));

    // Countries and the map
    const ct = tm.countries;
    countries = new Map(ct.most.map((r) => [r.id, r]));
    linked = ct.linked;
    for (const r of ct.most) group(`c:${r.id}`, { country: r.id });
    if (ct.most.length) {
      const lead = (r, line) => `<button type="button" class="ctry go" data-g="c:${esc(r.id)}" data-c="${esc(r.id)}" aria-haspopup="dialog">${flag(r.id)}<div><div class="mid">${esc(country(r.id))}</div><div class="sub num">${esc(line)}</div></div></button>`;
      const pct = (r) => Math.round((r.n / ct.linked) * 100);
      const foot = T.countryFoot(ct.linked, MIN_RATED_FILMS);
      const row = (value) => (r) => ({ g: `c:${r.id}`, c: r.id, img: flag(r.id), name: esc(country(r.id)), value: esc(value(r)) });
      const ratedPane = (list, title) => ledRanking(list, row(ratedLine), (r) => lead(r, T.onRated(stars(r.avg), r.rated)), { kicker: T.countries, title, foot });
      c.push(rankingCard({ title: T.countries, width: 's4', fresh, panes: [
        ledRanking(ct.most, row((r) => T.films(r.n)), (r) => lead(r, T.countryLead(r.n, pct(r))), { kicker: T.countries, title: T.mostSeenP, foot }),
        ratedPane(ct.best, T.bestRatedP), ratedPane(ct.low, T.lowRatedP),
      ], after: `<div class="foot">${esc(foot)}</div>` }));
      c.push(`<section class="card s8${fresh}"><div class="k">${esc(T.mapTitle)}</div>${worldMap(ct.most)}</section>`);
    }
  } else if (waiting) {
    const blankPod = `<div class="pod" aria-hidden="true">${[2, 1, 3].map((k) => `<div class="p r${k}"><span class="ph"></span><div class="nm">${blank('70%')}</div><div class="vl">${blank('50%')}</div><div class="ped">${k}</div></div>`).join('')}</div>`;
    const blankPeople = (title) => rankingCard({ title, width: 's6', loading: `${blankPod}${blankRows(2, '<span class="rk"></span><span class="ph"></span>')}<div class="all sk-all"></div>` });
    c.push(blankPeople(T.actors), blankPeople(T.directors));
    c.push(rankingCard({ title: T.countries, width: 's4', loading: `<div class="ctry hold-go"><span class="flag sk"></span><div style="flex:1"><div class="mid">${blank('60%')}</div><div class="sub">${blank('40%')}</div></div></div>
      ${blankRows(4, '<span class="rk"></span><span class="flag sk"></span>')}<div class="all sk-all"></div><div class="foot hold">${esc(T.countryFoot(s.filmsWatched, MIN_RATED_FILMS))}</div>` }));
    c.push(`<section class="card s8 wait" aria-busy="true"><div class="k">${esc(T.mapTitle)}</div>${worldMap([])}</section>`);
  }

  // Release years: most watched, best rated and lowest rated
  const ry = s.releaseYears;
  if (ry.most.length) {
    for (const r of ry.most) group(`y:${r.key}`, { kicker: T.releaseYears, title: String(r.key), films: r.films });
    // The year's films in one row of posters as wide as the card: best liked first, or for the
    // lowest rated years, lowest rated first (`films`).
    const lead = (r, line, films = r.films) => `<button type="button" class="lead go" data-g="y:${r.key}" aria-haspopup="dialog"><span class="mid num">${r.key}</span><span class="sub">${esc(line)}</span></button>
      ${hasPosters(films) ? posterRow(films, `${T.releaseYears} · ${r.key}`) : `<div class="sub">${films.slice(0, 3).map((f) => esc(f.name)).join(' · ')}</div>`}`;
    const mostRow = (r) => ({ g: `y:${r.key}`, name: `${r.key}`, value: esc(T.films(r.n)) });
    const ratedRow = (r) => ({ g: `y:${r.key}`, name: `${r.key}`, value: `${stars(r.avg)} · ${esc(T.ratedN(r.rated))}` });
    const ratedPane = (list, title, foot, films) => ledRanking(list, ratedRow, (r) => lead(r, T.onRated(stars(r.avg), r.rated), films?.(r)), { kicker: T.releaseYears, title, foot }) + emptyFoot(list, foot);
    c.push(rankingCard({ title: T.releaseYears, width: 's6', labels: T.sortsF, panes: [
      ledRanking(ry.most, mostRow, (r) => lead(r, T.films(r.n)), { kicker: T.releaseYears, title: T.mostSeen }),
      ratedPane(ry.best, T.bestRated, T.minRated(ry.minRated)), ratedPane(ry.low, T.lowRated, T.lowMinRated(ry.minRated), (r) => r.worst),
    ] }));
  }

  // Decades, and under the chart the favourite films of the decade it names; each bar opens its decade.
  if (s.decades.length) {
    const top = topDecade(s);
    for (const d of s.decades) group(`D:${d.decade}`, { kicker: T.decades, title: T.theDecade(d.decade), films: d.films });
    const dec = s.decades.length > 11 ? s.decades.filter((d) => d.decade >= 1930 || d.n >= top.n / 20) : s.decades;
    const favs = hasPosters(top.films) ? posterRow(top.films, T.decadeFavs(top.decade)) : `<div class="sub" style="margin:0">${top.films.slice(0, 3).map((f) => esc(f.name)).join(' · ')}</div>`;
    c.push(`<section class="card s6"><div class="k">${esc(T.decades)}</div><div class="mid">${esc(T.theDecade(top.decade))}</div><div class="sub num">${esc(T.films(top.n))}</div>
      ${bars(dec.map((d) => ({ v: d.n, l: T.decadeShort(d.decade), g: `D:${d.decade}` })), 150)}
      <div class="k" style="margin-top:16px">${esc(T.decadeFavs(top.decade))}</div>${favs}</section>`);
  }

  if (tm) {
    // Genres
    const g = tm.genres, gname = (id) => T.genreNames[id] || String(id);
    for (const r of g.most) group(`g:${r.id}`, { kicker: T.genres, title: gname(r.id), films: r.films });
    if (g.most.length) {
      const lead = (r, line) => `<button type="button" class="lead go" data-g="g:${r.id}" aria-haspopup="dialog"><span class="mid">${esc(gname(r.id))}</span><span class="sub">${esc(line)}</span></button>`;
      const row = (value) => (r) => ({ g: `g:${r.id}`, name: esc(gname(r.id)), value: esc(value(r)) });
      const ratedPane = (list, title, foot) => ledRanking(list, row(ratedLine), (r) => lead(r, T.onRated(stars(r.avg), r.rated)), { kicker: T.genres, title, foot }) + emptyFoot(list, foot);
      c.push(rankingCard({ title: T.genres, width: 's6', fresh, panes: [
        ledRanking(g.most, row((r) => T.films(r.n)), (r) => lead(r, T.films(r.n)), { kicker: T.genres, title: T.mostSeenP }),
        ratedPane(g.best, T.bestRatedP, T.genreFoot(MIN_RATED_FILMS)), ratedPane(g.low, T.lowRatedP, T.lowFoot(MIN_RATED_FILMS)),
      ] }));
    }

    // You and the TMDB average; the legend names the two dots. Its toggle shows the films rated
    // furthest from the average (the two largest gaps above it and the two below) or the closest;
    // each tab's Show all keeps that order and the comparison markers in either view.
    const vs = tm.vs;
    if (vs) {
      const diff = vs.you - vs.them;
      const pos = (x) => `${((x - 0.5) / 4.5) * 100}%`;
      // Within 0.1★, your dot would hide the average's: the average rings it instead.
      const dots = (c) => `<div class="db${Math.round(Math.abs(c.gap) * 100) <= 10 ? ' same' : ''}" aria-hidden="true"><span class="ln" style="left:${pos(Math.min(c.you, c.them))};width:calc(${pos(Math.max(c.you, c.them))} - ${pos(Math.min(c.you, c.them))})"></span><span class="av" style="left:${pos(c.them)}"></span><span class="me" style="left:${pos(c.you)}"></span></div>`;
      const line = (c) => esc(T.vsFilm(r1(c.you) + T.star, r2(c.them) + T.star));
      const pane = (i, list, all) => {
        const r = reel(T.vsTitle, list.map((c) => c.film)), ra = reel(T.vsTabs[i], all.map((c) => c.film));
        const notes = all.map((c) => ({
          line: `<span class="gap-note">${line(c)}</span>`,
          chart: dots(c),
        }));
        return `<div class="gaps">${list.map((c) => `<div class="gap">${poster(c.film, r)}<div class="t">${film(c.film)}<span>${line(c)}</span></div>${dots(c)}</div>`).join('')}</div>
          ${all.length > list.length ? showAll(all.length, { kicker: T.vsTitle, title: T.vsTabs[i], foot: T.vsFoot(vs.n, MIN.gapVotes), filmGroups: [filmGroup(all.map((c) => c.film), ra, { notes, textOnly: true, showRank: true })] }) : ''}`;
      };
      c.push(rankingCard({ title: T.vsTitle, width: 's6', labels: T.vsTabs, first: 0, fresh,
        before: `<div class="mid num">${diff > 0 ? '+' : ''}${r2(diff)} ${T.star}</div>
        <div class="sub">${esc(T.vsLine(r2(vs.you), r2(vs.them)))}</div>
        <div class="dleg" aria-hidden="true"><span><i class="me"></i>${esc(T.vsYou)}</span><span><i class="av"></i>${esc(T.vsThem)}</span></div>`,
        panes: [pane(0, [...vs.above, ...vs.below], vs.far), pane(1, vs.close.slice(0, 4), vs.close)],
        after: `<div class="foot">${esc(T.vsFoot(vs.n, MIN.gapVotes))}</div>` }));
    }
  } else if (waiting) {
    c.push(rankingCard({ title: T.genres, width: 's6', loading: `<div class="lead hold-go"><span class="mid">${blank('140px')}</span></div>${blankRows(4, '<span class="rk"></span>')}<div class="all sk-all"></div>` }));
    c.push(rankingCard({ title: T.vsTitle, width: 's6', labels: T.vsTabs, first: 0, loading: `<div class="mid">${blank('90px')}</div><div class="sub"><span class="hold">${esc(T.vsLine(r2(3.5), r2(3)))}</span></div>
      <div class="dleg"><span><i class="me"></i>${esc(T.vsYou)}</span><span><i class="av"></i>${esc(T.vsThem)}</span></div>
      <div class="gaps">${Array.from({ length: 4 }, () => '<div class="gap"><div class="po"></div><div class="t">' + blank('60%') + '<span>' + blank('40%') + '</span></div></div>').join('')}</div>
      <div class="all sk-all"></div><div class="foot hold">${esc(T.vsFoot(s.ratedCount, MIN.gapVotes))}</div>` }));
  }

  const monthCards = {};
  // Five stars
  if (s.fiveStars.length) {
    monthCards.stars = `<section class="card month-stars"><div class="k">${esc(T.fiveStars)}</div><div class="mid num">${esc(T.films(s.fiveStars.length))}</div>
      ${hasPosters(s.fiveStars) ? posterGrid(s.fiveStars, 10, { title: T.fiveStars }) : ranked(s.fiveStars.map((f) => ({ name: film(f), value: '' })), 5, { numbered: false, title: T.fiveStars, filmGroups: [filmGroup(s.fiveStars, reel(T.fiveStars, s.fiveStars))] })}</section>`;
  }

  // Months across all years
  if (s.entries) {
    const top = s.months.indexOf(Math.max(...s.months));
    monthCards.months = `<section class="card month-months"><div class="k">${esc(T.monthsTitle)}</div><div class="mid">${esc(T.busiest(monthName(top)))}</div><div class="sub">${esc(T.monthLine(s.months[top]))}</div>
      ${bars(s.months.map((v, i) => filmBar(`m:${i}`, T.monthsTitle, T.busiest(monthName(i)), T.monthsShort[i], v,
        s.dayFilms && (() => diarySelection(s.dayFilms, monthIndex, i)))), 120)}</section>`;
  }

  // Tags
  if (s.tags.length) {
    // A tag the year card names in words ("au cinéma") keeps that name here, the tag itself beside it.
    const tagName = (tag) => (T.tagged(tag) === `#${tag}` ? esc(T.tagged(tag)) : `${esc(T.tagged(tag))}<small>#${esc(tag)}</small>`);
    monthCards.tags = `<section class="card month-tags"><div class="k">${esc(T.tags)}</div><div class="mid">${esc(T.tagged(s.tags[0].tag))}</div><div class="sub">${esc(T.tagsLine(s.tags[0].tag, s.tags[0].n))}</div>
      ${ranked(s.tags.map((t) => ({ name: tagName(t.tag), value: esc(T.entries(t.n)) })), 5, { title: T.tags })}</section>`;
  }

  // Rewatches
  if (s.rewatchCount) {
    const films = s.rewatched.map(({ film }) => film);
    const counts = s.rewatched.map((f) => esc(T.times(f.n)));
    const filmGroups = [filmGroup(films, reel(T.rewatches, films), { showRank: true, notes: counts.map((trailing) => ({ trailing })) })];
    monthCards.rewatches = `<section class="card month-rewatches"><div class="k">${esc(T.rewatches)}</div><div class="mid num">${n(s.rewatchCount)}</div><div class="sub">${esc(T.rewatchLine(s.rewatchCount))}</div>
      ${ranked(films.map((f, i) => ({ name: film(f), value: counts[i] })), 5, { title: T.rewatches, filmGroups })}</section>`;
  }

  const monthStack = (...cards) => cards.some(Boolean) ? `<div class="month-stack">${cards.join('')}</div>` : '';
  const monthStacks = monthStack(monthCards.months, monthCards.rewatches) + monthStack(monthCards.stars, monthCards.tags);
  if (monthStacks) c.push(`<div class="month-group s12">${monthStacks}</div>`);

  // Most niche films: the films fewest people rated on TMDB. The title and its line on the left with
  // the headline beside them; the first film large on the left, the next five listed on the right.
  // The headline counts the films under the limit, and "show all" lists those films only.
  if (tm && tm.niche.length) {
    const list = tm.niche, votes = (f) => f.tmdb.votes ?? 0;
    const count = (f) => T.obscure(votes(f));
    const limit = list.some((f) => votes(f) < NICHE_FEW) ? NICHE_FEW : NICHE_FALLBACK;
    const under = list.filter((f) => votes(f) < limit).length;
    const r = reel(T.niche, list.slice(0, Math.max(NICHE_SHOWN, under)));
    const f = list[0], dirs = directorsOf(f);
    const th = (x) => (x.tmdb.poster ? `<img class="th${shown(tmdbImg(x.tmdb.poster, 'w92'))}" src="${tmdbImg(x.tmdb.poster, 'w92')}" alt="" loading="lazy">` : '<span class="th"></span>');
    const rows = list.slice(1, NICHE_SHOWN).map((x, i) => filmRow({ r, i: i + 1, cls: 'go', rank: i + 2, art: th(x), body: 'span.n', title: film(x), trailing: esc(count(x)) })).join('');
    const nicheFilms = list.slice(0, under);
    const filmGroups = [filmGroup(nicheFilms, r, { showRank: true, notes: nicheFilms.map((f) => ({ trailing: esc(count(f)) })) })];
    c.push(`<section class="card s12 niche${fresh}"><div class="head"><div><div class="k">${esc(T.niche)}</div><div class="sub">${esc(under ? T.nicheUnder(limit) : T.nicheFirst)}</div></div>
      <div class="big num">${esc(under ? T.films(under) : count(f))}</div></div>
      <div class="nb"><div class="nlead">${poster(f, r)}<div><div class="nv num">${esc(count(f))}</div><div class="nt">${film(f)}</div>${dirs ? `<div class="nd">${esc(dirs)}</div>` : ''}</div></div>
      <div>${rows ? `<div class="rest">${rows}</div>` : ''}${under > NICHE_SHOWN ? showAll(under, { kicker: T.niche, title: T.nicheAll, filmGroups }) : ''}</div></div></section>`);
  } else if (waiting) {
    c.push(`<section class="card s12 niche wait" aria-busy="true"><div class="head"><div><div class="k">${esc(T.niche)}</div><div class="sub">${blank('240px')}</div></div><div class="big">${blank('180px')}</div></div>
      <div class="nb"><div class="nlead"><div class="pob"><div class="po"></div></div><div><div class="nv">${blank('110px')}</div><div class="nt">${blank('160px')}</div></div></div>
      <div>${blankRows(NICHE_SHOWN - 1, '<span class="rk"></span><span class="th"></span>')}<div class="all sk-all"></div></div></div></section>`);
  }

  // Tiles: eight in two rows of four as on the approved design, six or seven as two rows of three,
  // four or five as one row of four. Reviews left them for the Films watched band. The watchlist's
  // tile joins after that cut, so it never takes another tile's place: five then show as rows of
  // three and seven as rows of four, the last tile two columns wide. Beside the cinematic
  // personality they go two across instead (below).
  const tiles = [];
  if (s.bigDay) tiles.push([T.bigDay(s.bigDay.n), T.bigDayLine(dateLong(s.bigDay.date)), null, null, false, 'day']);
  // While TMDB is asked, its three tiles (longest, oldest, second language) keep their place.
  if (waiting) tiles.push([], [], []);
  if (tm && tm.longest) tiles.push([T.runtime(tm.longest.tmdb.runtime), T.longestLine(tm.longest.name), tm.longest, T.longestTitle]);
  if (tm && tm.oldest) tiles.push([String(tm.oldest.year), T.oldestLine(tm.oldest.name), tm.oldest, T.oldestTitle]);
  if (tm && tm.languages.length > 1) tiles.push([language(tm.languages[1].id), T.secondLangLine(tm.languages[1].n)]);
  if (s.streak && s.streak.n > 1) tiles.push([T.streak(s.streak.n), T.streakLine, null, null, false, 'streak']);
  const first = s.firstEntry && !s.feed ? [dateLong(s.firstEntry), T.firstLog] : null;
  if (first) tiles.push(first);
  tiles.length = [8, 6, 4].find((k) => tiles.length >= k) || tiles.length;
  // The watchlist's films show only when its tile is pressed (s.wanted, read from the .zip or a
  // shared copy); an export kept before watchlists were has its count alone.
  if (s.watchlist) tiles.splice(tiles.at(-1) === first ? -1 : tiles.length, 0, [T.watchlist(s.watchlist), T.watchlistLine(s.watchlist), null, null, !!s.wanted?.length]);

  // The cinematic personality, from every film watched (a feed's last entries on a page from the
  // feed alone), ends the page with the tiles beside it: a square on five columns, the tiles on
  // seven, two across, their rows as tall as the square; a phone puts the tiles under it. While
  // TMDB is asked, its empty chart keeps the card's place.
  const radar = s.entries ? personalityCard(waiting ? [] : [{ user: s.user || T.vsYou, slot: 'me', profile: personality(s, { solo: true }) }], { T, esc },
    { scope: s.feed ? { feed: s.feed.entries } : {}, wait: waiting }) : '';
  const tileCards = tiles.length ? `<div class="tiles ${radar ? 's7' : 's12'}${tiles.length === 6 || tiles.length === 5 ? ' t3' : ''}${tiles.length === 5 || tiles.length === 7 ? ' tw' : ''}">${tiles.map(([b, t, f, title, wanted, milestone]) => (b == null ? `<div class="tile" aria-hidden="true"><div class="po"></div><div><b>${blank('80px')}</b><span>${blank('120px')}</span></div></div>`
    : wanted ? `<button type="button" class="tile" id="watchlist" aria-haspopup="dialog"${s.wantedPress ? ' aria-busy="true"' : ''}><div><b class="num">${esc(b)}</b><span>${esc(t)}</span></div></button>`
      : `<div class="tile"${milestone ? ` data-milestone="${milestone}"` : ''}>${f ? poster(f, reel(title, [f])) : ''}<div><b class="num">${esc(b)}</b><span>${esc(t)}</span></div></div>`)).join('')}</div>` : '';
  c.push(radar ? `<div class="persona-row s12">${radar}${tileCards}</div>` : tileCards);

  // TMDB loading, in the header between the name and Share: a label, a bar and the count. Its
  // width does not change as the count grows (an unseen full count holds it), so nothing moves.
  const p = s.prog;
  const prog = p ? (() => {
    const label = T.tmdbLoading(p.done, p.total), full = `${n(p.total)} / ${n(p.total)}`;
    return `<div class="prog${p.gone ? ' gone' : p.end ? ' end' : ''}" id="prog" role="progressbar" aria-valuemin="0" aria-valuemax="${p.total}" aria-valuenow="${p.done}" aria-valuetext="${esc(label)}" title="${esc(label)}">
      <span class="lbl" aria-hidden="true">TMDB</span><span class="trk" aria-hidden="true"><i class="fill" style="transform:scaleX(${p.total ? p.done / p.total : 1})"></i></span>
      <span class="ct num" aria-hidden="true"><span class="now">${n(p.done)} / ${n(p.total)}</span><span class="max">${full}</span></span></div>`;
  })() : '';
  // Share copies the page's link, its member's ?u=, which needs nothing from TMDB, so it shows
  // whatever TMDB's state.
  const known = shareLinkOf(s);
  const share = known
    ? `<div class="cmp-entry">${shareLabel('share', 'btn2', T.share)}<button type="button" class="btn2" id="compare" aria-haspopup="dialog">${esc(T.compare.action)}</button><span class="sr" role="status" id="shared"></span></div>`
    : '';
  const endShare = known
    ? `<section class="card eshare" aria-labelledby="esht"><div class="etxt"><h2 id="esht">${esc(T.shareEnd)}</h2>
        <p class="elink">${esc(known.replace(/^https?:\/\//, ''))}</p></div>
        <div class="ebtn">${shareLabel('share2', 'btn', T.shareMine)}</div></section>`
    : '';
  const z = s.zip;
  const notes = [
    z && z.other ? esc(T.zipOther(z.user)) : '',
    s.staleAt ? esc(T.staleCopy(dateLong(localDay(s.staleAt)))) : '',
    z && z.feedFailed ? esc(z.shared ? T.sharedFeedFail : T.zipFeedFail) : '',
    z && z.gap ? esc(z.shared ? T.sharedGap : T.zipGap) : '',
    z && z.user && !z.kept && !z.shared ? esc(T.zipUnkept(z.user)) : '',
    z && z.unpublished ? esc(T.zipUnpublished[z.unpublished](z.user)) : '',
    s.note ? esc(s.note) : '',
  ].filter(Boolean);
  const since = s.joined ? `<span class="since"> · ${esc(T.since)} ${esc(monthYear(s.joined))}</span>` : '';
  app.innerHTML = `<main class="wrap">
    <header class="top"><div class="who"><b>${logoButton()}</b>${since ? `<span class="muted">${since}</span>` : ''}${s.updating ? updatingMark : ''}</div>
      ${prog}
      <div class="acts">${s.feed ? `<button type="button" class="btn2" id="addmore" aria-haspopup="dialog">${esc(T.addMore)}</button>` : ''}${share}<button type="button" class="btn2" id="again">${esc(T.another)}</button>${themeButton()}</div></header>
    ${s.feed ? `<p class="scope">${esc(T.feedScope(s.feed.entries, dateLong(s.feed.from), dateLong(s.feed.to)))}</p>` : ''}
    ${notes.map((t) => `<p class="note" role="status">${t}</p>`).join('')}
    <div class="grid">${c.join('')}
      ${endShare}
    </div>
    <footer class="legal"><p>${esc(s.feed ? T.legalFeed : z?.shared ? T.legalShared : T.legal)}</p>
      ${tm ? `<p class="credit"><a href="https://www.themoviedb.org/" target="_blank" rel="noopener"><img src="vendor/tmdb-logo.svg" alt="TMDB" width="110" height="14"></a><span>${esc(T.tmdbCredit)} ${esc(T.wikidataCredit)}</span></p>` : ''}</footer>
  </main>`;
  wire(app);
  wirePersonality(app, openDetail);
  arrive(s).drawn(app);
  wireYear(app.querySelector('.year-card'), s);
  watchResultLayout(app.querySelector('.grid'));
  document.getElementById('again').addEventListener('click', () => home());
  wireAppearance();
  document.getElementById('addmore')?.addEventListener('click', addMore);
  document.getElementById('compare')?.addEventListener('click', (e) => comparePicker(e.currentTarget, [s.user]));
  document.getElementById('watchlist')?.addEventListener('click', () => openWatchlist(s));
  for (const link of app.querySelectorAll('button.share')) link.addEventListener('click', () => copyLink(link, shareLinkOf(s)));
}

const validCompare = (users) => users.length >= 2 && users.length <= MAX_MEMBERS
  && new Set(users).size === users.length && users.every((user) => USERNAME.test(user));
const ratingLabel = (value) => value ? esc(half(value) + T.star) : '–';

// Copies `link`, saying so beside `button` for two seconds; a browser that refuses the clipboard
// shows the link selected beside it instead.
async function copyBeside(button, link) {
  if (await toClipboard(link)) {
    if (!button.isConnected) return;
    const status = document.createElement('span');
    status.className = 'cmp-invite-status';
    status.setAttribute('role', 'status');
    button.parentElement.querySelector('.cmp-invite-status')?.remove();
    button.after(status);
    status.textContent = T.linkCopied;
    setTimeout(() => status.remove(), 2000);
  } else if (button.isConnected) {
    const input = document.createElement('input');
    input.readOnly = true;
    input.className = 'cmp-invite-link';
    input.value = link;
    input.setAttribute('aria-label', T.shareLink);
    input.addEventListener('blur', () => input.remove());
    button.after(input);
    input.focus();
    input.select();
  }
}
// The picker's invitation: the comparison link the member would join, names only, in their order.
const copyInvite = (button, group) => copyBeside(button, pageLink(group));

// The film counts of the members the relay has a published history for (POST /api/histories), in
// one call that reads neither Letterboxd nor TMDB. Throws when the relay cannot answer, which says
// nothing about whether a member has shared a .zip.
async function sharedHistoryCounts(users) {
  const response = await fetch(api('api/histories'), { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ users }), signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error('Shared history lookup failed');
  const { histories } = await response.json();
  if (!histories || typeof histories !== 'object' || Array.isArray(histories)) throw new Error('Invalid shared history lookup');
  return new Map(users.filter((user) => Number.isSafeInteger(histories[user]) && histories[user] >= 0)
    .map((user) => [user, histories[user]]));
}

function comparePicker(invoker, users) {
  openComparePicker(invoker, users, { T, esc, usernameOf,
    async localCounts() {
      const exports = await openExports();
      const records = (await exports?.all()) || [];
      return new Map(records.filter((r) => r?.v === HISTORY_VERSION && USERNAME.test(r.user || ''))
        .map((r) => [r.user, recordStats(r).filmsWatched]));
    },
    sharedCounts: sharedHistoryCounts,
    invite: copyInvite, open: (group) => location.assign(userAddress(group)),
  });
}

// TMDB for `films` outside a member page's own lookup (compared members, watchlists): first this
// browser's kept films, then the relay. Identical lookup keys share one slot in a relay batch;
// unmatched .zip titles still need lookup.
// Without `relay`, only the kept films.
async function findFilms(films, alive, { relay = true } = {}) {
  const kept = await openKept();
  if (!alive()) return;
  if (kept) await kept.films(films);
  if (!alive()) return;
  const missing = new Map();
  for (const f of films) {
    if (f.tmdb !== undefined) continue;
    const [key] = filmKeys(f);
    if (!missing.has(key)) missing.set(key, []);
    missing.get(key).push(f);
  }
  if (missing.size && relay) {
    let status;
    try { status = await (await fetch(api('api/status'))).json(); } catch { return; }
    if (!status?.tmdb || !alive()) return;
    const relay = filmRelay(status);
    await relay.find([...missing.values()].map(([first]) => first), { alive, onAnswer: (found) => {
      for (const f of found) {
        const [key] = filmKeys(f);
        for (const duplicate of missing.get(key)) duplicate.tmdb = f.tmdb;
      }
      if (kept) kept.keepFilms(found);
    } });
  }
  if (kept && alive()) kept.forgetOld();
}

// A shared copy names a film found on TMDB by its id alone; once found, it takes TMDB's title.
function nameShared(films) {
  for (const f of films || []) if (f.ref && f.tmdb?.title) f.name = f.tmdb.title;
}

// Once TMDB answered for the watchlist's rows (s.wantedAll) and the member's films, the films still
// on it: an entry logged since the export carries the id TMDB found for its diary film, so a film
// logged under another title leaves; a title is matched only now.
function settleWanted(s) {
  nameShared(s.wantedAll);
  s.wanted = stillWanted(s.wantedAll, loggedFilms(s.logged, s.films));
  s.watchlist = s.wanted.length;
}

// On a member page, the watchlist's rows are asked of TMDB after the page's own films, so their
// posters wait for the tile's press and their ids for publishing, not the page's first draw; the
// list settles once the page's own lookup (s.lookupDone) has found the films logged since. If the
// count changed, the page is drawn again, only while it is still the page shown (s.run).
function findWanted(s) {
  if (!s.wantedAll?.length) return Promise.resolve();
  return s.wantedDone ||= Promise.all([
    findFilms(s.wantedAll, () => s.run === runId).catch((e) => console.error(e)),
    s.lookupDone?.catch((e) => console.error(e)),
  ]).then(() => {
    const before = s.watchlist;
    settleWanted(s);
    if (s.run === runId && s.watchlist !== before) render(s);
  });
}

// ---------- a comparison ----------

// A comparison link (?u=a,b,…) names two to six members in its own order. A member is ready once
// their history is here: their published copy, preferred so everyone on the link compares the same
// history, or else a .zip this browser keeps ("This browser only"). Until then a member who has not
// shared a .zip waits in the roster, grey, and pressing them opens the .zip card for them. The
// results, Game night and Watch together use the ready members alone, each in the colour of their
// place in the link (side.slot); a member who adds their .zip joins them in place (joinCompare).
let compareNow = null;
const compareShown = () => !!compareNow?.alive();
const ready = (side) => !!side.stats;
const zipWaiting = (side) => side.error === 'missing_zip';

async function loadCompare(users) {
  const run = ++runId;
  arrive(null);
  reels = [];
  groups = new Map();
  setUser(users);
  const c = compareNow = {
    alive: () => run === runId, users, loading: true, best: [false, true], version: 0,
    sides: users.map((user, slot) => ({ user, slot })),
  };
  comparePage(c);
  const reads = (async () => {
    const [exports, members] = await Promise.all([openExports(), openMembers()]);
    // Members this browser read before are compared at once from their kept copies, marked
    // Updating, while the relay is asked again; with fewer than two, the page waits as before.
    const early = await Promise.all(c.sides.map((side) => keptMember(side.user, { exports, members, requireArchive: true, preferShared: true }).catch((e) => console.error(e))));
    if (!c.alive()) return;
    if (early.filter((m) => m?.stats).length >= 2) {
      c.sides.forEach((side, i) => { if (early[i]?.stats) Object.assign(side, early[i], { localOnly: early[i].source === 'zip' }); });
      c.early = true;
      c.updating = true;
      drawUpdating(c);
      drawRoster(c);
      void settleCompare(c, { relay: false });
    }
    await Promise.all(c.sides.map(async (side) => {
      const member = await compareMember(side.user, exports, c.alive, members);
      if (!c.alive()) return;
      // The same answer keeps the member as drawn from the kept copy.
      if (ready(side) && sameAnswer(side.raw, member.raw)) Object.assign(side.stats, { staleAt: member.stats?.staleAt });
      else {
        if (ready(side) || member.stats) c.early = false;
        Object.assign(side, { stats: undefined, error: undefined, source: undefined }, member);
      }
      drawRoster(c);
    }));
    if (c.alive()) { c.loading = false; c.updating = false; drawUpdating(c); }
  })();
  // Watched from before the reads finish, so a person who comes back meanwhile is not missed; a
  // failed read surfaces here, not in the watch.
  watchPending(c, reads.catch(() => {}));
  await reads;
  if (!c.alive()) return;
  // Every member as drawn from the kept copies, with TMDB for all their films: nothing to draw again.
  if (c.early && c.whole) { drawRoster(c); return drawNotes(c); }
  await settleCompare(c);
}

// A member's history on a comparison: the relay's copy, or else a .zip this browser keeps, which
// is `localOnly` ("This browser only") until the relay has a copy.
async function compareMember(user, exports, alive, members) {
  let member;
  try { member = await readMember(user, { exports, members, requireArchive: true, preferShared: true, alive }); }
  catch (e) { console.error(e); member = { error: 'failed' }; }
  if (!alive()) return member;
  return { ...member, localOnly: member.source === 'zip', limited: member.error === 'failed' && await relayRefuses() };
}

// A member's published copy and nothing else, read within SHARED_READ ms: what a look-up or a
// finished upload takes in (never a kept .zip, and no question about the relay's limit, so a stalled
// relay cannot hold the look-up). Null when the relay has no copy to give.
async function sharedMember(user) {
  try {
    const member = await readMember(user, { requireArchive: true, signal: AbortSignal.timeout(SHARED_READ) });
    return member.source === 'shared' ? { ...member, localOnly: false } : null;
  } catch (e) {
    console.error(e);
    return null;
  }
}

// The one way a member's history changes once the comparison is drawn: a relay copy always takes
// over, while a history kept in this browser only never replaces one (everyone on the link compares
// the relay's). Says whether it took the history.
function takeMember(side, member) {
  if (!member.stats || (member.localOnly && ready(side) && !side.localOnly)) return false;
  Object.assign(side, member, { error: undefined });
  return true;
}

// Finds the ready members' films on TMDB (only those not looked up yet) and draws the results; then
// their watchlists for Watch together. A newer call (a member joined meanwhile) takes over.
// Without `relay` (members drawn from their kept copies), TMDB comes only from this browser's kept
// films, and c.whole says once they covered every film and watchlist film.
async function settleCompare(c, { relay = true } = {}) {
  const version = ++c.version, current = () => c.alive() && version === c.version;
  const members = c.sides.filter(ready);
  const stats = members.map((s) => s.stats);
  if (members.length < 2) { c.model = null; return drawCompare(c, members); }
  c.matching = true;
  drawNotes(c);
  try { await findFilms(stats.flatMap((s) => s.films).filter((f) => f.tmdb === undefined), current, { relay }); } catch (e) { console.error(e); }
  if (!current()) return;
  c.matching = false;
  stats.forEach(resolveSharedTitles);
  c.model = (members.length === 2 ? compareMembers : compareGroup)(stats);
  c.model.persona = { profiles: stats.map((s) => personality(s)) };
  drawCompare(c, members);
  // Watch together waits for the watchlists' own lookup, one batch for every member; the other
  // cards do not.
  const listed = stats.filter((s) => s.wantedAll);
  try { await findFilms(listed.flatMap((s) => s.wantedAll).filter((f) => f.tmdb === undefined), current, { relay }); } catch (e) { console.error(e); }
  if (!current()) return;
  for (const s of listed) settleWanted(s);
  c.model.watch = watchTogether(stats);
  if (!relay) c.whole = stats.every((s) => s.films.concat(s.wantedAll || []).every((f) => f.tmdb !== undefined));
  const card = app.querySelector('.cmp-watch');
  if (!card) return;
  card.outerHTML = watchCard(c.model.watch, members, compareContext());
  wireAll(app.querySelector('.cmp-watch'));
}

// Members who add their .zip join the results without the page being drawn again: the roster,
// notes and cards change in place, Game night takes them from its next round, and one status line
// says who joined.
async function joinCompare(c, joined) {
  drawRoster(c);
  await settleCompare(c);
  if (!c.alive() || !joined.length) return;
  const list = new Intl.ListFormat(T.locale, { type: 'conjunction' });
  document.getElementById('cmp-said').textContent = T.compare.joined(list.format(joined.map((s) => s.user)));
}

// Members still waiting for a .zip, or compared from this browser only, are looked up again only when
// the page is shown after being hidden: no timer runs. The page where a member's .zip is added
// joins them at once (importFor); every other page on the link finds them when it loads or is shown
// again. A look-up asks only the relay's history counts, never Letterboxd or TMDB; a member found
// there has their history read (within SHARED_READ ms) and joins in place, and a failed look-up keeps
// the results shown. A person who comes back while the page's first reads (`first`) or an earlier
// look-up still run gets one look-up once they end, if the page is still shown and someone waits. A
// count answered while the page is hidden starts no history read; a read already under way still
// joins its member.
const SHARED_READ = 20000;
const needsCopy = (side) => zipWaiting(side) || !!side.localOnly;
function watchPending(c, first) {
  let running = null, again = false;
  const waiting = () => c.sides.filter(needsCopy).map((s) => s.user);
  const lookUp = async () => {
    const names = waiting();
    const found = await sharedHistoryCounts(names);
    const now = names.filter((user) => found.has(user));
    if (now.length && c.alive() && !document.hidden) await addPublished(c, now);
  };
  const run = (work) => {
    running = work.catch((e) => console.error(e)).finally(() => {
      running = null;
      if (!again) return;
      again = false;
      if (c.alive() && !document.hidden && waiting().length) run(lookUp());
    });
  };
  function onVisibility() {
    if (!c.alive() || (!running && !waiting().length)) return document.removeEventListener('visibilitychange', onVisibility);
    if (document.hidden) return;
    if (running) again = true;
    else run(lookUp());
  }
  document.addEventListener('visibilitychange', onVisibility);
  run(first);
}

// Reads the members the relay now has a history for and joins them, drawing them without waiting
// for TMDB.
async function addPublished(c, users) {
  const joined = [];
  let changed = false;
  await Promise.all(users.map(async (user) => {
    const side = c.sides.find((s) => s.user === user);
    const member = await sharedMember(user);
    // A copy the page took meanwhile (its own upload) is newer than this answer.
    if (!member || !c.alive() || !needsCopy(side)) return;
    const was = ready(side);
    if (!takeMember(side, member)) return;
    changed = true;
    if (!was) joined.push(side);
  }));
  if (changed && c.alive()) void joinCompare(c, joined);
}

// A member's .zip card: Add more data's card, in front of the page, for that member. What becomes
// public is said before the file is chosen. `onFile` takes the file chosen or dropped; the card's
// `say` shows what is being done with it and `done` closes it.
function zipCard(user, onFile) {
  const card = {
    cls: 'zipcard', kicker: T.compare.forMember(user), title: T.zipTitle, status: '', error: '',
    get html() { return zipSheet({ error: this.error, status: this.status, busy: this.busy }); },
    onFile: (file) => card.busy || onFile(file),
    shown: () => dlg?.open && trail[trail.length - 1] === card,
    say(state) {
      Object.assign(card, state);
      if (card.shown()) redraw(dlg.querySelector('.dbody'), card.html);
    },
    done() {
      card.busy = false;
      if (card.shown()) closeDetail();
    },
  };
  openDetail(card);
  return card;
}

// The record of `file`, checked as Home checks a .zip (recordStats refuses an empty export) and to be
// `user`'s export (profile.csv), or the words saying why it is refused.
async function exportOf(file, user) {
  const t = T.compare;
  let record;
  try { record = await readExport(file); recordStats(record); } catch (e) { console.error(e); return { error: exportError(e) }; }
  if (!record.user) return { error: t.anonymousZip(user) };
  if (record.user !== user) return { error: t.wrongZip(user, record.user) };
  return { record };
}

// Keeps `user`'s export record in this browser and publishes it as on a member's page
// (publishHistory), once TMDB has answered for its films and watchlist; `say` shows each step.
// Answers the member read from it and `error`, the words saying why the relay refused the copy ('' once
// published), or nothing once `alive()` says the page moved on. A record that cannot be read throws.
async function shareExport(user, record, say, alive) {
  const t = T.compare;
  const exports = await openExports();
  const kept = !!exports && await exports.put(user, record);
  rememberCompareName(user);
  if (!alive()) return null;
  say({ status: T.readingFeed(user) });
  const member = await readMember(user, { record, exports: kept ? exports : null, alive });
  if (!alive()) return null;
  if (!member.stats) throw new Error(member.error || 'failed');
  const s = member.stats;
  say({ status: t.metadata });
  try { await findFilms(lookups(s).concat(s.wantedAll || []).filter((f) => f.tmdb === undefined), alive); } catch (e) { console.error(e); }
  if (!alive()) return null;
  if (s.wantedAll) settleWanted(s);
  say({ status: t.publishing });
  let error = '';
  try { await publishHistory(user, s.exportRecord, s.films, s.wantedAll || [], alive); }
  catch (e) { console.error(e); error = e.message === 'no_match' ? t.zipNoMatch(user) : t.zipNotPublished(user); }
  s.publishNeeded = !!error;
  return { member, error };
}

// A waiting member's .zip joins the results whether or not the relay took it: as published, or as
// This browser only, with the card left open on what went wrong.
function openZipFor(c, side) {
  const card = zipCard(side.user, (file) => importFor(c, side, file, card));
}

async function importFor(c, side, file, card) {
  const user = side.user;
  const fail = (error) => card.say({ busy: false, status: '', error });
  card.say({ busy: true, status: T.reading, error: '' });
  const { record, error: refused } = await exportOf(file, user);
  if (refused) return fail(refused);
  let shared;
  try { shared = await shareExport(user, record, card.say, c.alive); } catch (e) { console.error(e); return c.alive() && fail(exportError(e)); }
  if (!shared) return;
  const { member, error } = shared;
  // Published, the member is compared from the relay's copy like on every other page; refused, from
  // this browser only (takeMember keeps a relay copy another page published meanwhile).
  const copy = error ? null : await sharedMember(user);
  if (!c.alive()) return;
  const was = ready(side);
  takeMember(side, copy || { ...member, localOnly: true });
  if (error) fail(error);
  else card.done();
  await joinCompare(c, was ? [] : [side]);
}

const compareContext = () => ({ T, esc, film, poster, filmArt, filmRow, photo, group, reel, half, r2, n, showAll, filmGroup, rankingCard });

// The arrow into a tray that marks a member who can add a .zip.
const UPLOAD_ICON = '<svg class="cmp-upload" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 11V2m-3 3 3-3 3 3M3 10v4h10v-4"/></svg>';

function compareChip(side) {
  const t = T.compare;
  const waiting = zipWaiting(side);
  if (side.stats || waiting) {
    const count = side.stats && T.films(side.stats.filmsWatched);
    const upload = waiting || side.localOnly;
    const label = waiting ? t.zipNeeded : side.localOnly ? `${count} · ${t.browserOnly}` : count;
    return memberPill(side.user, waiting ? 'pending' : side.slot, esc, {
      className: `cmp-chip${waiting ? ' cmp-wait' : side.localOnly ? ' cmp-local' : ''}`,
      detail: `<small>${esc(label)}</small>`, button: upload, end: upload ? UPLOAD_ICON : '',
      attrs: upload ? { 'data-zip-for': side.user, 'aria-haspopup': 'dialog' } : { tabindex: -1 },
    });
  }
  const info = side.error === 'not_found' ? t.noProfile : side.error === 'empty_feed' ? t.noDiary
    : side.error ? (side.limited ? t.relayLimit(limitWhen()) : t.unreadableFeed) : t.checking;
  return `<span class="cmp-chip cmp-plain" tabindex="-1">${memberName(side.user, 'pending', esc)} <span>${esc(info)}</span></span>`;
}

// Draws `html` into `region` in place of what it showed, keeping the page's scroll and, where the
// same control is drawn again (the same id or words in the same named group of choices, at the same
// place among them), the focus; when it is gone, `fallback()` takes the focus. A choice's group is
// its sort control's card (data-tabs) or its labelled group, so the pair's Lowest rated for one
// member is not the group's films' Lowest rated.
function redraw(region, html, fallback) {
  const y = window.scrollY, active = document.activeElement;
  const inside = active !== region && region.contains(active);
  const group = (el) => el.closest('[data-tabs]')?.dataset.tabs ?? el.closest('[role="group"][aria-label]')?.getAttribute('aria-label') ?? '';
  const name = (el) => `${el.id || el.getAttribute('aria-label') || el.textContent}\u0000${group(el)}`;
  const like = (root) => [...root.querySelectorAll(active.tagName)].filter((el) => name(el) === name(active));
  const at = inside ? like(region).indexOf(active) : -1;
  region.innerHTML = html;
  if (inside) (like(region)[at] || fallback?.())?.focus({ preventScroll: true });
  if (window.scrollY !== y) window.scrollTo(window.scrollX, y);
}

// The roster changes one member at a time: a member's chip whose drawing did not change stays the
// same element, so the focus on it, and a card opened from it, keep their place; a chip drawn anew
// (the member joined) takes the focus its old one had. A card's return to a chip drawn anew is
// detailDialog's.
function drawRoster(c) {
  const region = document.getElementById('cmp-roster');
  const items = c.sides.map((s) => [s.user, compareChip(s)]);
  if (!c.loading && c.users.length < MAX_MEMBERS) items.push(['', `<button type="button" class="cmp-chip cmp-plain cmp-add" id="add-someone" aria-haspopup="dialog">+ ${esc(T.compare.addSomeone)}</button>`]);
  const y = window.scrollY, old = new Map([...region.children].map((li) => [li.dataset.cmpScope, li]));
  items.forEach(([user, html], i) => {
    let li = old.get(user);
    old.delete(user);
    if (li?.drawn === html) return;
    const next = document.createElement('li');
    next.dataset.cmpScope = user;
    next.innerHTML = html;
    next.drawn = html;
    const focused = li?.contains(document.activeElement);
    if (li) li.replaceWith(next);
    else region.insertBefore(next, region.children[i] || null);
    if (focused) next.querySelector('button, [tabindex]')?.focus({ preventScroll: true });
  });
  for (const li of old.values()) li.remove();
  if (window.scrollY !== y) window.scrollTo(window.scrollX, y);
}

function drawNotes(c) {
  const t = T.compare, members = c.sides.filter(ready);
  const feedNotes = members.flatMap(({ user, stats }) => {
    const zip = stats.zip;
    const note = stats.staleAt ? T.staleCopy(dateLong(localDay(stats.staleAt))) : zip?.feedFailed ? t.feedFailed : zip?.gap ? t.feedGap : '';
    return note ? [`<strong>${esc(user)}</strong> · ${esc(note)}`] : [];
  });
  const status = c.matching ? t.metadata : c.model?.limited ? t.partial : '';
  // Only a feed the relay could not read is worth trying again; a missing member or diary says so on
  // its own chip while the others are compared.
  const failed = c.sides.some((s) => s.error && !zipWaiting(s) && s.error !== 'not_found' && s.error !== 'empty_feed');
  redraw(document.getElementById('cmp-notes'), `${feedNotes.length ? `<p class="note cmp-feed-note">${feedNotes.join('<br>')}</p>` : ''}
    ${status ? `<p class="note cmp-status">${esc(status)}</p>` : ''}
    ${!c.loading && members.length < 2 ? `<p class="note cmp-gate">${esc(t.gate)}</p>` : ''}
    ${failed && !c.loading ? `<div class="cmp-recovery"><button type="button" class="btn2" id="retry-compare">${esc(t.retry)}</button><a class="link" href="${esc(userAddress(null))}">${esc(t.home)}</a></div>` : ''}`);
}

// The comparison's Updating mark, beside its title while members drawn from their kept copies are
// read again.
function drawUpdating(c) {
  const mark = document.getElementById('updating');
  if (!c.updating) return mark?.remove();
  if (!mark) document.querySelector('.compare .top .who')?.insertAdjacentHTML('beforeend', updatingMark);
}

// The parts of the comparison that change as members join: the roster, the notes, Game night (from
// its next round) and the cards.
function drawCompare(c, members) {
  if (!c.alive()) return;
  drawRoster(c);
  drawNotes(c);
  const ctx = compareContext();
  details = [];
  // The cinematic personality follows Taste match and Watch together, each member in their colour.
  const persona = c.model?.persona ? personalityCard(members.map((s, i) => ({ user: s.user, slot: slotOf(members, i), profile: c.model.persona.profiles[i], films: s.stats?.filmsWatched })), ctx, { headline: true }) : '';
  c.view = c.model && (members.length === 2 ? compareView(c.model, members, c.best, { ...ctx, persona }) : groupCompareView(c.model, members, { ...ctx, persona }));
  const stats = document.getElementById('compare-stats');
  // Game night takes new members, or a member's new history, from its next round.
  const changed = members.length !== c.gameStats?.length || members.some((s, i) => s.stats !== c.gameStats[i]);
  c.gameStats = members.map((s) => s.stats);
  if (c.view && !c.game) {
    document.getElementById('cmp-game-slot').innerHTML = gameNightSlot;
    c.game = mountGameNight(app, members, {
      ...ctx, tmdbImg, users: c.users,
      openGuess: (film, title, ratings) => openDetail(filmCard(film, title, { ratings, ratingClass: 'gn-sheet-ratings' })),
    });
  } else if (c.game && changed) c.game.update(members);
  // A control gone from the cards (the pair's director map, once a third member joins) leaves the
  // focus on the selected view's button.
  redraw(stats, c.view ? c.view.cards() : '', selectedMode);
  wireTabs(stats);
  wireAll(stats);
  wirePersonality(stats, openDetail);
  document.getElementById('cmp-credit').hidden = !c.view;
}

// The comparison's page, drawn once per link; drawCompare fills it in.
function comparePage(c) {
  const t = T.compare;
  waiting = false;
  details = [];
  app.innerHTML = `<main class="wrap compare">
    <header class="top"><h1 class="who"><b>${logoButton()}</b><span class="cmp-title muted">· ${esc(t.action)}</span></h1>
      <div class="acts">${shareLabel('share', 'btn2', T.share)}${themeButton()}<span class="sr" role="status" id="shared"></span></div></header>
    <ul class="scope cmp-scope" id="cmp-roster"></ul>
    <div id="cmp-notes"></div>
    <p class="sr" role="status" id="cmp-said"></p>
    <div id="cmp-game-slot"></div>
    <div id="compare-stats" class="grid"></div>
    <footer class="legal" id="cmp-credit" hidden><p>${esc(t.credit)}</p><p class="credit"><a href="https://www.themoviedb.org/" target="_blank" rel="noopener"><img src="vendor/tmdb-logo.svg" alt="TMDB" width="110" height="14"></a><span>${esc(T.tmdbCredit)}</span></p></footer>
  </main>`;
  const share = document.getElementById('share');
  share.addEventListener('click', () => copyLink(share, pageLink(c.users)));
  document.getElementById('cmp-roster').addEventListener('click', (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    if (button.id === 'add-someone') return comparePicker(button, c.users);
    const side = c.sides.find((s) => s.user === button.dataset.zipFor);
    if (side) openZipFor(c, side);
  });
  document.getElementById('cmp-notes').addEventListener('click', (e) => {
    if (e.target.closest('#retry-compare')) loadCompare(c.users);
  });
  document.getElementById('compare-stats').addEventListener('click', (e) => {
    const button = e.target.closest('[data-cmp-side]');
    if (!button || button.getAttribute('aria-pressed') === 'true' || !c.view?.directorResult) return;
    c.best[+button.dataset.cmpSide] = button.dataset.cmpBest === 'true';
    press(button);
    const result = c.view.directorResult();
    app.querySelector('.cmp-map-drawing').innerHTML = result.plot;
    app.querySelector('.cmp-directors').innerHTML = result.rows;
  });
  wireCompareTips(document.getElementById('compare-stats'), (d) => c.view?.directorTip?.(d) ?? '');
  wireAppearance();
  drawRoster(c);
}

// The live Game night party's page (public/party-view.js), with the parts it shares with Home and
// Compare. The entry draft survives Back within the party, but stays out of URLs and storage.
let partyDraft;
function openParty() {
  const run = ++runId;
  document.title = T.party.pageTitle;
  arrive(null);
  closeDetail();
  waiting = false;
  partyPage({ T, esc, film, half, tmdbImg, api, app, logoButton, themeButton, wireAppearance, redraw, copyBeside, openDetail, pushDetail, closeDetail,
    usernameOf, USERNAME, rememberCompareName, sharedMember, findFilms, resolveSharedTitles,
    zipCard, exportOf, shareExport, exportError,
    alive: () => run === runId, gamePage: GAME_PAGE.href,
    async keptExport(user) {
      try {
        const record = await (await openExports())?.get(user);
        return record?.v === HISTORY_VERSION ? record : null;
      } catch (e) { console.error(e); return null; }
    },
    credit: `<p class="credit"><a href="https://www.themoviedb.org/" target="_blank" rel="noopener"><img src="vendor/tmdb-logo.svg" alt="TMDB" width="110" height="14"></a><span>${esc(T.tmdbCredit)}</span></p>`,
  }, partyDraft ??= {});
}

function renderAddress() {
  const opened = history.state?.fromDoor;
  activeDoor = opened?.session === doorSession ? opened : null;
  if (partyAddress()) return openParty();
  document.title = T.title;
  partyDraft = null;
  const q = new URLSearchParams(location.search);
  const requested = q.get('u');
  // Shared .zip pages are gone: an old link opens its member's ?u=.
  const oldShare = q.get('z') && parseShareId(q.get('z'));
  if (requested?.includes(',')) {
    const users = requested.split(',').map((u) => u.trim().toLowerCase());
    if (validCompare(users)) loadCompare(users);
    else home(T.compare.badGroup);
  } else if (requested) loadUser(requested);
  else if (oldShare) loadUser(oldShare.user);
  else home();
}

try { localStorage.removeItem('statsboxd-shares'); } catch { /* nothing kept */ }
// A party's code sits after # in its invite link: another invite opened in the same tab changes only that.
window.addEventListener('hashchange', () => { if (partyAddress()) renderAddress(); });
window.addEventListener('popstate', () => {
  doorMotion.finish();
  const opened = atDoorDestination();
  closeDetail();
  document.querySelector('dialog.cmp-field[open]')?.close();
  if (opened?.home === location.href && !history.state?.homeStep) {
    moveDoor(opened.kind, renderAddress, true, opened.scroll);
  } else renderAddress();
});
renderAddress();
