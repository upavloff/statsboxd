import { memberName } from './compare-view.js';
import { partyDeck } from './game-night.js';
import { gameStage, roundTitle } from './game-night-view.js';
import { logoMark } from './logo.js';
import { confetti, countUp, fadeIn, markLoop, slideRows } from './party-motion.js';
import { ANSWERS, DEFAULT_ANSWERS, KINDS, MIX, MODES, PARTY, addPart, bestScores, evenMix, filmFinder, higherWins, initialMode, kindFits, mixWeight, modePoints, nameKind, readCode, roundAsked, roundMs, seatKind, shownChoices, showCode, standings } from './party-rules.js';
import { newKey } from './share.js';
import { reduceMotion } from './year-motion.js';

// The live Game night party's page (?party, with the party's code after # so it never reaches a
// server log): host a party or type a code, join with a username whose history the relay has
// published, wait in the lobby, then play the rounds the relay's room (worker/party.js) runs. The
// page holds no game rules of its own: it draws the room's snapshots and sends picks. `ctx` brings
// the page's shared parts from public/app.js.

// The seat this browser took in a party: its username and rejoin token, kept until the party ends.
// `asking` keeps instead the token a join sends before the room answers, so a join whose answer was
// lost asks again with it and gets the seat the room took for it.
const seatKey = (code, asking) => `statsboxd-party:${code}${asking ? ':asking' : ''}`;
function keptSeat(code, asking = false) {
  try {
    const seat = JSON.parse(localStorage.getItem(seatKey(code, asking)));
    return seat?.token && seat.user ? seat : null;
  } catch { return null; }
}
function keepSeat(code, seat, asking = false) {
  try { localStorage.setItem(seatKey(code, asking), JSON.stringify(seat)); } catch { /* this tab still plays; a reload asks again */ }
}
function dropSeat(code, asking = false) {
  try { localStorage.removeItem(seatKey(code, asking)); } catch { /* nothing kept */ }
}

// The films, and directors, each group of players was asked in this browser's parties (roundAsked), oldest first and
// at most ASKED_MOST, so the next deck this browser makes for the same group, whoever hosted before,
// asks about other films first (public/game-night.js gameDeck). A group is its usernames in any order.
const ASKED_MOST = 300;
const askedStore = (users) => `statsboxd-party-asked:${users.slice().sort().join(',')}`;
function askedFilms(users) {
  try {
    const list = JSON.parse(localStorage.getItem(askedStore(users)));
    return Array.isArray(list) ? list.filter((key) => typeof key === 'string') : [];
  } catch { return []; }
}
function rememberAsked(users, key) {
  const list = askedFilms(users).filter((other) => other !== key);
  list.push(key);
  try { localStorage.setItem(askedStore(users), JSON.stringify(list.slice(-ASKED_MOST))); } catch { /* the next deck may ask it again */ }
}

const CHEVRON = '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12.5 4 6.5 10l6 6"/></svg>';
const SLIDERS = '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2" fill="var(--sf2)"/><circle cx="15" cy="17" r="2" fill="var(--sf2)"/></svg>';
const INFO = '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="10" cy="10" r="7.5"/><path d="M10 9.5v4m0-7h.01"/></svg>';
const CLOCK = '<svg class="pt-clock-icon" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.25"/><path d="M8 4.5V8l2.4 1.4"/></svg>';
const FLAME = '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8.2 1.1c.1 3.2-3.1 4.3-2.8 7.3C4.5 8 4 7.3 4 6.5 2.5 7.7 2 9.2 2 10.4a6 6 0 0 0 12 0C14 6.5 10.6 4.1 8.2 1.1Zm.2 12.7c-1.6 0-2.5-.9-2.5-2.1 0-1.1.8-1.9 1.6-2.7.2.7.7 1.1 1 1.4.4-.7.4-1.2.4-1.8 1.1.9 1.8 2 1.8 3.1 0 1.2-.9 2.1-2.3 2.1Z"/></svg>';
const BOLT = '<svg class="pt-bolt" viewBox="0 0 16 20" aria-hidden="true"><path fill="currentColor" d="M9.6 0 .4 11h6L5 20l10.6-12H9.4L11 0Z"/></svg>';
const CHECK = '<svg class="pt-verdict" viewBox="0 0 16 16" aria-hidden="true"><path d="m3 8.5 3.2 3.2L13 4.6"/></svg>';
const CROSS = '<svg class="pt-verdict" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg>';
const TICK = '<svg class="pt-tick" viewBox="0 0 16 16" aria-hidden="true"><path d="m3 8.5 3.2 3.2L13 4.6"/></svg>';
const CHECKMARK = '<svg class="pt-checkmark" viewBox="0 0 16 16" aria-hidden="true"><path d="m3 8.5 3.2 3.2L13 4.6"/></svg>';
// The Answers preview's round: fixed, well-known films, not drawn from anyone's history. Duo offers
// two of Square's four; Cash shows a title being typed and its suggestion.
const PREVIEW = {
  films: [['Alien', 1979], ['Heat', 1995], ['Fargo', 1996], ['Se7en', 1995]].map(([name, year]) => ({ name, year })),
  duo: [1, 2], typed: 'Far', found: 2,
};
// The streak a player's flame starts at: two right answers in a row.
const HOT = 2;
// A reveal's beats, in milliseconds from the moment the room closed the round: the answer, then the
// standings in their previous order, the points counting into the totals, and the rows moving to
// their new places, all inside the room's PARTY.revealMs before the next round. The last round's
// answer goes straight to the build-up to the winner, with no standings between them. COUNT_MS and
// SLIDE_MS are how long the count and the move take.
const finaleAt = PARTY.answerRevealMs;
const BEAT = {
  standings: PARTY.answerRevealMs,
  gains: PARTY.answerRevealMs + 400,
  move: PARTY.answerRevealMs + 1000,
  finale: finaleAt,
  winner: finaleAt + 1200,
  rest: finaleAt + 1900,
};
const COUNT_MS = 450, SLIDE_MS = 740;
const DEAD_MS = 5000;
// The page drawn last: an answer for an earlier one (a form left for another) changes nothing.
let pages = 0;
// The most suggestions a name round shows (filmFinder).
const SUGGESTIONS = 6;

// A fixed selection of film posters for the entry and the home page's Game night door, not drawn
// from anyone's watch history.
const POSTER_ROWS = [
  ['gEU2QniE6E77NI6lCU6MxlNBvIx', '39wmItIWsg5sZMyRUHLkWBcuVCM', '7IiTTgloJzvGI1TAYymCfbfl3vT', 'fNOH9f1aA7XRTzl1sAOx9iF553Q',
    '3bhkrj58Vtu7enYsRolD1fZdja1', '6oom5QYQ2yQTMJIbnvbkBL9cHo6', 'oYuLEt3zVCKq57qu2F8dT7NIa6f', 'd5iIlFn5s0ImszYzBPb8JPIfbXD'],
  ['7fn624j5lj3xTme2SgiLCeuedmO', 'uxzzxijgPIY7slzFvMotPv8wjKA', 'qJ2tW6WMUDux911r6m7haRef0WH', '9cqNxx0GxF0bflZmeSMuL5tnGzr',
    'eWdyYQreja6JGCzqHWXpWHDrrPo', 'nSxDa3M9aMvGVLoItzWTepQ5h5d', 'uDO8zWDhfWwoFdKS4fzkUJt0Rf0', 'gajva2L0rPYkEWjzgFlBXCAVBE5'],
];
export function posterWall({ esc, tmdbImg }) {
  const row = (paths) => {
    const posters = paths.map((path) => `<img src="${esc(tmdbImg(`/${path}.jpg`))}" alt="" decoding="async" draggable="false">`).join('');
    // Two identical sets let the track wrap after exactly one set, without a gap or a jump.
    return `<div class="pt-poster-track"><div class="pt-poster-set">${posters}</div><div class="pt-poster-set">${posters}</div></div>`;
  };
  return `<div class="pt-poster-wall" aria-hidden="true">${POSTER_ROWS.map(row).join('')}</div>`;
}

// A count's number (data-count) becomes a field the host types into. Enter or leaving the field sets
// the count, clamped to the row's range (a value outside it is taken as the nearest end, an empty one
// as the count it had); Escape keeps it. The button then announces a `pt-count` event (detail: kind,
// n) that the page's count listeners send as a + or − press would. Enter is kept from submitting the
// host form.
function editCount(button) {
  const { count: kind } = button.dataset, row = button.closest('.pt-stepper');
  const min = +row.dataset.min, max = +row.dataset.max, value = +button.textContent;
  const field = Object.assign(document.createElement('input'), {
    type: 'number', inputMode: 'numeric', min, max, step: 1, value: String(value), className: 'pt-count-field',
  });
  field.setAttribute('aria-labelledby', `pt-${kind}`);
  let done = false;
  const finish = (n, refocus) => {
    if (done) return;
    done = true;
    // The button returns first, so a redraw that follows keeps the focus on it.
    if (field.isConnected) field.replaceWith(button);
    if (refocus) button.focus({ preventScroll: true });
    if (n !== value) button.dispatchEvent(new CustomEvent('pt-count', { bubbles: true, detail: { kind, n } }));
  };
  const typed = () => {
    const n = field.valueAsNumber;
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : value;
  };
  field.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(typed(), true); }
    else if (e.key === 'Escape') { e.preventDefault(); finish(value, true); }
  });
  field.addEventListener('blur', () => finish(typed(), false));
  button.replaceWith(field);
  field.focus();
  field.select();
}

