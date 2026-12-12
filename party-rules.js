// A live Game night party's rules: who may join, when the game starts, what each round accepts,
// how it scores and what each player may see. No DOM and no storage: the relay's room
// (worker/party.js) keeps one state object and calls these functions, and the page reads its
// snapshots with the same `standings`. Times are milliseconds since 1970, from the room's clock.
export const PARTY = {
  minPlayers: 2,
  maxPlayers: 6,
  minRounds: 1,
  maxRounds: 10,
  answerMs: 20000,
  revealMs: 5000,
  countdownMs: 3000,
  lifeMs: 2 * 3600e3,
  photoBytes: 20480,
  photoSide: 96,
};

// Party codes are 8 characters of Crockford's base 32: no I, L, O or U, so a typed O reads as 0 and
// an I or L as 1. 32 characters keep each random byte's low five bits uniform.
export const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const CODE = /^[0-9A-HJKMNP-TV-Z]{8}$/;
export const newCode = (bytes) => Array.from(bytes.slice(0, 8), (b) => CODE_ALPHABET[b & 31]).join('');
export function readCode(typed) {
  const code = String(typed || '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return CODE.test(code) ? code : null;
}
export const showCode = (code) => `${code.slice(0, 4)}-${code.slice(4)}`;

const PHASES = new Set(['lobby', 'countdown', 'round', 'reveal', 'final']);

// `rounds` is the most rounds the host asked for; the game plays fewer when the histories make fewer.
export function createParty({ code, user, key, expected, rounds = PARTY.maxRounds, now }) {
  return {
    v: 1, code, created: now, expires: now + PARTY.lifeMs, expected, rounds, phase: 'lobby', rev: 1,
    seats: [{ user, key }], noRounds: 0, deck: null, at: -1, opens: 0, deadline: 0, next: 0,
    picks: [], points: [0], streaks: [0],
  };
}

export const expired = (state, now) => !state || now >= state.expires;

export const validCount = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
// A party made before the host chose its rounds plays as many as a party could then.
export const roundsOf = (state) => state.rounds ?? PARTY.maxRounds;

// `key` is the hash of the rejoin token the player presented (null for none), `fresh` the hash of
// a new token for a new seat. A username already seated takes its seat back only with its token,
// and a new seat never takes a token another seat holds: a connection finds its seat by token alone
// (seatOf).
export function joinParty(state, { user, key, fresh }, now) {
  if (expired(state, now)) return { error: 'no_room' };
  const at = state.seats.findIndex((seat) => seat.user === user);
  if (at >= 0) return key && state.seats[at].key === key ? { seat: at } : { error: 'taken' };
  if (seatOf(state, fresh) >= 0) return { error: 'taken' };
  if (state.phase !== 'lobby') return { error: 'started' };
  if (state.seats.length >= state.expected) return { error: 'full' };
  state.seats.push({ user, key: fresh });
  for (const list of [state.points, state.streaks]) list.push(0);
  state.rev++;
  return { seat: state.seats.length - 1, joined: true };
}

export const seatOf = (state, key) => (key ? state.seats.findIndex((seat) => seat.key === key) : -1);
export const isHost = (seat) => seat === 0;

// The host corrects the headcount in the lobby: no lower than the seats taken or two.
export function setExpected(state, seat, n) {
  if (!isHost(seat) || state.phase !== 'lobby' || !validCount(n, Math.max(PARTY.minPlayers, state.seats.length), PARTY.maxPlayers) || n === state.expected) return false;
  state.expected = n;
  state.rev++;
  return true;
}

// The host corrects the round count in the lobby. A new roster revision drops a deck already made
// for the old count, so the host's browser makes it again.
export function setRounds(state, seat, n) {
  if (!isHost(seat) || state.phase !== 'lobby' || !validCount(n, PARTY.minRounds, PARTY.maxRounds) || n === roundsOf(state)) return false;
  state.rounds = n;
  state.rev++;
  return true;
}

// The room asks the host's browser for a deck once every expected player has a seat and is
// connected, unless that browser already found no round for this roster.
const everyoneHere = (state, online) => state.seats.length === state.expected && state.seats.every((_, seat) => online.has(seat));
export const wantsDeck = (state, online) => state.phase === 'lobby' && everyoneHere(state, online) && state.noRounds !== state.rev;

const text = (value) => typeof value === 'string' && value.length > 0 && value.length <= 300;
const year = (value) => value === null || (Number.isSafeInteger(value) && value > 0 && value < 10000);
const rating = (value) => value === null || (typeof value === 'number' && value >= 0.5 && value <= 5 && Number.isInteger(value * 2));
const poster = (value) => typeof value === 'string' && /^\/[A-Za-z0-9_-]{1,80}\.(?:jpg|png)$/.test(value);
const film = (value) => !!value && text(value.name) && year(value.year);

// A round as the host's browser sends it. Guess the film: each player's rating of the answer, four
// titles and the answer's place among them, its poster shown only once revealed. Who rated it: the
// film and its poster, one player's rating, that player's seat, and every player's rating of it.
export function validRound(round, players) {
  if (!round || typeof round !== 'object') return false;
  const { ratings } = round;
  if (!Array.isArray(ratings) || ratings.length !== players || !ratings.every(rating) || !poster(round.poster)) return false;
  if (round.kind === 'guess') {
    return ratings.every((r) => r !== null) && Array.isArray(round.options) && round.options.length === 4
      && round.options.every(film) && Number.isInteger(round.answer) && round.answer >= 0 && round.answer < 4;
  }
  if (round.kind === 'who') {
    return film(round.film) && rating(round.value) && round.value !== null && Number.isInteger(round.answer)
      && round.answer >= 0 && round.answer < players && ratings[round.answer] === round.value;
  }
  return false;
}

const copyRound = (round) => round.kind === 'guess'
  ? { kind: 'guess', ratings: round.ratings.slice(), poster: round.poster, answer: round.answer,
    options: round.options.map(({ name, year }) => ({ name, year })) }
  : { kind: 'who', ratings: round.ratings.slice(), poster: round.poster, answer: round.answer, value: round.value,
    film: { name: round.film.name, year: round.film.year } };

// The host's deck for roster revision `rev`, taken only while the room still asks for it: everyone
// expected seated and connected. A deck for an older roster is dropped; an empty deck keeps the
// party in the lobby, which then says no round fits this group.
export function takeDeck(state, seat, { rev, rounds } = {}, now, online) {
  if (!isHost(seat) || !wantsDeck(state, online) || rev !== state.rev) return false;
  if (!Array.isArray(rounds) || rounds.length > roundsOf(state) || !rounds.every((r) => validRound(r, state.seats.length))) return false;
  if (!rounds.length) {
    state.noRounds = rev;
    return true;
  }
  state.deck = rounds.map(copyRound);
  state.phase = 'countdown';
  state.opens = now + PARTY.countdownMs;
  return true;
}

function open(state, index, now) {
  state.at = index;
  state.phase = 'round';
  state.deadline = now + PARTY.answerMs;
  state.picks = state.seats.map(() => null);
}

function close(state, now) {
  const right = state.deck[state.at].answer;
  state.picks.forEach((pick, seat) => {
    const won = pick === right;
    state.points[seat] += won ? 1 : 0;
    state.streaks[seat] = won ? state.streaks[seat] + 1 : 0;
  });
  const last = state.at === state.deck.length - 1;
  state.phase = last ? 'final' : 'reveal';
  state.next = last ? 0 : now + PARTY.revealMs;
}

// Moves the party along the clock: the countdown opens round one, a round's deadline reveals it,
// and a reveal opens the next round. Round one opens only with everyone expected connected (`online`
// holds the connected seats); otherwise the party goes back to the lobby under a new roster revision,
// so the host's browser is asked for a deck again once they all are. Answers whether anything changed.
export function tick(state, now, online) {
  let changed = false;
  for (;;) {
    if (state.phase === 'countdown' && now >= state.opens) {
      if (everyoneHere(state, online)) open(state, 0, state.opens);
      else Object.assign(state, { phase: 'lobby', deck: null, opens: 0, rev: state.rev + 1 });
    } else if (state.phase === 'round' && now >= state.deadline) close(state, state.deadline);
    else if (state.phase === 'reveal' && now >= state.next) open(state, state.at + 1, state.next);
    else return changed;
    changed = true;
  }
}

// One locked pick per player for the open round, before its deadline. The last pick reveals the
// round at once; a player who is not connected still has to answer or run out of time.
export function pick(state, seat, { round, choice } = {}, now) {
  if (state.phase !== 'round' || round !== state.at || now >= state.deadline || state.picks[seat] !== null) return false;
  const kind = state.deck[state.at].kind;
  if (!Number.isInteger(choice) || choice < 0 || choice >= (kind === 'guess' ? 4 : state.seats.length)) return false;
  state.picks[seat] = choice;
  if (state.picks.every((p) => p !== null)) close(state, now);
  return true;
}

// When the room must wake next: the countdown's end, a round's deadline, a reveal's end, or the
// party's expiry.
export function wakeAt(state) {
  const due = { countdown: state.opens, round: state.deadline, reveal: state.next }[state.phase];
  return Math.min(due || Infinity, state.expires);
}

// Ranks by points; players with equal points share a rank (1, 1, 3).
export function standings(points) {
  const order = points.map((value, seat) => ({ seat, points: value })).sort((a, b) => b.points - a.points || a.seat - b.seat);
  let rank = 0;
  return order.map((row, i) => ({ ...row, rank: i && order[i - 1].points === row.points ? rank : (rank = i + 1) }));
}

// What `seat` sees. Before a round is revealed it holds no answer, no answer poster for Guess the
// film and no player's rating for Who rated it; the player's own pick is always there, so a
// reconnected page shows it locked.
export function view(state, seat, online, now) {
  const revealed = state.phase === 'reveal' || state.phase === 'final';
  const deck = state.deck, round = deck && state.at >= 0 ? deck[state.at] : null;
  const shown = round && {
    index: state.at, total: deck.length, kind: round.kind, deadline: state.deadline, pick: state.picks[seat] ?? null,
    ...(round.kind === 'guess' ? { ratings: round.ratings, options: round.options } : { film: round.film, poster: round.poster, value: round.value }),
    ...(revealed && { answer: round.answer, ...(round.kind === 'guess' ? { poster: round.poster } : { ratings: round.ratings }) }),
  };
  return {
    t: 'state', now, you: seat, phase: PHASES.has(state.phase) ? state.phase : 'lobby', expected: state.expected, rounds: roundsOf(state),
    seats: state.seats.map(({ user }, i) => ({
      user, online: online.has(i), points: state.points[i], streak: state.streaks[i],
      ...(state.phase === 'round' && { answered: state.picks[i] !== null }),
    })),
    preparing: wantsDeck(state, online),
    noRounds: state.phase === 'lobby' && state.noRounds === state.rev && state.seats.length === state.expected,
    ...(isHost(seat) && wantsDeck(state, online) && { prepare: { rev: state.rev, users: state.seats.map(({ user }) => user), rounds: roundsOf(state) } }),
    ...(state.phase === 'countdown' && { opens: state.opens }),
    ...(state.phase === 'reveal' && { next: state.next }),
    ...(shown && { round: shown }),
  };
}

// The deck's rounds in the shape the room takes, from Game night's deck (public/game-night.js
// gameDeck) for these players in seat order, at most `most` of them (the host's round count). A round is left out
// when it asks again about a film an earlier round answered (Game night only sorts such a Who rated it
// after the others), or when it has two right choices: a Guess the film option every player rated as
// they rated the answer.
export function partyRounds(deck, most = PARTY.maxRounds) {
  const filmOf = ({ film }) => ({ name: film.name, year: film.year || film.tmdb?.year || null });
  const sameRatings = (a, b) => a.ratings.every((value, i) => value === b.ratings[i]);
  const asked = new Set(), rounds = [];
  for (const round of deck) {
    if (rounds.length === most) break;
    if (asked.has(round.answer.id)) continue;
    if (round.kind === 'guess' && round.options.some((option) => option !== round.answer && sameRatings(option, round.answer))) continue;
    asked.add(round.answer.id);
    rounds.push(round.kind === 'who'
      ? { kind: 'who', film: filmOf(round.answer), poster: round.answer.film.tmdb.poster, value: round.value, answer: round.member, ratings: round.answer.ratings }
      : { kind: 'guess', ratings: round.answer.ratings, poster: round.answer.film.tmdb.poster,
        options: round.options.map(filmOf), answer: round.options.indexOf(round.answer) });
  }
  return rounds;
}
