import { memberName } from './compare-view.js';
import { gameDeck, gameHistory } from './game-night.js';
import { gameStage } from './game-night-view.js';
import { PARTY, partyRounds, readCode, showCode, standings } from './party-rules.js';
import { newKey } from './share.js';
import { untitled } from './shared-history.js';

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

const toBase64 = (blob) => new Promise((done, fail) => {
  const reader = new FileReader();
  reader.onload = () => done(String(reader.result).split(',')[1]);
  reader.onerror = () => fail(reader.error);
  reader.readAsDataURL(blob);
});
// A chosen picture as the room keeps it: drawn again into one PARTY.photoSide square JPEG of at most
// PARTY.photoBytes, which drops the file's metadata (place, camera, date). Throws for a file this
// browser cannot read as a picture.
async function squarePhoto(file) {
  const picture = await createImageBitmap(file);
  const side = Math.min(picture.width, picture.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PARTY.photoSide;
  canvas.getContext('2d').drawImage(picture, (picture.width - side) / 2, (picture.height - side) / 2, side, side, 0, 0, PARTY.photoSide, PARTY.photoSide);
  picture.close?.();
  for (const quality of [0.85, 0.7, 0.55, 0.4]) {
    const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', quality));
    if (blob && blob.size <= PARTY.photoBytes) return toBase64(blob);
  }
  throw new Error('photo_size');
}

const SLIDERS = '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2" fill="var(--sf2)"/><circle cx="15" cy="17" r="2" fill="var(--sf2)"/></svg>';
const CLOCK = '<svg class="pt-clock-icon" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.25"/><path d="M8 4.5V8l2.4 1.4"/></svg>';
const FLAME = '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8.2 1.1c.1 3.2-3.1 4.3-2.8 7.3C4.5 8 4 7.3 4 6.5 2.5 7.7 2 9.2 2 10.4a6 6 0 0 0 12 0C14 6.5 10.6 4.1 8.2 1.1Zm.2 12.7c-1.6 0-2.5-.9-2.5-2.1 0-1.1.8-1.9 1.6-2.7.2.7.7 1.1 1 1.4.4-.7.4-1.2.4-1.8 1.1.9 1.8 2 1.8 3.1 0 1.2-.9 2.1-2.3 2.1Z"/></svg>';
// The streak a player's flame starts at: two right answers in a row.
const HOT = 2;
const DEAD_MS = 5000;
// The page drawn last: an answer for an earlier one (a form left for another) changes nothing.
let pages = 0;

export function partyPage(ctx) {
  const { T, esc, api } = ctx;
  const page = ++pages, alive = () => ctx.alive() && page === pages;
  const t = T.party, g = T.compare.gameNight;
  const given = (value) => value == null ? '–' : esc(ctx.half(value) + T.star);
  ctx.app.innerHTML = `<main class="wrap party">
    <header class="top"><h1 class="who"><b>${ctx.logoButton()}</b><span class="cmp-title muted">· ${esc(t.title)}</span></h1>
      <div class="acts">${ctx.themeButton()}</div></header>
    <div class="pt-body" id="pt-body"></div>
    <footer class="legal" id="pt-credit" hidden>${ctx.credit}</footer>
  </main>`;
  ctx.wireAppearance();
  const body = document.getElementById('pt-body');
  const credit = document.getElementById('pt-credit');
  // An address bar escapes a space typed in the code (%20); a broken escape leaves the code to be
  // typed, as no code does.
  let code = null;
  try { code = readCode(decodeURIComponent(location.hash.slice(1))); } catch { /* URIError: code entry */ }
  // The picture chosen last on the form, sent to the room once the seat is taken: `sendPhoto` sends
  // it from then on, so a picture still being read when the seat is taken follows when it is ready.
  // `chosen` counts choices, so a picture read after a later choice or a removal is dropped.
  let photo = null, chosen = 0, sendPhoto = () => {};

  const userField = (typed = '') => `<label class="pt-field"><span>${esc(T.userLabel)}</span>
    <input name="user" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" required value="${esc(typed)}"></label>`;
  const photoField = () => `<div class="pt-photo">
      <span class="pt-avatar" data-pt-preview aria-hidden="true">${photo ? `<img src="data:image/jpeg;base64,${photo}" alt="" width="40" height="40">` : ''}</span>
      <label class="btn2">${esc(t.photo)}<input class="sr" name="photo" type="file" accept="image/*"></label>
      <button type="button" class="btn2" data-pt-unphoto aria-label="${esc(t.photoRemove)}" title="${esc(t.photoRemove)}"${photo ? '' : ' hidden'}>×</button>
      <p class="err" data-pt-photo-error role="alert" hidden></p>
    </div>`;
  const wirePhoto = (form) => {
    const preview = form.querySelector('[data-pt-preview]'), remove = form.querySelector('[data-pt-unphoto]');
    const error = form.querySelector('[data-pt-photo-error]'), input = form.querySelector('[name=photo]');
    const draw = () => {
      preview.innerHTML = photo ? `<img src="data:image/jpeg;base64,${photo}" alt="" width="40" height="40">` : '';
      remove.hidden = !photo;
    };
    input.addEventListener('change', async () => {
      const file = input.files[0];
      input.value = '';
      if (!file) return;
      error.hidden = true;
      const mine = ++chosen;
      let jpeg = null;
      try { jpeg = await squarePhoto(file); } catch (e) { console.error(e); }
      if (mine !== chosen || !alive()) return;
      photo = jpeg;
      error.textContent = jpeg ? '' : t.photoBad;
      error.hidden = !!jpeg;
      draw();
      sendPhoto();
    });
    remove.addEventListener('click', () => { chosen++; photo = null; draw(); input.focus(); });
  };

  // The host's game options, one stepper row per count: on the host form before the party opens, and
  // in the lobby until the questions are being prepared. A button names the value it sets
  // (data-set, data-n); the form keeps it until the party opens, the lobby sends it to the room.
  // `players` goes no lower than `floor`, the seats already taken.
  const optionRow = (kind, label, value, min, max, fewer, more) => `<div class="pt-option"><span id="pt-${kind}">${esc(label)}</span>
      <div class="pt-stepper" role="group" aria-labelledby="pt-${kind}">
        <button type="button" class="btn2" data-set="${kind}" data-n="${value - 1}" aria-label="${esc(fewer)}"${value - 1 < min ? ' disabled' : ''}>−</button>
        <output class="num" aria-live="polite">${value}</output>
        <button type="button" class="btn2" data-set="${kind}" data-n="${value + 1}" aria-label="${esc(more)}"${value + 1 > max ? ' disabled' : ''}>+</button></div></div>`;
  const gameOptions = ({ players, rounds, floor = PARTY.minPlayers }, end = '') => `<section class="pt-options" aria-labelledby="pt-options-h">
      <h2 class="pt-h" id="pt-options-h" tabindex="-1">${esc(t.options)}</h2>
      ${optionRow('players', t.players, players, Math.max(PARTY.minPlayers, floor), PARTY.maxPlayers, t.fewer, t.more)}
      ${optionRow('rounds', t.rounds, rounds, PARTY.minRounds, PARTY.maxRounds, t.fewerRounds, t.moreRounds)}${end}</section>`;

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

  // Host a party, or type a code. The host's identity is the card; the game options follow it, outside
  // it, right before the button that opens the party.
  function start() {
    credit.hidden = true;
    const setup = { players: 3, rounds: PARTY.maxRounds };
    body.innerHTML = `<div class="pt-forms">
      <form class="pt-host" id="pt-host" novalidate>
        <div class="card pt-form"><h2 class="pt-h">${esc(t.host)}</h2>${userField()}${photoField()}<div data-pt-said></div></div>
        <div data-pt-setup>${gameOptions(setup)}</div>
        <button type="submit" class="btn">${esc(t.hostGo)}</button></form>
      <form class="card pt-form" id="pt-code" novalidate><h2 class="pt-h">${esc(t.join)}</h2>
        <label class="pt-field"><span>${esc(t.code)}</span><input name="code" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="11" placeholder="K7FM-T9QD" required></label>
        <div data-pt-said></div><button type="submit" class="btn2">${esc(t.joinGo)}</button></form>
    </div>`;
    const host = document.getElementById('pt-host'), byCode = document.getElementById('pt-code');
    const options = host.querySelector('[data-pt-setup]');
    host.addEventListener('click', (e) => {
      const b = e.target.closest('[data-set]:not(:disabled)');
      if (!b) return;
      setup[b.dataset.set] = +b.dataset.n;
      ctx.redraw(options, gameOptions(setup));
    });
    wirePhoto(host);
    host.addEventListener('submit', (e) => {
      e.preventDefault();
      enter(host, (user) => post('api/party', { user, expected: setup.players, rounds: setup.rounds }));
    });
    byCode.addEventListener('submit', (e) => {
      e.preventDefault();
      const typed = readCode(byCode.elements.code.value);
      if (!typed) return say(byCode, t.badCode, byCode.elements.code);
      history.pushState(null, '', `?party#${typed}`);
      partyPage(ctx);
    });
  }

  function joinForm(error = '', typed = '') {
    credit.hidden = true;
    body.innerHTML = `<form class="card pt-form pt-join" id="pt-join" novalidate><h2 class="pt-h">${esc(t.joinTitle(showCode(code)))}</h2>
      ${userField(typed)}${photoField()}<div data-pt-said></div><button type="submit" class="btn">${esc(t.joinGo)}</button></form>`;
    const form = document.getElementById('pt-join');
    wirePhoto(form);
    if (error) say(form, error);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      enter(form, (user) => {
        const asked = keptSeat(code, true);
        const token = asked?.user === user ? asked.token : newKey();
        keepSeat(code, { user, token }, true);
        return post('api/party/join', { code, user, token }).then((out) => out.error ? out : { ...out, code });
      });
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
  async function enter(form, take) {
    const field = form.elements.user, submit = form.querySelector('[type=submit]');
    const user = ctx.usernameOf(field.value);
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
    let socket = null, last = null, shown = '', offset = 0, tries = 0, retry = 0, ended = false, picked = null;
    // When this connection last sent "ping" and last heard anything: a ping unanswered for DEAD_MS
    // means a connection that still reads as open but no longer reaches the room, as a phone's does
    // after sleep or a network change.
    let pinged = 0, heard = 0;
    const photos = {};
    // The deck made for a roster revision, the revision being made, and one the host could not make.
    let deck = null, making = 0, failed = 0;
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
    sendPhoto = () => {
      if (photo && send({ t: 'photo', jpeg: photo })) photo = null;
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
    const lost = () => {
      if (last?.phase === 'round') lockChoices();
      const status = body.querySelector('[data-pt-link]');
      if (status) status.textContent = t.reconnecting;
    };
    document.addEventListener('visibilitychange', again);
    window.addEventListener('online', again);
    const stop = () => {
      ended = true;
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
          sendPhoto();
          if (m.prepare) wantDeck(m.prepare);
          draw();
        } else if (m.t === 'photos') {
          Object.assign(photos, m.photos);
          if (last) draw(true);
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
            failed = m.rev;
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
    // leaves the host a Try again in the lobby; a deck with no round tells the room so.
    function wantDeck({ rev, users, rounds: most }) {
      if (failed === rev) return;
      if (deck?.rev === rev) {
        if (deck.socket !== socket && send({ t: 'deck', rev, rounds: deck.rounds })) deck.socket = socket;
        return;
      }
      if (making === rev) return;
      making = rev;
      const still = () => alive() && !ended && making === rev && last?.prepare?.rev === rev;
      const drop = () => { if (making === rev) making = 0; };
      (async () => {
        const members = await Promise.all(users.map((user) => ctx.sharedMember(user)));
        if (!still()) return drop();
        if (!members.every(Boolean)) {
          making = 0;
          failed = rev;
          return draw();
        }
        const stats = members.map((member) => member.stats);
        const films = stats.flatMap((s) => s.films);
        try { await ctx.findFilms(films.filter((f) => f.tmdb === undefined), still); } catch (e) { console.error(e); }
        if (!still()) return drop();
        stats.forEach(ctx.resolveSharedTitles);
        // A film still without its title is left out, so no choice reads "TMDB <id>". A film TMDB did
        // not answer for can then only add questions: a deck with rounds plays, and an empty one is
        // Try again rather than a deck that may wrongly have none.
        const rounds = partyRounds(gameDeck(gameHistory(stats.map((s) => s.films.filter((f) => !untitled(f)))), users.length), most);
        if (!rounds.length && films.some((f) => f.tmdb === undefined)) {
          making = 0;
          failed = rev;
          return draw();
        }
        deck = { rev, rounds, socket: null };
        making = 0;
        wantDeck(last.prepare);
      })();
    }

    const avatar = (seatAt) => {
      const jpeg = photos[seatAt], user = last.seats[seatAt].user;
      return `<span class="pt-avatar" aria-hidden="true">${jpeg ? `<img src="data:image/jpeg;base64,${esc(jpeg)}" alt="" width="40" height="40" data-pt-seat="${seatAt}">` : esc(user[0].toUpperCase())}</span>`;
    };
    // A photo this browser cannot draw gives way to the initial, here and on every later screen.
    body.addEventListener('error', (e) => {
      const img = e.target.closest?.('img[data-pt-seat]');
      if (!img || !last) return;
      delete photos[img.dataset.ptSeat];
      img.replaceWith(last.seats[img.dataset.ptSeat].user[0].toUpperCase());
    }, true);
    const secondsTo = (at) => Math.max(0, Math.ceil((at - now()) / 1000));

    // Layout A, invite first: the private invite and its one action on top, the players under it with
    // a slim ready count, and the host's Game options outside the players' box, one tap away, until
    // the questions are being prepared.
    let optionsOpen = false;
    function lobby() {
      const m = last, host = m.you === 0, online = m.seats.filter((s) => s.online).length;
      const left = m.expected - m.seats.length;
      const stuck = host && m.prepare && failed === m.prepare.rev;
      const status = m.phase === 'countdown' ? t.startsIn(secondsTo(m.opens))
        : m.noRounds ? t.noRounds : stuck ? t.prepareFailed : m.preparing ? t.preparing : '';
      const editable = host && m.phase === 'lobby' && (!m.preparing || stuck);
      if (!editable) optionsOpen = false;
      const tiles = m.seats.map((s, i) => `<li${s.online ? '' : ' class="pt-away"'}>${avatar(i)}<b>${esc(s.user)}</b><span>${esc(!s.online ? t.awayTag : i === 0 ? t.hostTag : t.readyTag)}</span></li>`)
        .concat(Array.from({ length: Math.max(0, left) }, () => `<li class="pt-open"><span class="pt-avatar" aria-hidden="true">+</span><b>${esc(t.openSeat)}</b></li>`));
      const tool = !host ? '' : `<div class="pt-tool">${optionsOpen
        ? gameOptions({ players: m.expected, rounds: m.rounds, floor: m.seats.length }, `<button type="button" class="btn2 pt-done" data-pt-options="close">${esc(t.done)}</button>`)
        : `<button type="button" class="btn2 pt-options-open" data-pt-options="open"${editable ? '' : ' disabled'}>${SLIDERS}<span>${esc(t.options)}</span></button>`}</div>`;
      return `<div class="pt-lobby${host ? ' pt-hosting' : ''}">
        <section class="pt-invite"><div><h2 class="pt-h">${esc(t.invite)}</h2><p class="pt-code num">${esc(showCode(partyCode))}</p></div>
          <button type="button" class="btn" data-pt-copy>${esc(t.copyInvite)}</button></section>${tool}
        <section class="card pt-roster"><div class="pt-roster-head"><h2 class="pt-h" tabindex="-1" data-pt-focus>${esc(t.playersHead)}</h2><strong class="num">${esc(t.readyCount(online, m.expected))}</strong></div>
          <ul class="pt-tiles">${tiles.join('')}</ul>
          <p class="sub" role="status" data-pt-link data-pt-status>${esc(status)}</p>${stuck ? `<button type="button" class="btn2" data-pt-retry>${esc(T.compare.retry)}</button>` : ''}</section>
      </div>`;
    }
    // Opening the options moves the focus to them; closing them gives it back to Game options.
    function showOptions(open) {
      optionsOpen = open;
      draw();
      body.querySelector(open ? '#pt-options-h' : '[data-pt-options=open]')?.focus({ preventScroll: true });
    }
    body.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && optionsOpen && e.target.closest?.('.pt-options')) showOptions(false);
    });

    const answeredLine = (m) => t.answered(m.seats.filter((s) => s.answered).length, m.seats.length);
    function round() {
      const m = last, r = m.round, who = r.kind === 'who';
      const ratingRows = r.ratings ? r.ratings.map((value, i) => `<span>${memberName(m.seats[i].user, i, esc)} <b class="num cmp-${i}">${given(value)}</b></span>`).join('') : '';
      const choices = who ? m.seats.map((s, i) => `${memberName(s.user, i, esc)} <b class="num gn-given">–</b>`) : r.options.map((option) => ctx.film(option));
      return `<div class="pt-play"><h2 class="pt-title" tabindex="-1" data-pt-focus>${esc(t.round(r.index + 1, r.total))}</h2>
        <section class="card gn-round pt-round"><header class="gn-round-head"><h3 class="k">${esc(who ? g.whoRated : g.guess)}</h3>
          <p class="pt-clock num">${CLOCK}<span class="sr">${esc(t.timeLeft)}</span><span data-pt-clock>${esc(t.seconds(secondsTo(r.deadline)))}</span><span aria-hidden="true">·</span><span data-pt-answered>${esc(answeredLine(m))}</span></p></header>
          <div class="gn-stage${who ? ' gn-who' : ''}" data-pt-stage>${gameStage({
            who, poster: who ? r.poster : null, posterLabel: who ? r.film.name : g.mystery,
            clues: who ? `<p class="num gn-poster-rating">${given(r.value)}</p><p class="gn-film">${ctx.film(r.film)}</p>` : ratingRows,
            choices, after: `<p class="sub pt-locked" role="status" data-pt-link data-pt-locked></p>`,
          }, ctx)}</div></section></div>`;
    }
    // The choices lock once the room has this browser's pick, or while one sent on this connection
    // waits for it. A pick lost with a dropped connection can be made again; with no connection
    // there is nothing to pick with.
    function lockChoices() {
      const m = last, open = playing();
      const mine = m.round.pick ?? (open && picked?.socket === socket && picked.round === m.round.index ? picked.choice : null);
      for (const b of body.querySelectorAll('[data-gn-pick]')) {
        b.setAttribute('aria-pressed', String(+b.dataset.gnPick === mine));
        if (mine != null || !open) b.setAttribute('aria-disabled', 'true');
        else b.removeAttribute('aria-disabled');
      }
      const locked = body.querySelector('[data-pt-locked]');
      if (locked) locked.textContent = mine != null ? t.locked : open ? '' : t.reconnecting;
      const answered = body.querySelector('[data-pt-answered]');
      if (answered) answered.textContent = answeredLine(m);
    }

    function reveal() {
      const m = last, r = m.round, who = r.kind === 'who', final = m.phase === 'final';
      const answerFilm = who ? r.film : r.options[r.answer];
      const outcome = r.pick == null ? t.youLate : r.pick === r.answer ? t.youRight : t.youWrong;
      const year = answerFilm.year ? String(answerFilm.year) : '';
      const head = who ? t.rated(m.seats[r.answer].user, ctx.half(r.value) + T.star) : answerFilm.name;
      const line = who ? [answerFilm.name, year].filter(Boolean).join(' · ') : year;
      const rows = standings(m.seats.map((s) => s.points)).map(({ seat: at, points, rank }) => {
        const s = m.seats[at];
        return `<li><span class="pt-rank num" aria-label="${esc(t.rank(rank))}">${rank}</span><span class="pt-member">${avatar(at)}<b>${esc(s.user)}</b></span>
          <span class="pt-end">${s.streak >= HOT ? `<span class="pt-streak">${FLAME}${esc(t.inRow(s.streak))}</span>` : ''}<strong class="num">${esc(t.points(points))}</strong></span></li>`;
      }).join('');
      return `<h2 class="pt-title" tabindex="-1" data-pt-focus>${esc(t.reveal(r.index + 1))}</h2>
        <div class="pt-reveal">
          <section class="card pt-answer"><div class="pt-summary"><img src="${esc(ctx.tmdbImg(r.poster, 'w185'))}" alt="" width="64" height="96">
            <div><h3 class="pt-answer-title">${esc(head)}</h3>${line ? `<p class="sub">${esc(line)}</p>` : ''}</div></div>
            <p class="pt-outcome" role="status">${esc(outcome)}</p></section>
          <section class="card pt-standings"><h3 class="pt-h">${esc(final ? t.final : t.standings)}</h3><ol class="pt-scores">${rows}</ol>
            ${final ? `<a class="btn2" href="?party">${esc(t.leave)}</a>` : `<p class="sub" data-pt-link data-pt-next>${esc(t.nextIn(secondsTo(m.next)))}</p>`}</section>
        </div>`;
    }

    // A new screen draws whole; the same screen changes only what moved, so a pick, the focus and the
    // posters stay where they are.
    function draw(photosChanged = false) {
      const m = last;
      const screen = m.phase === 'round' ? `round:${m.round.index}` : m.round && (m.phase === 'reveal' || m.phase === 'final') ? `${m.phase}:${m.round.index}` : 'lobby';
      credit.hidden = !screen.startsWith('reveal') && !screen.startsWith('final');
      if (screen === shown && screen.startsWith('round')) { if (!photosChanged) lockChoices(); return; }
      const html = screen === 'lobby' ? lobby() : screen.startsWith('round') ? round() : reveal();
      if (screen === shown) ctx.redraw(body, html);
      else {
        body.innerHTML = html;
        body.querySelector('[data-pt-focus]')?.focus({ preventScroll: true });
        if (shown) window.scrollTo(0, 0);
      }
      shown = screen;
      if (screen.startsWith('round')) lockChoices();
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

    body.addEventListener('click', (e) => {
      const button = e.target.closest('button:not(:disabled)');
      if (!button || !last || ended) return;
      if (button.matches('[data-gn-pick]') && last.phase === 'round' && button.getAttribute('aria-disabled') !== 'true') {
        const choice = { round: last.round.index, choice: +button.dataset.gnPick };
        if (send({ t: 'pick', ...choice })) picked = { ...choice, socket };
        lockChoices();
      } else if (button.matches('[data-pt-retry]') && last.prepare) {
        failed = 0;
        wantDeck(last.prepare);
        draw();
      } else if (button.matches('[data-set]')) send({ t: button.dataset.set === 'players' ? 'expected' : 'rounds', n: +button.dataset.n });
      else if (button.matches('[data-pt-options]')) showOptions(button.dataset.ptOptions === 'open');
      else if (button.matches('[data-pt-copy]')) ctx.copyBeside(button, `${location.origin}${location.pathname}?party#${partyCode}`);
    });
    body.innerHTML = `<p class="sub" role="status">${esc(t.reconnecting)}</p>`;
    open();
  }

  if (!code) return start();
  const seat = keptSeat(code);
  if (seat) join(code, seat);
  else joinForm();
}
