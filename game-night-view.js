import { memberName, slotOf } from './compare-view.js';
import { gameDeck, gameHistory, playGuessDeck } from './game-night.js';
import { mountCompareMode } from './game-night-mode.js';
import { mountQuizzes } from './game-night-quiz.js';

// A question's stage, shared by the one-screen game and the live party (public/party-view.js): the
// poster, its clues and the choices. `poster` is a TMDB path, or null where the poster is the
// answer and must not reach the page yet; Guess the film covers it with "?". `clues` and `choices`
// are HTML; `after` follows the choices.
export function gameStage({ who, poster, posterLabel, clues, choices, after = '' }, { esc, tmdbImg }) {
  return `<button type="button" class="gn-poster" aria-label="${esc(posterLabel)}" disabled>
      ${poster ? `<img src="${esc(tmdbImg(poster, 'w342'))}" alt="" width="132" height="198">` : ''}${who ? '' : '<span aria-hidden="true">?</span>'}
    </button>
    <div class="gn-ratings">${clues}</div>
    <div class="gn-choices"><div class="gn-titles">${choices.map((label, i) => `<button type="button" class="btn2" data-gn-pick="${i}">${label}</button>`).join('')}</div>${after}</div>`;
}

export const gameNightSlot = '<div id="compare-mode"></div><div id="compare-game" hidden></div>';
// Where the focus goes when the control holding it is drawn away: the selected view's button.
export const selectedMode = (root = document) => root.querySelector('#compare-mode [aria-pressed="true"]');

// `sides` are the members whose histories the game uses; `ctx.users` is the whole comparison link,
// whose mode (Game night or Stats) the browser remembers. update() takes a new list of members
// (someone added their .zip): the round on screen stays and the next round uses them, score kept.
export function mountGameNight(root, sides, ctx) {
  const { T, esc, film, half, openGuess, users } = ctx;
  const text = T.compare.gameNight;
  const game = root.querySelector('#compare-game');
  const stats = root.querySelector('#compare-stats');
  let members = sides, change = () => {};
  mountCompareMode(root.querySelector('#compare-mode'), game, stats, users, text, esc, () => {
    const given = (value) => value == null ? '–' : esc(half(value) + T.star);
    const roster = (sides) => {
      const history = gameHistory(sides.map((side) => side.stats.films));
      const name = (i) => memberName(sides[i].user, slotOf(sides, i), esc);
      const ratingRows = ({ ratings }) => ratings.map((value, i) => `<span>${name(i)} <b class="num cmp-${slotOf(sides, i)}">${given(value)}</b></span>`).join('');
      return { sides, history, name, ratingRows, deck: () => gameDeck(history, sides.length) };
    };
    let shown = roster(members), next = null, refreshQuiz;
    const play = playGuessDeck(shown.deck);
    game.innerHTML = `<section class="card gn-round"><header class="gn-round-head"><h2 class="k">${esc(text.guess)}</h2><p class="num" data-gn-score></p></header><div data-gn-round></div></section><div class="gn-quiz-grid"></div>`;
    const quizzes = () => {
      refreshQuiz = mountQuizzes(game.querySelector('.gn-quiz-grid'), shown.sides, shown.history, text, ctx, shown.ratingRows);
      refreshQuiz(play.spoilers);
    };
    const display = game.querySelector('[data-gn-round]');
    const heading = game.querySelector('.gn-round-head .k');
    const score = game.querySelector('[data-gn-score]');
    const titleOf = ({ name, year }) => year ? `${name} (${year})` : name;
    // Guess the film offers four titles; Who rated it offers every member's name, each with the
    // rating they gave, shown once someone picks.
    const choices = (round) => round.kind === 'who'
      ? shown.sides.map((_, i) => `${shown.name(i)} <b class="num gn-given">${given(round.answer.ratings[i])}</b>`)
      : round.options.map(({ film: option }) => film(option));
    const updateScore = () => { score.textContent = text.score(play.number, play.correct); };
    const renderRound = (focus = false) => {
      // No playable round, from the start or after members joined: the heading names no round, the
      // score stays, and Next film's focus moves to the selected view's button.
      if (!play.round) {
        heading.textContent = text.game;
        display.className = '';
        display.innerHTML = `<p class="sub">${esc(text.noRounds)}</p>`;
        if (focus) selectedMode(root)?.focus({ preventScroll: true });
        return;
      }
      updateScore();
      const round = play.round, { answer } = round, who = round.kind === 'who';
      heading.textContent = who ? text.whoRated : text.guess;
      display.className = `gn-stage${who ? ' gn-who' : ''}`;
      display.innerHTML = gameStage({
        who, poster: answer.film.tmdb.poster, posterLabel: who ? text.openCard(titleOf(answer.film)) : text.mystery,
        clues: who ? `<p class="num gn-poster-rating">${given(round.value)}</p><p class="gn-film">${film(answer.film)}</p>` : shown.ratingRows(answer),
        choices: choices(round),
        after: `<div class="gn-result"><span role="status">${esc(text.wrong)}</span><button type="button" class="btn2" data-gn-next disabled>${esc(text.next)}</button></div>`,
      }, ctx);
      if (focus) display.querySelector('[data-gn-pick]').focus({ preventScroll: true });
    };
    change = (sides) => {
      const joined = roster(sides);
      if (play.replace(joined.deck)) {
        const focused = game.contains(document.activeElement);
        shown = joined;
        next = null;
        quizzes();
        renderRound();
        if (focused) selectedMode(root)?.focus({ preventScroll: true });
      } else next = joined;
    };
    quizzes();
    renderRound();
    display.addEventListener('click', (event) => {
      const button = event.target.closest('button:not(:disabled)');
      if (!button || !play.round) return;
      const round = play.round, { answer } = round, who = round.kind === 'who';
      if (button.matches('[data-gn-pick]')) {
        const at = +button.dataset.gnPick;
        if (!play.guess(who ? at : round.options[at].id)) return;
        const rightAt = who ? round.member : round.options.indexOf(answer);
        const right = at === rightAt;
        for (const choice of display.querySelectorAll('[data-gn-pick]')) {
          choice.setAttribute('aria-disabled', 'true');
          if (+choice.dataset.gnPick === rightAt) choice.classList.add('gn-right');
          if (choice === button && !right) choice.classList.add('gn-wrong');
        }
        const poster = display.querySelector('.gn-poster');
        const title = who ? shown.sides[round.member].user : titleOf(answer.film);
        poster.setAttribute('aria-label', text.openCard(titleOf(answer.film)));
        poster.setAttribute('aria-haspopup', 'dialog');
        poster.disabled = false;
        display.classList.add('gn-revealed');
        display.querySelector('[role=status]').innerHTML = `${esc(right ? text.right : text.wrong)}${right ? '' : ` <span class="sr">${esc(text.correctTitle(title))}</span>`}`;
        display.querySelector('[data-gn-next]').disabled = false;
        updateScore();
      } else if (button.matches('.gn-poster')) {
        button.focus({ preventScroll: true });
        openGuess(answer.film, heading.textContent, shown.ratingRows(answer));
      } else if (button.matches('[data-gn-next]')) {
        const previous = play.spoilers.size;
        if (!play.advance()) return;
        if (next) {
          shown = next;
          next = null;
          quizzes();
        } else if (play.spoilers.size !== previous) refreshQuiz(play.spoilers);
        renderRound(true);
      }
    });
  });
  return {
    update(sides) {
      members = sides;
      change(sides);
    },
  };
}