export function partyPage(ctx, draft) {
  const { T, esc, api } = ctx;
  const page = ++pages, alive = () => ctx.alive() && page === pages;
  // Invite links go straight to the join form or the seat already kept for that code. A malformed
  // hash is not an invite, and reloading a step without its in-memory username starts at the entry.
  let code = null;
  try { code = readCode(decodeURIComponent(location.hash.slice(1))); } catch { /* URIError: not an invite */ }
  let screen = code ? null : history.state?.partyScreen;
  if ((screen === 'host' || screen === 'join') && !ctx.USERNAME.test(ctx.usernameOf(draft.user))) {
    history.replaceState(null, '');
    screen = null;
  }
  if (!code && screen !== 'host' && screen !== 'join') screen = 'choose';
  const t = T.party, g = T.compare.gameNight;
  const given = (value) => value == null ? '–' : esc(ctx.half(value) + T.star);
  ctx.app.innerHTML = `<main class="wrap party"${screen ? ` data-screen="${screen}"` : ''}>
    <header class="top">${screen === 'choose' ? `<div class="who"><b>${ctx.logoButton()}</b></div>` :
      `<h1 class="who"><b>${ctx.logoButton()}</b><span class="cmp-title muted">· ${esc(t.title)}</span></h1>`}
      <div class="acts">${ctx.themeButton()}</div></header>
    <div class="pt-body" id="pt-body"></div>
    <footer class="legal" id="pt-credit"${screen === 'choose' ? '' : ' hidden'}>${ctx.credit}</footer>
  </main>`;
  ctx.wireAppearance();
  const body = document.getElementById('pt-body');
  const main = body.closest('main');
  const credit = document.getElementById('pt-credit');
  const userField = (typed = '') => `<label class="pt-field"><span>${esc(T.userLabel)}</span>
    <input name="user" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" required value="${esc(typed)}"></label>`;
  // The host's game options, one stepper row per count and one tick per kind of question: on the
  // host form before the party opens, and in the lobby until the questions are being prepared. A
  // button names the value it sets (data-set, data-n); the form keeps it until the party opens, the
  // lobby sends it to the room. The number is a button too (data-count): typing a value sends it as
  // the same count a + or − press would, the row's range (`min` to `max`) keeping it in bounds.
  // `players` goes no lower than `floor`, the seats already taken. Every kind is ticked to start
  // with, and the last one ticked cannot be unticked (data-kind; kindsIn reads them). A kind that
  // needs more players than expected (kindFits) keeps its tick but hides its row, so it counts for
  // neither, and shows again once the host expects enough players.
  const optionRow = (kind, label, value, min, max, fewer, more) => `<div class="pt-option"><span id="pt-${kind}">${esc(label)}</span>
      <div class="pt-stepper" role="group" aria-labelledby="pt-${kind}" data-min="${min}" data-max="${max}">
        <button type="button" class="btn2" data-set="${kind}" data-n="${value - 1}" aria-label="${esc(fewer)}"${value - 1 < min ? ' disabled' : ''}>−</button>
        <button type="button" class="pt-count" data-count="${kind}"><output class="num" aria-live="polite">${value}</output></button>
        <button type="button" class="btn2" data-set="${kind}" data-n="${value + 1}" aria-label="${esc(more)}"${value + 1 > max ? ' disabled' : ''}>+</button></div></div>`;
  const kindNames = { guess: g.guess, who: g.whoRated, fan: g.fan, odd: g.odd, unseen: g.unseen, ...t.names };
  const kindName = (kind, players) => kind === 'seen' ? t.seenAsk(players === 2) : kindNames[kind];
  const exampleButton = (kind, label) => `<button type="button" class="pt-info" data-pt-example="${kind}" aria-label="${esc(t.exampleOf(label))}">${INFO}</button>`;
  const playableKinds = (kinds, players) => KINDS.filter((kind) => kinds.includes(kind) && kindFits(kind, players));
  const mixRow = (kinds, mix) => `<fieldset class="pt-kinds"><legend>${esc(t.advanced)}</legend>
      <button type="button" class="pt-option pt-mix-open" data-pt-mix${kinds.length < 2 ? ' disabled' : ''}>
        <span>${esc(t.questionMix)}</span><span data-pt-mix-value>${esc(evenMix(mix, kinds) ? t.mixEven : t.mixCustom)}</span>${CHEVRON}</button></fieldset>`;
  const kindRow = (kind, kinds, players) => {
    const on = kinds.includes(kind), shown = kindFits(kind, players), last = playableKinds(kinds, players).length === 1;
    const label = kindName(kind, players);
    return `<div class="pt-option pt-kind"${shown ? '' : ' hidden'}><label for="pt-kind-${kind}"><span>${esc(label)}</span></label>
      ${exampleButton(kind, label)}
      <input id="pt-kind-${kind}" type="checkbox" data-kind="${kind}"${on ? ' checked' : ''}${on && shown && last ? ' disabled' : ''}></div>`;
  };
  const gameOptions = ({ players, rounds, kinds = KINDS, answers = null, mix, floor = PARTY.minPlayers }, end = '') => `<section class="pt-options" aria-labelledby="pt-options-h">
      <h2 class="pt-h" id="pt-options-h" tabindex="-1">${esc(t.options)}</h2>
      ${optionRow('players', t.players, players, Math.max(PARTY.minPlayers, floor), PARTY.maxPlayers, t.fewer, t.more)}
      ${optionRow('rounds', t.rounds, rounds, PARTY.minRounds, PARTY.maxRounds, t.fewerRounds, t.moreRounds)}
      ${answersGroup(answers)}
      <fieldset class="pt-kinds"><legend>${esc(t.kinds)}</legend>${KINDS.map((kind) => kindRow(kind, kinds, players)).join('')}</fieldset>${mixRow(playableKinds(kinds, players), mix)}${end}</section>`;
  const kindsIn = (root) => KINDS.filter((kind) => root.querySelector(`[data-kind="${kind}"]`)?.checked);
  const percent = new Intl.NumberFormat(T.locale, { style: 'percent', maximumFractionDigits: 0 });
  function openMix(button, { kinds = KINDS, players, rounds, mix, answers = DEFAULT_ANSWERS }, users, save) {
    const shown = playableKinds(kinds, players);
    if (shown.length < 2) return;
    let sheet, closeSample, draft = { ...mix };
    button.focus({ preventScroll: true });
    ctx.openDetail({ cls: 'pt-mix-detail', title: t.questionMix, kicker: t.mixSummary(rounds, shown.length),
      html: `<ul class="pt-mix-list">${shown.map((kind) => `<li>
        <label for="pt-weight-${kind}">${esc(kindName(kind, players))}</label>
        <div class="pt-mix-accessory"><span class="num" data-pt-share></span>${kind === 'seen' ? exampleButton(kind, kindName(kind, players)) : ''}</div>
        <input id="pt-weight-${kind}" data-pt-weight="${kind}" type="range" min="${MIX.min}" max="${MIX.max}" step="1" value="${mixWeight(draft, kind)}"></li>`).join('')}</ul>
        <button type="button" class="btn2 pt-mix-reset" data-pt-even>${esc(t.makeEven)}</button>`,
      returnFocus: () => body.querySelector('[data-pt-mix]:not(:disabled)') ?? body.querySelector('[data-pt-options="open"]'),
      mount(root) {
        sheet = root;
        const inputs = [...root.querySelectorAll('[data-pt-weight]')], shares = root.querySelectorAll('[data-pt-share]');
        const reset = root.querySelector('[data-pt-even]');
        const update = () => {
          const total = shown.reduce((sum, kind) => sum + mixWeight(draft, kind), 0);
          inputs.forEach((input, i) => {
            const value = percent.format(mixWeight(draft, shown[i]) / total);
            input.value = mixWeight(draft, shown[i]);
            shares[i].textContent = value;
            input.setAttribute('aria-valuetext', value);
          });
          const even = evenMix(draft, shown);
          if (even && document.activeElement === reset) inputs[0].focus({ preventScroll: true });
          reset.hidden = even;
        };
        root.addEventListener('input', ({ target }) => {
          if (!target.matches('[data-pt-weight]')) return;
          draft = { ...draft, [target.dataset.ptWeight]: Number(target.value) };
          update();
        });
        root.addEventListener('change', ({ target }) => { if (target.matches('[data-pt-weight]')) save(draft); });
        reset.addEventListener('click', () => {
          draft = {};
          update();
          save(draft);
        });
        root.querySelector('[data-pt-example="seen"]')?.addEventListener('click', ({ currentTarget }) => {
          closeSample = openExample(currentTarget, players, answers ?? DEFAULT_ANSWERS, users, true);
        });
        update();
      },
    });
    return () => { if (sheet?.closest('dialog[open]')) ctx.closeDetail(); else closeSample?.(); };
  }
  // How players answer: three rows with a checkmark on the chosen one, as a settings list does, and
  // under them a small round played in that setting (answersPreview). A party from before the setting
  // has none chosen until the host picks one.
  const answersRow = (value, answers) => `<label class="pt-option pt-answer-mode"><span>${esc(t.answersSet[value])}</span>
      <input type="radio" name="pt-answers" value="${value}" data-answers${value === answers ? ' checked' : ''}>${CHECKMARK}</label>`;
  const answersGroup = (answers) => `<fieldset class="pt-kinds pt-answers-set"><legend>${esc(t.answers)}</legend>
      ${ANSWERS.map((value) => answersRow(value, answers)).join('')}${answers ? answersPreview(answers) : ''}</fieldset>`;
  const answersIn = (root) => root.querySelector('[data-answers]:checked')?.value;
  // The preview: Guess the film, answered in each mode the setting plays, side by side, each with its
  // points for a right answer. Text only, nothing to press.
  function answersPreview(answers) {
    const film = ({ name, year }) => `<span class="pt-mini-b">${esc(name)} <small>${year}</small></span>`;
    const way = (mode) => {
      const shown = mode === 'cash'
        ? `<span class="pt-mini-field">${esc(PREVIEW.typed)}<span class="pt-mini-caret"></span></span>${film(PREVIEW.films[PREVIEW.found])}`
        : `<span class="pt-mini-grid${mode === 'duo' ? ' pt-mini-duo' : ''}">${(mode === 'duo' ? PREVIEW.duo.map((i) => PREVIEW.films[i]) : PREVIEW.films).map(film).join('')}</span>`;
      return `<div class="pt-mini-way"><p class="pt-mini-mode"><b>${esc(t.modes[mode])}</b> <span>${esc(t.points(modePoints(answers, mode)))}</span></p>${shown}</div>`;
    };
    const ways = answers === 'each' ? MODES : [answers];
    return `<figure class="pt-mode-preview" aria-label="${esc(t.previewLabel(t.answersSet[answers]))}" data-pt-preview="${answers}">
      <p class="pt-mini-q">${esc(g.guess)}</p><div class="pt-mini-ways" data-ways="${ways.length}">${ways.map(way).join('')}</div></figure>`;
  }

  const answeredLine = (m) => t.answered(m.seats.filter((s) => s.answered).length, m.seats.length);
  const ratingRows = (ratings, person) => ratings.map((value, i) => `<span>${person(i)} <b class="num">${given(value)}</b></span>`).join('');
  const subject = (r) => r.kind === 'guess' ? r.options[r.answer] : r.kind === 'fan' ? r.person : r.film;
  const filmClue = (r) => `<p class="gn-film">${ctx.film(r.film)}</p>`;
  const cluesOf = (r, person) => ({
    guess: () => ratingRows(r.ratings, person),
    who: () => `<p class="num gn-poster-rating">${given(r.value)}</p>${filmClue(r)}`,
    odd: () => filmClue(r),
    unseen: () => filmClue(r),
    fan: () => `<p class="gn-film">${esc(r.person.name)}</p>`,
  })[r.kind]();
  const moded = (r) => 'mode' in r;
  const offered = (r) => r.mode === 'duo' || r.mode === 'square';
  // Before choosing, the question and the three ways with their points; the room sends the choices
  // once it has the way, so the way cannot change after they show.
  const modeButtons = (m) => `<div class="pt-modes" role="group" aria-label="${esc(t.answerWith)}">${MODES.map((mode) =>
    `<button type="button" class="btn2" data-pt-mode="${mode}"><b>${esc(t.modes[mode])}</b><small>${esc(t.points(modePoints(m.answers, mode)))}</small></button>`).join('')}</div>`;
  const modeLine = (m) => m.answers === 'each' && m.round.mode
    ? `<p class="pt-mode-chosen"><span>${esc(t.modes[m.round.mode])}</span><span>${esc(t.points(modePoints(m.answers, m.round.mode)))}</span></p>` : '';
  // A name round's question, its rule and an answer's number, for a pair or a group, N★ written in.
  const pair = (m) => m.seats.length === 2;
  const nameArgs = (m) => [pair(m), m.round.kind === 'exact' ? ctx.half(m.round.value) + T.star : ''];
  const titleOf = (m) => m.round.kind === 'seen' ? t.seenAsk(pair(m)) : nameKind(m.round.kind) ? (offered(m.round) ? t.which : t.ask)[m.round.kind](...nameArgs(m)) : roundTitle(m.round, g);
  // A named film as players read it: its title and year, and its label when another film shares both
  // (its directors, a number after them, or a number alone; public/game-night.js partyFilms).
  const namedFilm = (film) => `${ctx.film(film)}${film.by ? ` <small>· ${esc(film.by)}</small>` : ''}`;
  const namedText = (film) => {
    const about = [film.year, film.by].filter(Boolean).join(', ');
    return about ? `${film.name} (${about})` : film.name;
  };
  // A typed answer: the field, the suggestions under it and Lock answer, then the round's rule.
  // Suggestions draw as the player types (suggest), from the room's titles or the party's players.
  function typedAsk(m, rule = '', stage = false) {
    return `<div class="pt-name"${stage ? ' data-pt-stage' : ''}>${modeLine(m)}<label class="pt-field"><span>${esc(seatKind(m.round.kind) ? t.playerField : t.filmField)}</span>
        <input type="text" data-pt-film autocomplete="off" autocapitalize="off" spellcheck="false"${rule ? ' aria-describedby="pt-rule"' : ''}></label>
      <div class="gn-titles pt-suggest" data-pt-suggest></div>
      <button type="button" class="btn pt-lock" data-pt-lock disabled>${esc(t.lock)}</button>
      ${rule ? `<p class="sub pt-rule" id="pt-rule">${esc(rule)}</p>` : ''}
      ${lockedLine}</div>`;
  }
  // A name round asks for a typed film, or with Duo or Square offers films, one of which is best.
  function nameAsk(m) {
    const r = m.round;
    if (moded(r) && !r.mode) return `<div class="pt-name" data-pt-stage>${modeButtons(m)}</div>`;
    if (!offered(r)) return typedAsk(m, t.rule[r.kind](...nameArgs(m)), true);
    return `<div class="pt-name" data-pt-stage>${modeLine(m)}<div class="gn-titles">${r.choices.map((film, i) => `<button type="button" class="btn2" data-gn-pick="${i}">${namedFilm(film)}</button>`).join('')}</div>
      <p class="sub pt-rule" id="pt-rule">${esc(t.choose[r.kind](...nameArgs(m)))}</p>
      ${lockedLine}</div>`;
  }
  const member = (user, avatar) => `<span class="pt-member">${avatar}<b>${esc(user)}</b></span>`;
  const lockedLine = '<p class="sub pt-locked" role="status" data-pt-link data-pt-locked></p>';
  function seenTile(m, film, revealed) {
    return `<span class="pt-seen-film"><img src="${esc(film.src ?? ctx.tmdbImg(film.poster, 'w185'))}" alt="" width="56" height="84">
      <span>${namedFilm(film)}</span>${revealed ? `<span class="pt-seen-note">${esc(film.missed === null ? t.seenBy(pair(m)) : t.missedBy(m.seats[film.missed].user))}</span>` : ''}</span>`;
  }
  const choiceList = ({ round: r, seats }) => moded(r) ? r.choices ?? [] : seatKind(r.kind) ? seats.map((_, i) => i) : r.options;
  const choiceLabels = (m, person, value = () => '–') => choiceList(m).map((c) => seatKind(m.round.kind)
    ? `${person(c)} <b class="num gn-given">${value(c)}</b>` : m.round.kind === 'seen' ? seenTile(m, c, false) : ctx.film(c));
  function stageMarkup(m, person, { revealed = false, choices = choiceLabels(m, person), after = '', posterSrc } = {}) {
    const r = m.round, seats = seatKind(r.kind), seen = r.kind === 'seen', shown = seats || revealed;
    return `<div class="gn-stage${seats ? ' gn-who' : ''}${revealed ? ' gn-revealed pt-revealed' : ''}" data-pt-stage>${gameStage({
      who: seats, posterSrc: shown ? posterSrc ?? (r.poster && ctx.tmdbImg(r.poster, 'w342')) : null,
      posterLabel: seen ? null : shown ? subject(r).name : g.mystery, clues: seen ? '' : cluesOf(r, person), choices, after, locked: seen && revealed,
      lead: revealed || r.mode === 'cash' ? '' : modeLine(m),
    }, ctx)}</div>`;
  }
  // A live question and an example use the same prompt, clues, clock and answer controls.
  function roundCard(m, person, seconds, { example = false, posterSrc } = {}) {
    const r = m.round;
    const after = moded(r) && !r.mode ? modeButtons(m) : r.mode === 'cash' ? typedAsk(m) : lockedLine;
    return `<section class="${example ? '' : 'card '}gn-round pt-round"><header class="gn-round-head"><h3 class="k">${esc(titleOf(m))}</h3>
      <p class="pt-clock num">${CLOCK}<span class="sr">${esc(example ? t.exampleDuration : t.timeLeft)}</span><span data-pt-clock>${esc(t.seconds(seconds))}</span><span aria-hidden="true">·</span><span data-pt-answered>${esc(answeredLine(m))}</span></p></header>
      ${nameKind(r.kind) ? nameAsk(m) : stageMarkup(m, person, { after, posterSrc })}</section>`;
  }
  const suggestionButtons = (found, chosen, label) => found.map(({ at, credit }) =>
    `<button type="button" class="btn2" data-pt-film-pick="${at}" aria-pressed="${at === chosen}">${label(at)}${credit ? ` <small class="pt-credit">${esc(t.credit[credit.role](credit.name))}</small>` : ''}</button>`).join('');

  // Only the sample round and its controls live in the sheet. It has no connection to the room's
  // clock, histories or pick handlers, even when opened from the lobby.
  function openExample(button, players, answers, users, fromMix = false) {
    const kind = button.dataset.ptExample;
    const seats = Array.from({ length: players }, (_, i) => ({ user: users[i] ?? t.examplePlayer(i + 1) }));
    const [alien, , fargo, se7en] = PREVIEW.films;
    const person = (i) => member(seats[i].user, `<span class="pt-avatar" aria-hidden="true">${esc(seats[i].user[0].toUpperCase())}</span>`);
    const seenFilms = [
      { ...alien, src: './party-examples/unseen.jpg' },
      { name: 'Interstellar', year: 2014, src: ctx.tmdbImg(`/${POSTER_ROWS[0][0]}.jpg`, 'w185') },
      { ...fargo, src: './party-examples/who.jpg' },
      { ...se7en, src: './party-examples/odd.jpg' },
    ];
    const player = seatKind(kind), indices = seats.map((_, i) => i);
    const round = { kind, ...{
      guess: { options: PREVIEW.films, duo: PREVIEW.duo, ratings: [4.5, 3.5, 4, 3, 5, 2.5].slice(0, players) },
      seen: { options: seenFilms, duo: PREVIEW.duo },
      who: { film: fargo, value: 3.5 }, fan: { person: { name: 'Francis Ford Coppola' } },
      odd: { film: se7en, side: 'loved' }, unseen: { film: alien }, exact: { value: 4 },
    }[kind] };
    if (player) Object.assign(round, { duo: indices.slice(0, 2), square: indices.slice(0, 4) });
    else if (nameKind(kind)) Object.assign(round, { duo: PREVIEW.duo.map((i) => PREVIEW.films[i]), square: PREVIEW.films });
    const m = { answers, seats, round };
    const posterSrc = player ? `./party-examples/${kind}.jpg` : undefined;
    const seconds = roundMs(kind, answers) / 1000;
    const setMode = (mode) => {
      const choices = shownChoices(round, mode, players);
      Object.assign(round, { mode, choices: kind === 'seen' && choices ? choices.map((film) => seenFilms.find(({ name }) => name === film.name)) : choices });
    };
    const html = () => roundCard(m, person, seconds, { example: true, posterSrc });
    setMode(initialMode(kind, players, answers));
    button.focus({ preventScroll: true });
    let sheet;
    const open = fromMix ? (detail) => ctx.pushDetail(detail, '[data-pt-example=seen]') : ctx.openDetail;
    open({ cls: 'pt-example', title: t.exampleRound, kicker: `${t.examplePlayers(players)} · ${t.answersSet[answers]}`,
      html: html(), returnFocus: () => body.querySelector(`[data-pt-example="${kind}"]:not([hidden] *)`) ?? body.querySelector('[data-pt-options="open"]'),
      mount(root) {
        sheet = root;
        const films = player ? seats.map(({ user }) => ({ name: user })) : kind === 'seen' ? seenFilms : PREVIEW.films;
        const find = filmFinder(films.map(({ name, year }) => [name, year]));
        const label = player ? person : (i) => namedFilm(films[i]);
        const field = () => root.querySelector('[data-pt-film]');
        const lock = () => root.querySelector('[data-pt-lock]');
        let chosen = null;
        function suggest() {
          const typed = field().value, found = find(typed, SUGGESTIONS, T.locale);
          root.querySelector('[data-pt-suggest]').innerHTML = typed.trim() && !found.length
            ? `<p class="sub">${esc(player ? t.exampleNoPlayer : t.exampleNoFilm)}</p>` : suggestionButtons(found, chosen, label);
          lock().disabled = chosen === null;
        }
        function seed() {
          if (!field()) return;
          field().value = player ? seats[0].user.slice(0, 3) : PREVIEW.typed;
          suggest();
        }
        root.addEventListener('click', (e) => {
          const b = e.target.closest('button:not(:disabled)');
          if (!b) return;
          if (b.matches('[data-pt-mode]')) {
            setMode(b.dataset.ptMode);
            root.innerHTML = html();
            seed();
            root.querySelector('[data-pt-film], [data-gn-pick]')?.focus();
          } else if (b.matches('[data-pt-film-pick]')) {
            chosen = +b.dataset.ptFilmPick;
            field().value = films[chosen].name;
            suggest();
            lock().focus();
          } else if (b.matches('[data-pt-lock]') && chosen !== null) {
            field().readOnly = true;
            root.querySelector('[data-pt-suggest]').replaceChildren();
            lock().disabled = true;
            const status = root.querySelector('[data-pt-locked]');
            status.textContent = t.lockedFilm(player ? films[chosen].name : namedText(films[chosen]));
            status.tabIndex = -1;
            status.focus();
          } else if (b.matches('[data-gn-pick]')) {
            for (const choice of root.querySelectorAll('[data-gn-pick]')) choice.setAttribute('aria-pressed', String(choice === b));
          }
        });
        root.addEventListener('input', (e) => {
          if (e.target === field()) { chosen = null; suggest(); }
        });
        root.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter' || e.target !== field() || e.target.readOnly) return;
          e.preventDefault();
          (chosen === null ? root.querySelector('[data-pt-film-pick]') : lock())?.click();
        });
        seed();
      },
    });
    return () => { if (sheet?.closest('dialog[open]')) ctx.closeDetail(); };
  }

  const refusal = (error, user) => ({
    no_room: t.noRoom, taken: t.taken(user), started: t.started, full: t.full, busy: t.busy,
    bad_username: T.errBadUser, no_parties: t.unavailable, origin: t.unavailable,
  }[error] || t.failed);
  async function post(path, payload) {
    let response;
    try {
      response = await fetch(api(path), { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload), signal: AbortSignal.timeout(15000) });
    } catch (e) { console.error(e); return { error: 'failed' }; }
    let out = {};
    try { out = await response.json(); } catch { /* not the relay's answer */ }
    if (response.ok && out.token) return out;
    // A relay from before parties answers its own not_found.
    if (response.status === 404 && (!out.error || out.error === 'not_found')) return { error: 'no_parties' };
    return { error: out.error || 'failed' };
  }

  const codeField = () => `<label class="pt-field"><span>${esc(t.code)}</span>
    <input name="code" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="11" placeholder="K7FM-T9QD" required></label>`;

  function entry() {
    if (screen === 'choose') {
      body.innerHTML = `${posterWall(ctx)}<div class="pt-hero"><h1 class="pt-hero-title">${esc(t.title)}</h1>
        <form class="pt-form pt-start" id="pt-start" novalidate>${userField(draft.user)}
          <div class="pt-ways"><button type="submit" class="btn" data-pt-go="host">${esc(t.host)}</button>
          <button type="submit" class="btn2" data-pt-go="join">${esc(t.join)}</button></div></form></div>`;
      const form = body.querySelector('form'), field = form.elements.user;
      const buttons = form.querySelectorAll('[data-pt-go]');
      const check = () => {
        draft.user = field.value;
        const valid = ctx.USERNAME.test(ctx.usernameOf(draft.user));
        for (const button of buttons) button.disabled = !valid;
        return valid;
      };
      field.addEventListener('input', check);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!check()) return;
        const next = e.submitter?.dataset.ptGo;
        if (!next) return;
        history.pushState({ partyScreen: next }, '');
        partyPage(ctx, draft);
      });
      check();
      if (draft.returnTo) form.querySelector(`[data-pt-go="${draft.returnTo}"]`)?.focus();
      draft.returnTo = null;
      return;
    }

    const host = screen === 'host', setup = { players: 3, rounds: PARTY.defaultRounds, kinds: KINDS, answers: DEFAULT_ANSWERS };
    const title = host ? t.host : t.join;
    body.innerHTML = `<div class="pt-step"><div class="pt-nav"><button type="button" class="btn2 pt-back" data-pt-back aria-label="${esc(t.back)}" title="${esc(t.back)}">${CHEVRON}</button>
        <h2 class="pt-title" tabindex="-1">${esc(title)}</h2></div>
      ${host ? `<form class="pt-host" id="pt-host" novalidate><div data-pt-setup>${gameOptions(setup)}</div>
        <div data-pt-said></div><button type="submit" class="btn">${esc(t.hostGo)}</button></form>` :
      `<form class="card pt-form" id="pt-code" novalidate>${codeField()}
        <div data-pt-said></div><button type="submit" class="btn">${esc(t.joinGo)}</button></form>`}</div>`;
    draft.returnTo = screen;
    body.querySelector('[data-pt-back]').addEventListener('click', () => history.back());
    body.querySelector('.pt-title').focus();
    const form = body.querySelector('form');
    if (host) {
      const options = form.querySelector('[data-pt-setup]');
      const setOption = (kind, n) => {
        setup[kind] = n;
        ctx.redraw(options, gameOptions(setup));
      };
      form.addEventListener('click', (e) => {
        const mix = e.target.closest('[data-pt-mix]:not(:disabled)');
        if (mix) return openMix(mix, setup, [ctx.usernameOf(draft.user)], (draft) => {
          setup.mix = draft;
          mix.querySelector('[data-pt-mix-value]').textContent = evenMix(draft, playableKinds(setup.kinds, setup.players)) ? t.mixEven : t.mixCustom;
        });
        const example = e.target.closest('[data-pt-example]');
        if (example) return openExample(example, setup.players, setup.answers, [ctx.usernameOf(draft.user)]);
        const count = e.target.closest('[data-count]');
        if (count) return editCount(count);
        const b = e.target.closest('[data-set]:not(:disabled)');
        if (b) setOption(b.dataset.set, +b.dataset.n);
      });
      form.addEventListener('pt-count', (e) => setOption(e.detail.kind, e.detail.n));
      form.addEventListener('change', (e) => {
        if (e.target.matches('[data-kind]')) setOption('kinds', kindsIn(options));
        // The list keeps its own checked row and focus; only the preview under it changes.
        else if (e.target.matches('[data-answers]')) {
          setup.answers = answersIn(options);
          options.querySelector('.pt-mode-preview')?.replaceWith(Object.assign(document.createElement('template'), { innerHTML: answersPreview(setup.answers) }).content);
        }
      });
    }
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (host) return enter(form, (user) => post('api/party', { user, expected: setup.players, rounds: setup.rounds, kinds: setup.kinds, answers: setup.answers, mix: setup.mix }), draft.user);
      const field = form.elements.code, typed = readCode(field.value);
      if (!typed) return say(form, t.badCode, field);
      field.value = showCode(typed);
      enter(form, (user) => joinParty(typed, user), draft.user);
    });
  }

  function joinParty(code, user) {
    const asked = [keptSeat(code), keptSeat(code, true)].find((seat) => seat?.user === user);
    const token = asked?.token || newKey();
    keepSeat(code, { user, token }, true);
    return post('api/party/join', { code, user, token }).then((out) => out.error ? out : { ...out, code });
  }

  function joinForm() {
    body.innerHTML = `<form class="card pt-form pt-join" id="pt-join" novalidate><h2 class="pt-h">${esc(t.joinTitle(showCode(code)))}</h2>
      ${userField()}<div data-pt-said></div><button type="submit" class="btn">${esc(t.joinGo)}</button></form>`;
    const form = body.querySelector('form');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      enter(form, (user) => joinParty(code, user));
    });
  }

  // A form's message, under its fields; `field` is marked as the one it is about.
  function say(form, html, field, raw = false) {
    const box = form.querySelector('[data-pt-said]');
    for (const input of form.querySelectorAll('[aria-invalid]')) input.removeAttribute('aria-invalid');
    box.innerHTML = html ? (raw ? html : `<p class="err" id="${form.id}-said" role="alert">${esc(html)}</p>`) : '';
    if (field) { field.setAttribute('aria-invalid', 'true'); field.setAttribute('aria-describedby', `${form.id}-said`); field.focus(); }
  }

  // A username joins once the relay has its published history (the only history the party plays
  // from). The relay answers whether the party would take it before it says the history is missing,
  // so a .zip is asked for only to join a party that can be joined. The .zip is shared as Compare
  // shares one (ctx.shareExport), after the same words on what becomes public; a .zip this browser
  // keeps but never shared is offered first. `take` hosts or joins and answers the seat or its
  // refusal. Only the form's latest attempt goes on: a resubmitted form or another page drops an
  // earlier one, whose answer then takes no seat.
  let entries = 0;
  async function enter(form, take, typed = form.elements.user.value) {
    const field = form.elements.user, submit = form.querySelector('[type=submit]');
    const user = ctx.usernameOf(typed);
    if (!ctx.USERNAME.test(user)) return say(form, T.errBadUser, field);
    const mine = ++entries, current = () => alive() && mine === entries;
    submit.disabled = true;
    say(form, '');
    const done = (error, raw) => { submit.disabled = false; if (error) say(form, error, raw ? null : field, raw); };
    const seat = async () => {
      const out = await take(user);
      if (!current()) return;
      if (out.error === 'no_history') return needsZip();
      if (out.error) return done(refusal(out.error, user));
      ctx.rememberCompareName(user);
      keepSeat(out.code, { user, token: out.token });
      dropSeat(out.code, true);
      if (location.hash.slice(1) !== out.code) history.pushState(null, '', `?party#${out.code}`);
      delete main.dataset.screen;
      join(out.code, { user, token: out.token });
    };
    const shared = async (record, show) => {
      try { return await ctx.shareExport(user, record, show, current); } catch (e) { console.error(e); return { error: ctx.exportError(e) }; }
    };
    const needsZip = async () => {
      const kept = await ctx.keptExport(user);
      if (!current()) return;
      done(`<div class="note pt-zip"><p>${esc(kept ? t.keptZip(user) : t.needsZip(user))}</p>${kept ? `<p class="sub zip-public">${esc(T.zipPublic)}</p>` : ''}<p class="sub" role="status" data-pt-zip-status></p>
        <div class="pt-actions">${kept ? `<button type="button" class="btn" data-pt-kept>${esc(t.useKept)}</button>` : ''}<button type="button" class="${kept ? 'btn2' : 'btn'}" data-pt-zip aria-haspopup="dialog">${esc(t.addZip)}</button></div></div>`, true);
      const box = form.querySelector('.pt-zip'), status = box.querySelector('[data-pt-zip-status]');
      // One .zip at a time: while one is shared, neither action nor the form can start another.
      const busy = (on) => { for (const b of [submit, ...box.querySelectorAll('button')]) b.disabled = on; };
      box.querySelector('[data-pt-kept]')?.addEventListener('click', async () => {
        if (!current()) return;
        busy(true);
        const out = await shared(kept, (state) => { if (state.status) status.textContent = state.status; });
        if (!out || !current()) return;
        if (out.error) return done(`${t.notShared(user)} ${out.error}`);
        seat();
      });
      box.querySelector('[data-pt-zip]').addEventListener('click', () => {
        if (!current()) return;
        const card = ctx.zipCard(user, async (file) => {
          if (!current()) return card.done();
          busy(true);
          const fail = (error) => { busy(false); card.say({ busy: false, status: '', error }); };
          card.say({ busy: true, status: T.reading, error: '' });
          const { record, error } = await ctx.exportOf(file, user);
          if (error) return fail(error);
          const out = await shared(record, card.say);
          if (!out || !current()) return card.done();
          if (out.error) return fail(out.error);
          card.done();
          status.textContent = T.readingFeed(user);
          seat();
        });
      });
    };
    seat();
  }

  // The room: one WebSocket, opened again after a drop with the kept token, which gives back the
  // same seat, its pick and its score.
  function join(partyCode, seat) {
    let socket = null, last = null, shown = '', offset = 0, tries = 0, retry = 0, ended = false, picked = null, moding = null;
    // When this connection last sent "ping" and last heard anything: a ping unanswered for DEAD_MS
    // means a connection that still reads as open but no longer reaches the room, as a phone's does
    // after sleep or a network change.
    let pinged = 0, heard = 0;
    const photos = {};
    // The deck made for a roster revision, the revision being made, and one the host could not make.
    let deck = null, making = 0, failed = 0;
    // The films a name round accepts, by name, year and, for films sharing both, the label telling them
    // apart (the room's 'films' message, with search credits but never a rating), and the one this player chose from the
    // suggestions, by its place among them, until they lock it. The titles come in parts, in order
    // (worker/party.js sendTitles), and are read once the last one is in `coming`. A new connection
    // or a catalog's first part forgets the titles before: until all of the room's current ones are
    // in, nothing is suggested or locked, so no place in an older catalog can be named. The choice
    // waits in `waiting` meanwhile and stays only where the titles then name the same film at its place.
    let titles = [], find = filmFinder([]), chosen = null, coming = [], credits = [], people = [], waiting = null;
    const sameFilm = (a, b) => !!a && !!b && a.name === b.name && a.year === b.year && a.by === b.by;
    const readTitles = (films, filmCredits, names) => {
      const film = chosen === null ? null : titles[chosen] ?? waiting;
      titles = films.map(([name, year, by]) => ({ name, year, by }));
      find = filmFinder(films, filmCredits, names);
      waiting = titles.length ? null : film;
      if (titles.length && !sameFilm(titles[chosen], film)) chosen = null;
      // A player back on a round they locked gets the titles after the round, and then its film's name.
      if (last?.phase === 'round' && typedRound(last.round) && !seatKind(last.round.kind)) { suggest(); lockChoices(); }
    };
    const url = new URL(api('api/party/ws'), location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const now = () => Date.now() + offset;
    // A connection plays once the room has seated it: its first snapshot answers the hello.
    let seated = null;
    const playing = () => seated === socket && socket.readyState === 1;
    const send = (message) => {
      if (!playing()) return false;
      socket.send(JSON.stringify(message));
      return true;
    };
    // The relay answers "ping" itself without waking the room, which keeps idle connections open.
    const timer = setInterval(() => (alive() ? tick() : stop()), 250);
    const ping = () => { socket.send('ping'); pinged = Date.now(); };
    // A phone back from sleep or a network back online tries at once instead of waiting, and checks
    // a connection that still reads as open.
    const again = () => {
      if (ended || !alive() || document.hidden) return;
      if (socket?.readyState === 3) { clearTimeout(retry); tries = 0; open(); } else if (socket?.readyState === 1) ping();
    };
    // While the connection is down the choices take no pick and the page says it is reconnecting.
    let closeMix;
    const dismissMix = () => { closeMix?.(); closeMix = null; };
    const lost = () => {
      dismissMix();
      if (last?.phase === 'round') lockChoices();
      const status = body.querySelector('[data-pt-link]');
      if (status) status.textContent = t.reconnecting;
    };
    document.addEventListener('visibilitychange', again);
    window.addEventListener('online', again);
    const stop = () => {
      dismissMix();
      ended = true;
      cancelBeats();
      clearInterval(timer);
      clearTimeout(retry);
      document.removeEventListener('visibilitychange', again);
      window.removeEventListener('online', again);
      try { socket?.close(1000); } catch { /* closed */ }
    };
    const leave = (message) => {
      stop();
      dropSeat(partyCode);
      credit.hidden = true;
      body.innerHTML = `<section class="card pt-form"><p>${esc(message)}</p><a class="btn2" href="?party">${esc(t.host)}</a></section>`;
    };
    function open() {
      if (ended || !alive()) return stop();
      credits = [];
      people = [];
      readTitles(coming = []);
      const ws = socket = new WebSocket(url, ['statsboxd-party', partyCode]);
      pinged = heard = Date.now();
      ws.addEventListener('open', () => ws.send(JSON.stringify({ t: 'hello', token: seat.token })));
      ws.addEventListener('message', (e) => {
        if (!alive()) return stop();
        if (ws !== socket) return;
        heard = Date.now();
        let m;
        try { m = JSON.parse(e.data); } catch { return; }
        if (m.t === 'state') {
          tries = 0;
          offset = m.now - Date.now();
          last = m;
          seated = ws;
          if (m.prepare) wantDeck(m.prepare);
          draw();
        } else if (m.t === 'photos') {
          Object.assign(photos, m.photos);
          if (last) refreshFaces();
        } else if (m.t === 'films' && Array.isArray(m.films)) {
          const next = addPart(coming, m);
          if (next === coming) return;
          if (m.from === 0) { credits = []; people = []; }
          people.push(...(m.people ?? []));
          if (m.credits) m.credits.forEach((credit, i) => { credits[m.from + i] = credit; });
          coming = next;
          if (coming.length === m.total) readTitles(coming, credits, people);
          else if (m.from === 0) readTitles([]);
        } else if (m.t === 'error' && m.error === 'token') {
          stop();
          dropSeat(partyCode);
          joinForm(t.taken(seat.user), seat.user);
        } else if (m.t === 'error' && m.error === 'no_room') leave(t.gone);
        else if (m.t === 'error' && m.error === 'deck') {
          // A deck refused because a player dropped while it was on its way (the room has stopped
          // asking) goes again when the room asks for the same roster; one refused while still asked
          // for leaves Try again.
          if (deck?.rev === m.rev) deck.socket = null;
          if (last?.prepare?.rev === m.rev) {
            fail(m.rev);
            deck = null;
            draw();
          }
        }
      });
      // 4404: the party is gone, and its seat with it. 4401: this token has no seat. Any other close,
      // a full room (4429) included, keeps the seat and tries again.
      ws.addEventListener('close', (e) => {
        if (ended || !alive()) return stop();
        if (ws !== socket) return;
        if (e.code === 4404) return leave(t.gone);
        if (e.code === 4401) return;
        lost();
        retry = setTimeout(open, Math.min(1000 * 2 ** tries++, 10000));
      });
    }

    // The host's browser makes the deck for the room's roster revision, once, while the room asks
    // for it: every member's published history, TMDB for its films, then Game night's own deck
    // (public/game-night.js) in seat order. A history it cannot read, or a deck the room refuses,
    // leaves the host a Try again in the lobby, and the room tells the guests the host may try again;
    // a deck with no round tells the room so.
    // The page tells the room only its own change, failed or trying again (`told`). On a new socket
    // whose room disagrees it tells it once more, as the message may have been lost with the old
    // one; on the same socket it never answers the room back, since another tab of the same seat may
    // have told otherwise, and two tabs answering each other would flip the room's word for ever.
    let told = null;
    const tell = (rev, stuck) => {
      told = { rev, stuck, socket: null };
      if (send({ t: 'stuck', rev, stuck })) told.socket = socket;
    };
    const fail = (rev) => { failed = rev; tell(rev, true); };
    function wantDeck({ rev, users, rounds: most, kinds = KINDS, answers = null, mix }) {
      if (told?.rev === rev && told.socket !== socket && !!last.stuck !== told.stuck) tell(rev, told.stuck);
      if (failed === rev) return;
      if (deck?.rev === rev) {
        // The films go first, in parts (party-rules.js filmParts), and the deck names how many there are.
        const sent = () => deck.parts.every(({ bytes, ...part }) => send({ t: 'films', rev, ...part }))
          && send({ t: 'deck', rev, rounds: deck.rounds, ...(deck.parts.length && { films: deck.parts.reduce((sum, part) => sum + part.films.length, 0) }) });
        if (deck.socket !== socket && sent()) deck.socket = socket;
        return;
      }
      if (making === rev) return;
      making = rev;
      // Trying again replaces this page's failure notice, whether or not the room has confirmed it yet.
      if (last.stuck || (told?.rev === rev && told.stuck)) tell(rev, false);
      const still = () => alive() && !ended && making === rev && last?.prepare?.rev === rev;
      const drop = () => { if (making === rev) making = 0; };
      (async () => {
        const members = await Promise.all(users.map((user) => ctx.sharedMember(user)));
        if (!still()) return drop();
        if (!members.every(Boolean)) {
          making = 0;
          fail(rev);
          return draw();
        }
        const stats = members.map((member) => member.stats);
        const films = stats.flatMap((s) => s.films);
        try { await ctx.findFilms(films.filter((f) => f.tmdb === undefined), still); } catch (e) { console.error(e); }
        if (!still()) return drop();
        stats.forEach(ctx.resolveSharedTitles);
        // Guess the film leaves out a film still without its title (public/game-night.js guessDeck),
        // so a film TMDB did not answer for can only add questions: a deck with rounds plays, and an
        // empty one is Try again rather than a deck that may wrongly have none.
        // The films this group was asked before come last (rememberAsked), so the same players get new questions.
        const asked = new Map(askedFilms(users).map((key, i) => [key, i]));
        const { rounds, parts } = partyDeck(stats.map((s) => s.films), { kinds, answers, most, asked, mix });
        if (!rounds.length && films.some((f) => f.tmdb === undefined)) {
          making = 0;
          fail(rev);
          return draw();
        }
        deck = { rev, rounds, parts, socket: null };
        making = 0;
        wantDeck(last.prepare);
      })();
    }

    // A player's round portrait: their Letterboxd picture, or their initial when there is none. The
    // same circle stands beside their name everywhere; data-pt-face lets a picture that arrives later
    // fill every circle in place, without drawing the screen again.
    const faceInside = (at) => {
      const jpeg = photos[at], user = last.seats[at].user;
      return jpeg ? `<img src="data:image/jpeg;base64,${esc(jpeg)}" alt="" width="40" height="40" data-pt-seat="${at}">` : esc(user[0].toUpperCase());
    };
    // `named` gives the circle its player's name where no name stands beside it.
    const avatar = (at, named) => `<span class="pt-avatar" data-pt-face="${at}" ${named ? `role="img" aria-label="${esc(last.seats[at].user)}"` : 'aria-hidden="true"'}>${faceInside(at)}</span>`;
    const refreshFaces = () => {
      for (const face of body.querySelectorAll('[data-pt-face]')) {
        const inside = faceInside(+face.dataset.ptFace);
        if (face.innerHTML !== inside) face.innerHTML = inside;
      }
    };
    // A photo this browser cannot draw gives way to the initial, here and on every later screen.
    body.addEventListener('error', (e) => {
      const img = e.target.closest?.('img[data-pt-seat]');
      if (!img || !last) return;
      delete photos[img.dataset.ptSeat];
      img.replaceWith(last.seats[img.dataset.ptSeat].user[0].toUpperCase());
    }, true);
    const secondsTo = (at) => Math.max(0, Math.ceil((at - now()) / 1000));
    const person = (at) => member(last.seats[at].user, avatar(at));
    const list = new Intl.ListFormat(T.locale, { type: 'conjunction' });
    // The portraits of `seats`, tightly piled: a group named by `label` (who picked a choice, or who
    // picked nothing), each face named by its player, since a pile can hide most of a face.
    const stack = (seats, label = t.pickedBy) => seats.length ? `<span class="pt-stack" role="group" aria-label="${esc(label(list.format(seats.map((at) => last.seats[at].user))))}">${seats.map((at) => avatar(at, true)).join('')}</span>` : '';

    // Layout A, invite first: the private invite and its one action on top, the players under it with
    // a slim ready count, and the host's Game options outside the players' box, one tap away, until
    // the questions are being prepared. Each tile says whether its player is ready. What the game is
    // doing (preparing, starting, no question, Try again) shows in its own panel under the players'
    // box, with this player's Ready, or Not ready to take it back, until the game counts down, so the
    // box never moves; only while the questions are prepared does the panel hold the logo, whose
    // points move.
    let optionsOpen = false, closeExample;
    function lobby() {
      const m = last, host = m.you === 0, me = m.seats[m.you], ready = m.seats.filter((s) => s.online && s.ready !== false).length;
      const left = m.expected - m.seats.length;
      const stuck = host ? m.prepare && failed === m.prepare.rev : m.stuck;
      const loading = m.phase === 'lobby' && m.preparing && !stuck;
      const status = m.phase === 'countdown' ? t.startsIn(secondsTo(m.opens))
        : m.noRounds ? (m.kinds?.length < KINDS.length ? t.noRoundsKinds : t.noRounds) : stuck ? (host ? t.prepareFailed : t.hostRetry) : m.preparing ? t.preparing : '';
      const editable = host && m.phase === 'lobby' && (!m.preparing || stuck);
      if (!editable) optionsOpen = false;
      const tag = (s, i) => !s.online ? esc(t.awayTag) : `${i === 0 ? `${esc(t.hostTag)} · ` : ''}${s.ready === false ? esc(t.notReadyTag) : `<em class="pt-is-ready">${TICK}${esc(t.readyTag)}</em>`}`;
      const tiles = m.seats.map((s, i) => `<li${s.online ? '' : ' class="pt-away"'}>${avatar(i)}<b>${esc(s.user)}</b><span>${tag(s, i)}</span></li>`)
        .concat(Array.from({ length: Math.max(0, left) }, () => `<li class="pt-open"><span class="pt-avatar" aria-hidden="true">+</span><b>${esc(t.openSeat)}</b></li>`));
      const tool = !host ? '' : `<div class="pt-tool">${optionsOpen
        ? gameOptions({ players: m.expected, rounds: m.rounds, kinds: m.kinds, answers: m.answers ?? null, mix: m.mix, floor: m.seats.length }, `<button type="button" class="btn2 pt-done" data-pt-options="close">${esc(t.done)}</button>`)
        : `<button type="button" class="btn2 pt-options-open" data-pt-options="open"${editable ? '' : ' disabled'}>${SLIDERS}<span>${esc(t.options)}</span></button>`}</div>`;
      const state = m.phase === 'countdown' ? 'countdown' : loading ? 'preparing' : status ? 'said' : 'idle';
      return `<div class="pt-lobby${host ? ' pt-hosting' : ''}">
        <section class="pt-invite"><div><h2 class="pt-h">${esc(t.invite)}</h2><p class="pt-code num">${esc(showCode(partyCode))}</p></div>
          <button type="button" class="btn" data-pt-copy>${esc(t.copyInvite)}</button></section>${tool}
        <section class="card pt-roster"><div class="pt-roster-head"><h2 class="pt-h" tabindex="-1" data-pt-focus>${esc(t.playersHead)}</h2><strong class="num">${esc(t.readyCount(ready, m.expected))}</strong></div>
          <ul class="pt-tiles">${tiles.join('')}</ul></section>
        <section class="pt-prep" data-state="${state}">${loading ? logoMark('class="pt-mark" data-pt-mark') : ''}
          <p role="status" data-pt-link data-pt-status>${esc(status)}</p>${host && stuck ? `<button type="button" class="btn2" data-pt-retry>${esc(T.compare.retry)}</button>` : ''}
          ${m.phase === 'lobby' && typeof me?.ready === 'boolean' ? `<button type="button" class="${me.ready ? 'btn2' : 'btn'}" id="pt-ready" data-pt-ready="${me.ready ? 'off' : 'on'}">${esc(me.ready ? t.notReady : t.ready)}</button>` : ''}</section>
      </div>`;
    }
    const loader = markLoop(() => body.querySelector('[data-pt-mark]'), () => alive() && !ended && last?.phase === 'lobby' && last.preparing);
    // Opening the options moves the focus to them; closing them gives it back to Game options.
    function showOptions(open) {
      optionsOpen = open;
      draw();
      body.querySelector(open ? '#pt-options-h' : '[data-pt-options=open]')?.focus({ preventScroll: true });
    }
    body.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && optionsOpen && e.target.closest?.('.pt-options')) showOptions(false);
    });

    // Square only reveals on the choice grid. In the other settings it lists the submissions;
    // the shared-film question also keeps the poster grid to explain each option from the logs.
    const unseenValue = (r, i) => i === r.answer ? esc(t.neverLogged) : r.ratings[i] == null ? esc(t.seen) : given(r.ratings[i]);
    // A party with an answer setting (m.answers) keeps each player's way of answering the round
    // (`mode`): null until they choose it in Duo, Square or Cash on each answer, then the choices it
    // offers (`choices`: seats, or films by name), none in Cash, which takes a typed answer instead: a
    // film among the room's titles, or in a player round a player. Square only reveals on the stage,
    // as parties before the setting did; the other settings list each player's answer, way and points.
    const typedRound = (r) => r.mode === 'cash' || (!moded(r) && nameKind(r.kind));
    const listed = (m) => moded(m.round) && m.answers !== 'square';
    const sameName = (a, b) => !!a && !!b && a.name === b.name && a.year === b.year;
    // A revealed answer's way (in Duo, Square or Cash on each answer) and the points it earned.
    const gainTag = (m, at) => {
      const mode = m.answers === 'each' ? m.round.modes?.[at] : null;
      return `<span class="pt-label pt-gains">${mode ? `<span class="pt-used">${esc(t.modes[mode])}</span>` : ''}<b class="pt-gain num">${esc(t.gain(scoreOf(m).gains[at]))}</b></span>`;
    };
    const outcomeOf = (m) => {
      const r = m.round;
      return r.pick == null ? t.youLate : (r.said ? r.said[m.you]?.right : r.pick === r.answer) ? t.youRight : t.youWrong;
    };
    // What a player gave or saw in a revealed player round: their rating, how many films they saw, or
    // in Who hasn't seen it? Never logged or Seen (unseenValue).
    const shownValue = (r, i) => (r.kind === 'fan' ? esc(T.films(r.counts[i])) : r.kind === 'unseen' ? unseenValue(r, i) : given(r.ratings[i]));
    function revealedStage(m) {
      const r = m.round, seats = seatKind(r.kind), seen = r.kind === 'seen', picks = r.picks || [], said = r.said;
      const value = (i) => shownValue(r, i);
      const list = seen ? r.options : choiceList(m);
      const labels = seen ? list.map((film) => seenTile(m, film, true)) : choiceLabels(m, person, value);
      const right = (c, i) => (!moded(r) || seen ? i === r.answer : seats ? c === r.answer : sameName(c, r.options[r.answer]));
      const pickedIt = (at, c, i) => (said ? !!said[at] && (seats ? said[at].seat === c : sameName(said[at], c) && (!seen || said[at].by === c.by)) : picks[at] === i);
      const choices = listed(m) && !seen ? [] : labels.map((label, i) => {
        const c = list[i], good = right(c, i), mine = !good && (seen ? offered(r) && pickedIt(m.you, c, i) : i === r.pick);
        const mark = good ? `${CHECK}<span class="sr">${esc(t.rightChoice)}: </span>` : mine ? `${CROSS}<span class="sr">${esc(t.yourWrong)}: </span>` : '';
        const by = seen && listed(m) ? [] : picks.flatMap((_, at) => (pickedIt(at, c, i) ? [at] : []));
        return `<span class="pt-choice${good ? ' pt-right' : mine ? ' pt-wrong' : ''}"><span class="pt-label">${mark}<span>${label}</span></span>${stack(by)}</span>`;
      });
      const missed = picks.flatMap((choice, at) => (choice === null ? [at] : []));
      const noPick = missed.length ? `<p class="pt-nopick"><span>${esc(t.noPick)}</span>${stack(missed, t.noPickBy)}</p>` : '';
      let after;
      if (listed(m)) after = `${seen ? '' : answerIs(m)}${saidList(m, value)}${noPick}<p class="sr pt-outcome" role="status">${esc(outcomeOf(m))}</p>`;
      else {
        after = moded(r) ? `${noPick}<p class="pt-mode-chosen pt-result"><span class="pt-outcome" role="status">${esc(outcomeOf(m))}</span>${gainTag(m, m.you)}</p>`
          : `${noPick}<p class="sr pt-outcome" role="status">${esc(outcomeOf(m))}</p>`;
      }
      if (seen && list.length > 1) after = `<p class="sub pt-seen-basis">${esc(t.seenBasis)}</p>${after}`;
      return stageMarkup(m, person, { revealed: true, choices, after });
    }
    // Revealed in a listing setting: the answer (answerIs), then in a player round what each player
    // gave or saw, and each player's answer with its way and points, the right ones first (saidList),
    // which the final scores' Last answer shows again under its own heading.
    const answerIs = (m) => {
      const r = m.round;
      return `<p class="pt-answer-is">${esc(t.answerIs(seatKind(r.kind) ? m.seats[r.answer].user : namedText({ ...r.options[r.answer], ...(r.by && { by: r.by }) })))}</p>`;
    };
    function saidList(m, value) {
      const r = m.round, seats = seatKind(r.kind), said = r.said || m.seats.map(() => null);
      const rows = said.flatMap((s, at) => (s ? [at] : [])).sort((a, b) => said[b].right - said[a].right || a - b).map((at) => {
        const s = said[at], mark = s.right ? `${CHECK}<span class="sr">${esc(t.rightChoice)}: </span>` : '';
        return `<li class="pt-answer${s.right ? ' pt-right' : ' pt-out'}"><div class="pt-answer-head"><span class="pt-label">${mark}${person(at)}</span>${gainTag(m, at)}</div>
          <p class="gn-film">${seats ? esc(m.seats[s.seat].user) : namedFilm(s)}</p></li>`;
      });
      const values = seats ? `<p class="pt-answer-ratings num">${m.seats.map((seat, i) => `<span>${esc(seat.user)} <b class="num">${value(i)}</b></span>`).join('')}</p>` : '';
      return `${values}${rows.length ? `<ol class="pt-answers">${rows.join('')}</ol>` : ''}`;
    }
    const average = new Intl.NumberFormat(T.locale, { maximumFractionDigits: 2 });
    const numberOf = (m, score) => score === null ? t.broke[m.round.kind](pair(m))
      : t.number[m.round.kind](m.round.kind === 'lowest' ? average.format(score) : m.round.kind === 'exact' ? ctx.half(score) : score);
    // A typed answer's candidates: the party's players in a player round, otherwise the room's films,
    // which may still be on their way.
    const typedList = () => (seatKind(last.round.kind) ? last.seats.map(({ user }) => ({ name: user })) : titles);
    const typedReady = () => seatKind(last.round.kind) || titles.length > 0;
    function suggest() {
      const field = body.querySelector('[data-pt-film]'), box = body.querySelector('[data-pt-suggest]');
      if (!field || !box || field.disabled) return;
      const player = seatKind(last.round.kind);
      const found = (player ? filmFinder(last.seats.map(({ user }) => [user, null])) : find)(field.value, SUGGESTIONS, T.locale);
      if (chosen !== null && typedReady() && !found.some(({ at }) => at === chosen)) chosen = null;
      box.innerHTML = field.value.trim() && !found.length && typedReady() ? `<p class="sub">${esc(player ? t.noPlayer : t.noMatch)}</p>`
        : suggestionButtons(found, chosen, player ? person : (i) => namedFilm(titles[i]));
      lockChoices();
    }
    // Revealed: every answer with its number and each player's rating of it, the best ones first
    // with a check, then the others from best to worst, then those breaking the rule; players who
    // named nothing gather under No pick. The final scores' last answer shows the same list.
    function nameAnswers(m) {
      const r = m.round, answers = r.answers || m.seats.map(() => null);
      const scores = answers.map((answer) => answer?.score ?? null), wins = bestScores(r.kind, scores);
      const sign = higherWins(r.kind) ? -1 : 1;
      const named = answers.flatMap((answer, at) => (answer ? [at] : []))
        .sort((a, b) => wins[b] - wins[a] || (scores[a] === null) - (scores[b] === null) || sign * (scores[a] - scores[b]) || a - b);
      const rows = named.map((at) => {
        const said = answers[at], score = scores[at];
        const mark = wins[at] ? `${CHECK}<span class="sr">${esc(t.bestAnswer)}: </span>` : '';
        const ratings = said.ratings.map((value, i) => `<span>${esc(m.seats[i].user)} <b class="num">${given(value)}</b></span>`).join('');
        return `<li class="pt-answer${wins[at] ? ' pt-right' : score === null ? ' pt-out' : ''}"><div class="pt-answer-head"><span class="pt-label">${mark}${person(at)}</span>
          <b class="num pt-number">${esc(numberOf(m, score))}</b>${moded(r) ? gainTag(m, at) : ''}</div><p class="gn-film">${namedFilm(said)}</p><p class="pt-answer-ratings num">${ratings}</p></li>`;
      });
      const missed = answers.flatMap((answer, at) => (answer ? [] : [at]));
      return `${rows.length ? `<ol class="pt-answers">${rows.join('')}</ol>` : ''}
        ${missed.length ? `<p class="pt-nopick"><span>${esc(t.noPick)}</span>${stack(missed, t.noPickBy)}</p>` : ''}`;
    }
    function nameReveal(m) {
      const wins = bestScores(m.round.kind, (m.round.answers || []).map((answer) => answer?.score ?? null));
      const outcome = m.round.pick == null ? t.youLate : wins[m.you] ? t.youBest : t.youBeaten;
      return `<div class="pt-name pt-revealed" data-pt-stage>${nameAnswers(m)}<p class="sr pt-outcome" role="status">${esc(outcome)}</p></div>`;
    }
    function round() {
      const m = last, r = m.round;
      return `<div class="pt-play"><h2 class="pt-title" tabindex="-1" data-pt-focus>${esc(t.round(r.index + 1, r.total))}</h2>
        ${roundCard(m, person, secondsTo(r.deadline))}</div>`;
    }
    // The choices lock once the room has this browser's pick, or while one sent on this connection
    // waits for it. A pick lost with a dropped connection can be made again; with no connection
    // there is nothing to pick with.
    // In a name round the field, the suggestions and Lock answer go while the pick is locked, leaving
    // the film locked in, and come back if a pick sent on a lost connection never reached the room.
    function lockChoices() {
      const m = last, r = m.round, open = playing();
      const mine = r.pick ?? (open && picked?.socket === socket && picked.game === m.game && picked.round === r.index ? picked.choice : null);
      for (const b of body.querySelectorAll('[data-gn-pick]')) {
        b.setAttribute('aria-pressed', String(+b.dataset.gnPick === mine));
        if (mine != null || !open) b.setAttribute('aria-disabled', 'true');
        else b.removeAttribute('aria-disabled');
      }
      // A way sent on this connection waits for the room, which then sends its choices.
      const choosing = open && moding?.socket === socket && moding.game === m.game && moding.round === r.index;
      for (const b of body.querySelectorAll('[data-pt-mode]')) {
        b.setAttribute('aria-pressed', String(choosing && moding.mode === b.dataset.ptMode));
        if (choosing || !open) b.setAttribute('aria-disabled', 'true');
        else b.removeAttribute('aria-disabled');
      }
      const field = body.querySelector('[data-pt-film]');
      if (field) {
        for (const el of body.querySelectorAll('.pt-name .pt-field, [data-pt-suggest], [data-pt-lock], #pt-rule')) el.hidden = mine != null;
        field.disabled = mine != null;
      }
      const lock = body.querySelector('[data-pt-lock]');
      if (lock) lock.disabled = !open || mine != null || chosen === null || !typedReady();
      for (const b of body.querySelectorAll('[data-pt-film-pick]')) b.setAttribute('aria-pressed', String(+b.dataset.ptFilmPick === chosen));
      // A typed answer, once locked, says what it named.
      const typed = mine != null && typedRound(r) ? typedList()[mine] : null;
      const locked = body.querySelector('[data-pt-locked]');
      if (locked) locked.textContent = mine != null ? (typed ? t.lockedFilm(seatKind(r.kind) ? typed.name : namedText(typed)) : t.locked) : open ? '' : t.reconnecting;
      const answered = body.querySelector('[data-pt-answered]');
      if (answered) answered.textContent = answeredLine(m);
    }

    function answer(m) {
      const r = m.round, final = m.phase === 'final';
      const clock = final ? '' : `<p class="pt-clock num" data-pt-link data-pt-next>${esc(t.nextIn(secondsTo(m.next)))}</p>`;
      return `<div class="pt-play"><h2 class="pt-title" tabindex="-1" data-pt-focus>${esc(t.reveal(r.index + 1))}</h2>
        <section class="card gn-round pt-round"><header class="gn-round-head"><h3 class="k">${esc(titleOf(m))}</h3>${clock}</header>
          ${nameKind(r.kind) ? nameReveal(m) : revealedStage(m)}</section></div>`;
    }

    // The round's score as the room kept it when it closed: the totals before, each seat's gain and
    // the fastest right pick. A party from before the room kept it shows its totals as they stand.
    const scoreOf = (m) => m.round.score || { before: m.seats.map((s) => s.points), gains: m.seats.map(() => 0), fastest: -1 };
    const total = (n) => { const [num, unit] = t.pointParts(n); return `<span class="num" data-pt-total>${esc(num)}</span> <small>${esc(unit)}</small>`; };
    // A standings row's end: the streak, then the gain kept beside the total it counts into. `shown`
    // says whether the round's gains and streaks are drawn yet.
    function endCell(m, at, points, shown) {
      const s = m.seats[at], { gains, fastest } = scoreOf(m), gain = gains[at], fast = at === fastest;
      const badge = shown && gain ? `<span class="pt-gain${fast ? ' pt-fast' : ''}"${fast ? ` title="${esc(t.fastest)}"` : ''}>${fast ? `${BOLT}<span class="sr">${esc(t.fastest)}, </span>` : ''}${esc(t.gain(gain))}</span>` : '';
      const streak = shown && s.streak >= HOT ? `<span class="pt-streak">${FLAME}${esc(t.inRow(s.streak))}</span>` : '';
      return `${streak}<span class="pt-score">${badge}<strong class="pt-total">${total(points)}</strong></span>`;
    }
    // One standings row per seat, keyed by seat so the rows can move to their new places.
    const standingRow = (m, at, rank, points, shown) => `<li data-seat="${at}"><span class="pt-rank num" aria-label="${esc(t.rank(rank))}">${rank}</span>${person(at)}
        <span class="pt-end">${endCell(m, at, points, shown)}</span></li>`;
    const rowsOf = (m, points, shown, seats) => standings(points).filter(({ seat: at }) => !seats || seats.includes(at))
      .map(({ seat: at, points: p, rank }) => standingRow(m, at, rank, p, shown)).join('');
    // The standings after a round: `beat` is previous (the order before it), gains or new.
    function standingsCard(m, beat) {
      const { before } = scoreOf(m), now = m.seats.map((s) => s.points);
      const head = { previous: t.previous, gains: t.earned, new: t.standings }[beat];
      return `<section class="card pt-standings"><h3 class="pt-h" data-pt-beat>${esc(head)}</h3>
        <ol class="pt-scores">${rowsOf(m, beat === 'new' ? now : before, beat !== 'previous')}</ol>
        ${m.phase === 'final' ? '' : `<p class="sub" data-pt-link data-pt-next>${esc(t.nextIn(secondsTo(m.next)))}</p>`}</section>`;
    }
    const standingsScreen = (m, beat) => `<div class="pt-play"><h2 class="pt-title" tabindex="-1" data-pt-focus>${esc(t.standingsTitle(m.round.index + 1))}</h2>${standingsCard(m, beat)}</div>`;
    // Gains: each badge appears and each total counts from before to after, in the previous order.
    function showGains(m, moving) {
      const { before } = scoreOf(m);
      const card = body.querySelector('.pt-standings');
      if (!card) return;
      card.querySelector('[data-pt-beat]').textContent = t.earned;
      for (const row of card.querySelectorAll('[data-seat]')) {
        const at = +row.dataset.seat, end = row.querySelector('.pt-end');
        end.innerHTML = endCell(m, at, m.seats[at].points, true);
        if (!moving) continue;
        fadeIn(end.querySelector('.pt-gain'), 185);
        countUp(end.querySelector('[data-pt-total]'), before[at], m.seats[at].points, COUNT_MS, T.locale);
      }
    }
    function showNew(m, moving) {
      const card = body.querySelector('.pt-standings');
      if (!card) return;
      card.querySelector('[data-pt-beat]').textContent = t.standings;
      const ol = card.querySelector('.pt-scores'), rows = new Map([...ol.children].map((row) => [+row.dataset.seat, row]));
      const order = standings(m.seats.map((s) => s.points));
      for (const { seat: at, rank } of order) {
        const el = rows.get(at).querySelector('.pt-rank');
        el.textContent = rank;
        el.setAttribute('aria-label', t.rank(rank));
      }
      const placed = order.map(({ seat: at }) => rows.get(at));
      if (moving) slideRows(ol, placed, SLIDE_MS);
      else ol.append(...placed);
    }

    // The winner card's heading and every first-placed player with their total.
    function winnersOf(m) {
      const points = m.seats.map((s) => s.points), top = standings(points).filter(({ rank }) => rank === 1).map(({ seat: at }) => at);
      return `<h3 class="pt-h">${esc(top.length > 1 ? t.winners : t.winner)}</h3><div class="pt-winners">${top.map((at) => `<div class="pt-winner">${avatar(at)}<b>${esc(m.seats[at].user)}</b><strong class="pt-total">${total(points[at])}</strong></div>`).join('')}</div>`;
    }
    // The final scores: the winner card, then everyone else's rank and total, from the party's second
    // game each player's games won in it, the last answer in a disclosure, then Replay, the host's
    // Game options and the way out. `beat` is first (the build-up line alone), winner (the name,
    // portrait and total) or settled (the rest of the standings and the games won too).
    function finale(m, beat) {
      const r = m.round, points = m.seats.map((s) => s.points), later = beat === 'settled' ? '' : ' data-pt-later';
      const rest = standings(points).filter(({ rank }) => rank !== 1).map(({ seat: at }) => at);
      const wins = m.seats.map((s) => s.wins), tally = m.game > 1 && wins.every(Number.isInteger)
        ? `<p class="sub pt-won"${later}>${esc(t.gamesWon(list.format(standings(wins).map(({ seat: at, points: n }) => t.wonBy(m.seats[at].user, n)))))}</p>` : '';
      // The last answer: the film, or the player picked with what they gave or saw, and the round's
      // subject, then each player's answer where its reveal listed them; in a name round its question
      // and every answer, as its reveal lists them.
      const lastAnswer = () => {
        if (r.kind === 'seen') return `<h3 class="pt-answer-title">${esc(titleOf(m))}</h3>${revealedStage(m)}`;
        if (nameKind(r.kind)) return `<h3 class="pt-answer-title">${esc(titleOf(m))}</h3><div class="pt-name">${nameAnswers(m)}</div>`;
        const answered = subject(r), year = answered.year ? String(answered.year) : '', user = m.seats[r.answer]?.user;
        const head = {
          guess: () => answered.name, who: () => t.rated(user, ctx.half(r.value) + T.star),
          odd: () => t.rated(user, ctx.half(r.ratings[r.answer]) + T.star), fan: () => t.rated(user, T.films(r.counts[r.answer])),
          unseen: () => t.rated(user, t.neverLogged),
        }[r.kind]();
        const line = (r.kind === 'guess' ? [year, r.by] : [answered.name, year]).filter(Boolean).join(' · ');
        return `<div class="pt-summary"><img src="${esc(ctx.tmdbImg(r.poster, 'w185'))}" alt="" width="64" height="96">
          <div><h3 class="pt-answer-title">${esc(head)}</h3>${line ? `<p class="sub">${esc(line)}</p>` : ''}</div></div>${listed(m) ? saidList(m, (i) => shownValue(r, i)) : ''}`;
      };
      return `<div class="pt-finale-body"><div class="pt-finale-head"><h2 class="pt-title" tabindex="-1" data-pt-focus>${esc(t.final)}</h2><span class="sub">${esc(t.played(r.total))}</span></div>
        <div class="pt-finale">
          <section class="card pt-win" data-pt-win>${beat === 'first' ? `<p class="pt-first">${esc(t.firstPlace)}</p>` : winnersOf(m)}</section>
          ${rest.length ? `<section class="card pt-standings pt-rest"${later}><h3 class="pt-h">${esc(t.others)}</h3><ol class="pt-scores">${rowsOf(m, points, false, rest)}</ol></section>` : ''}
        </div>${tally}
        <details class="pt-last"><summary>${esc(t.lastAnswer)}</summary>${lastAnswer()}</details>
        <section class="pt-again" data-pt-again>${replayRow(last)}</section></div>`;
    }
    function replayRow(m) {
      const mine = !!m.seats[m.you]?.replay, votes = m.seats.flatMap((s, at) => (s.replay ? [at] : []));
      const count = votes.length ? `<p class="pt-again-count"><span role="status" data-pt-again-count>${esc(t.replayCount(votes.length, m.seats.length))}</span>${stack(votes, t.replayBy)}</p>` : '';
      const options = m.you === 0 ? `<button type="button" class="btn2 pt-options-open" data-pt-reopen>${SLIDERS}<span>${esc(t.options)}</span></button>` : '';
      return `${count}<div class="pt-actions"><button type="button" class="${mine ? 'btn2' : 'btn'}" id="pt-replay" data-pt-replay="${mine ? 'off' : 'on'}">${esc(mine ? t.replayCancel : t.replay)}</button>${options}<a class="btn2 pt-leave" href="?party">${esc(t.leave)}</a></div>`;
    }
    function drawAgain() {
      const box = body.querySelector('[data-pt-again]');
      if (box) ctx.redraw(box, replayRow(last));
    }

    // A reveal plays its beats on the room's clock, counted from when the room closed the round, so
    // every phone shows the same beat and the next round never waits for one. A page that saw the
    // round asked on the socket it is still listening on (`asked`) plays each beat still to come; a
    // beat already past, a page that opened or reconnected after the round closed, and a duplicate
    // snapshot show where the reveal stands, settled, with nothing replayed. The socket matters: a
    // question seen before a drop says nothing about whether the replacement socket saw it close, and
    // a reveal under way when the socket dropped settles on the first snapshot of the new one
    // (`drawnOn`). Reduced motion cuts between beats, and goes straight to the settled final scores.
    let asked = { game: 0, index: -1, ws: null }, beats = [], drawnOn = null;
    const cancelBeats = () => { for (const id of beats) clearTimeout(id); beats = []; };
    function screenAt(m, beat, moving) {
      const swap = (html) => {
        body.innerHTML = html;
        body.querySelector('[data-pt-focus]')?.focus({ preventScroll: true });
      };
      if (beat === 'answer') {
        swap(answer(m));
        for (const b of body.querySelectorAll('[data-gn-pick]')) b.setAttribute('aria-disabled', 'true');
        if (moving) for (const el of body.querySelectorAll('.pt-stack, .pt-right')) fadeIn(el, 190);
      } else if (beat === 'standings') swap(standingsScreen(m, 'previous'));
      else if (beat === 'settled') swap(m.phase === 'final' ? finale(m, 'settled') : standingsScreen(m, 'new'));
      else if (beat === 'gains') {
        if (!body.querySelector('.pt-standings')) swap(standingsScreen(m, 'previous'));
        showGains(m, moving);
      } else if (beat === 'move') {
        if (!body.querySelector('.pt-standings')) swap(standingsScreen(m, 'new'));
        else showNew(m, moving);
      } else if (beat === 'finale') swap(finale(m, 'first'));
      else if (beat === 'winner') {
        if (!body.querySelector('[data-pt-win]')) swap(finale(m, 'winner'));
        const card = body.querySelector('[data-pt-win]');
        card.innerHTML = winnersOf(m);
        if (moving) { fadeIn(card.querySelector('.pt-winners'), 260); confetti(card); }
      } else if (beat === 'rest') {
        if (!body.querySelector('[data-pt-win]')) return swap(finale(m, 'settled'));
        for (const rest of body.querySelectorAll('[data-pt-later]')) { rest.removeAttribute('data-pt-later'); if (moving) fadeIn(rest, 260); }
      }
    }
    function reveal(m) {
      cancelBeats();
      const final = m.phase === 'final', live = asked.game === m.game && asked.index === m.round.index && asked.ws === seated;
      const closed = m.round.score?.closed ?? (final ? now() : m.next - PARTY.revealMs);
      const order = ['answer', ...(final ? ['finale', 'winner', 'rest'] : ['standings', 'gains', 'move'])];
      const at = { answer: 0, ...BEAT };
      const past = order.filter((beat) => closed + at[beat] <= now());
      if (final && (!live || reduceMotion())) return screenAt(m, 'settled', false);
      if (!live) {
        // Opened or back after the round closed: the answer while it is still the answer's turn,
        // then the standings as they now stand, drawn anew from this snapshot without the beats between.
        if (past.length > 1) return screenAt(m, 'settled', false);
        screenAt(m, 'answer', false);
        beats.push(setTimeout(() => { if (alive() && !ended) screenAt(m, 'settled', false); }, closed + BEAT.standings - now()));
        return;
      }
      for (const beat of past) screenAt(m, beat, false);
      for (const beat of order.slice(past.length)) {
        beats.push(setTimeout(() => { if (alive() && !ended) screenAt(m, beat, !reduceMotion()); }, closed + at[beat] - now()));
      }
    }

    // A new screen draws whole; the same screen changes only what moved, so a pick, the focus, the
    // posters and a reveal under way stay where they are.
    function draw() {
      const m = last;
      if (m.phase !== 'lobby' || (m.preparing && !(m.prepare && failed === m.prepare.rev))) {
        dismissMix();
        closeExample?.();
        closeExample = null;
      }
      const screen = m.phase === 'round' ? `round:${m.game}:${m.round.index}:${m.round.mode ?? ''}` : m.round && (m.phase === 'reveal' || m.phase === 'final') ? `${m.phase}:${m.game}:${m.round.index}` : 'lobby';
      if (m.phase === 'round') asked = { game: m.game, index: m.round.index, ws: seated };
      const back = drawnOn !== seated;
      drawnOn = seated;
      if (screen === shown && !screen.startsWith('lobby') && !(back && !screen.startsWith('round'))) {
        if (screen.startsWith('round')) lockChoices();
        else if (screen.startsWith('final')) drawAgain();
        return;
      }
      if (screen !== shown) cancelBeats();
      if (screen !== shown && ('answer' in (m.round ?? {}) || 'answers' in (m.round ?? {})) && m.phase !== 'round') {
        const r = m.round;
        rememberAsked(m.seats.map((s) => s.user), roundAsked(r));
      }
      // A way chosen draws the round again with its choices, and the focus goes to them.
      const chose = screen.startsWith('round') && !!shown?.startsWith(`round:${m.game}:${m.round.index}:`);
      if (screen.startsWith('round')) {
        chosen = null;
        body.innerHTML = round();
        (chose && body.querySelector('[data-pt-film], [data-gn-pick]') || body.querySelector('[data-pt-focus]'))?.focus({ preventScroll: true });
        lockChoices();
      } else if (screen === 'lobby') {
        const html = lobby();
        if (screen === shown) ctx.redraw(body, html);
        else {
          body.innerHTML = html;
          body.querySelector(optionsOpen ? '#pt-options-h' : '[data-pt-focus]')?.focus({ preventScroll: true });
        }
        loader();
      } else reveal(m);
      if (shown && screen !== shown && !chose) window.scrollTo(0, 0);
      shown = screen;
    }
    function tick() {
      if (!last) return;
      if (socket?.readyState === 1 && pinged > heard && Date.now() - pinged > DEAD_MS) {
        // A new connection takes its place; the old one's events are ignored from here on.
        const dead = socket;
        clearTimeout(retry);
        tries = 0;
        open();
        try { dead.close(); } catch { /* closed */ }
        lost();
      } else if (socket?.readyState === 1 && Date.now() - pinged > 25000) ping();
      const set = (selector, text) => { const el = body.querySelector(selector); if (el && el.textContent !== text) el.textContent = text; };
      if (last.phase === 'countdown') set('[data-pt-status]', t.startsIn(secondsTo(last.opens)));
      if (last.phase === 'round') set('[data-pt-clock]', t.seconds(secondsTo(last.round.deadline)));
      if (last.phase === 'reveal') set('[data-pt-next]', t.nextIn(secondsTo(last.next)));
    }

    const setCount = (kind, n) => send({ t: kind === 'players' ? 'expected' : 'rounds', n });
    body.addEventListener('pt-count', (e) => setCount(e.detail.kind, e.detail.n));
    body.addEventListener('change', (e) => {
      if (e.target.matches('[data-kind]') && last && !ended) send({ t: 'kinds', kinds: kindsIn(body.querySelector('.pt-options')) });
      else if (e.target.matches('[data-answers]') && last && !ended) send({ t: 'answers', answers: e.target.value });
    });
    // Editing the title drops the film chosen for it, so Enter or Lock answer never sends one the
    // player has typed away from.
    body.addEventListener('input', (e) => {
      if (!e.target.matches('[data-pt-film]')) return;
      chosen = null;
      suggest();
    });
    // Enter in the film field chooses its first suggestion, or locks the one chosen.
    body.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !e.target.matches?.('[data-pt-film]')) return;
      e.preventDefault();
      const next = chosen === null ? body.querySelector('[data-pt-film-pick]') : body.querySelector('[data-pt-lock]:not(:disabled)');
      next?.click();
    });
    body.addEventListener('click', (e) => {
      const button = e.target.closest('button:not(:disabled)');
      if (!button || !last || ended) return;
      const pickNow = (index) => {
        const choice = { round: last.round.index, choice: index };
        if (send({ t: 'pick', ...choice })) picked = { ...choice, game: last.game, socket };
        lockChoices();
      };
      if (button.matches('[data-gn-pick]') && last.phase === 'round' && button.getAttribute('aria-disabled') !== 'true') pickNow(+button.dataset.gnPick);
      else if (button.matches('[data-pt-mode]') && last.phase === 'round' && button.getAttribute('aria-disabled') !== 'true') {
        const way = { round: last.round.index, mode: button.dataset.ptMode };
        if (send({ t: 'mode', ...way })) moding = { ...way, game: last.game, socket };
        lockChoices();
      } else if (button.matches('[data-pt-film-pick]') && last.phase === 'round') {
        chosen = +button.dataset.ptFilmPick;
        const film = typedList()[chosen], field = body.querySelector('[data-pt-film]');
        if (field && film) field.value = film.name;
        lockChoices();
        body.querySelector('[data-pt-lock]')?.focus({ preventScroll: true });
      } else if (button.matches('[data-pt-lock]') && last.phase === 'round' && chosen !== null) pickNow(chosen);
      else if (button.matches('[data-pt-retry]') && last.prepare) {
        failed = 0;
        wantDeck(last.prepare);
        draw();
      } else if (button.matches('[data-pt-ready]')) send({ t: 'ready', ready: button.dataset.ptReady === 'on' });
      else if (button.matches('[data-pt-replay]')) send({ t: 'replay', replay: button.dataset.ptReplay === 'on' });
      else if (button.matches('[data-pt-reopen]')) optionsOpen = send({ t: 'reopen' });
      else if (button.matches('[data-pt-example]')) closeExample = openExample(button, last.expected, last.answers ?? DEFAULT_ANSWERS, last.seats.map(({ user }) => user));
      else if (button.matches('[data-pt-mix]') && playing()) closeMix = openMix(button, { ...last, players: last.expected }, last.seats.map(({ user }) => user), (mix) => send({ t: 'mix', mix }));
      else if (button.matches('[data-count]')) editCount(button);
      else if (button.matches('[data-set]')) setCount(button.dataset.set, +button.dataset.n);
      else if (button.matches('[data-pt-options]')) showOptions(button.dataset.ptOptions === 'open');
      else if (button.matches('[data-pt-copy]')) ctx.copyBeside(button, `${ctx.gamePage}#${partyCode}`);
    });
    body.innerHTML = `<p class="sub" role="status">${esc(t.reconnecting)}</p>`;
    open();
  }

  if (!code) return entry();
  const seat = keptSeat(code);
  if (seat) join(code, seat);
  else joinForm();
}
