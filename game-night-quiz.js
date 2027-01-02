import { memberName, slotOf } from './compare-view.js';
import { quizPool } from './game-night.js';

export function mountQuizzes(root, sides, history, text, { T, esc, film, half, r2, n }, ratingRows) {
  const pair = sides.length === 2;
  const name = (i) => memberName(sides[i].user, slotOf(sides, i), esc);
  const stars = (value) => esc(half(value) + T.star);
  const label = (row) => film(row.film);
  const empty = () => `<p class="sub">${esc(text.empty)}</p>`;
  const count = (index, value) => `<span class="gn-count">${name(index)} <b class="cmp-${slotOf(sides, index)} num">${esc(n(value))}</b></span>`;
  const ratings = (row) => `<p class="gn-values">${ratingRows(row)}</p>`;
  const card = (id, heading, prompt = '') => `<section class="card gn-quiz" data-quiz="${id}"><h2 class="k">${heading}</h2>${prompt}<button type="button" class="btn2 gn-show" aria-controls="gn-answer-${id}" aria-expanded="false">${esc(text.show)}</button><div class="gn-answer" id="gn-answer-${id}" aria-live="polite" hidden></div></section>`;
  const memberSelect = (label, attr) => `<select class="gn-select" ${attr} aria-label="${esc(label)}"></select>`;
  const directorHeading = `${esc(text.directorBefore)} ${memberSelect(text.firstMember, 'data-gn-from')} ${esc(text.directorBetween)} ${pair ? '<span data-gn-to></span>' : memberSelect(text.otherMember, 'data-gn-to')}`;
  const averageHeading = `${esc(text.averageBefore(pair))} <span class="mini gn-average" role="group" aria-label="${esc(text.average)}"><button type="button" aria-pressed="true" data-gn-average="low">${esc(text.low)}</button><button type="button" aria-pressed="false" data-gn-average="high">${esc(text.high)}</button></span> ${esc(text.averageAfter)}`;
  root.innerHTML = [
    card('stars', `${esc(text.point(pair))} <output for="gn-stars">${stars(5)}</output>`, `<input id="gn-stars" type="range" min="0.5" max="5" step="0.5" value="5" aria-label="${esc(text.stars)}" aria-valuetext="${stars(5)}">`),
    card('average', averageHeading),
    card('disagree', `<span data-gn-disagree>${esc(text.disagree)}</span>`),
    card('actor', esc(text.actor(pair))),
    card('longest', esc(text.longest(pair))),
    card('oldest', esc(text.oldest(pair))),
    card('director', directorHeading),
  ].join('');
  const answer = (id) => root.querySelector(`#gn-answer-${id}`);
  const show = (id) => root.querySelector(`[data-quiz="${id}"] .gn-show`);
  const from = root.querySelector('[data-gn-from]'), to = root.querySelector('[data-gn-to]');
  const slider = root.querySelector('#gn-stars');
  const disagree = root.querySelector('[data-gn-disagree]');
  let other = pair ? 0 : null;
  let high = false;
  let pool;

  const options = (indexes) => indexes.map((i) => `<option value="${i}">${esc(sides[i].user)}</option>`).join('');
  from.innerHTML = options(sides.map((_, i) => i));
  from.value = '1';
  const renderOpponents = () => {
    const index = +from.value;
    if (pair) {
      other = 1 - index;
      to.innerHTML = name(other);
    } else {
      if (other === index) other = null;
      to.innerHTML = `<option value="rest">${esc(text.rest)}</option>${options(sides.map((_, i) => i).filter((i) => i !== index))}`;
      to.value = other ?? 'rest';
    }
  };
  renderOpponents();

  const answers = {
    stars: () => {
      const { matches, closest } = pool.stars(+slider.value);
      if (matches.length) return `<p><b>${label(matches[0])}</b> ${matches.length > 1 ? esc(text.more(matches.length - 1)) : ''}</p>`;
      return `${empty()}${closest ? `<p>${esc(text.closest)} <b>${label(closest)}</b></p>${ratings(closest)}` : ''}`;
    },
    average: () => {
      const { value, tied } = pool.average(high);
      return tied.length ? `<p><b>${label(tied[0])}</b><br><span class="num">${esc(r2(value) + T.star)}</span> ${esc(text.average)}${tied.length > 1 ? ` · ${esc(text.tied(tied.length - 1))}` : ''}</p>` : empty();
    },
    disagree: () => pool.disagreement ? `<p><b>${label(pool.disagreement.row)}</b></p>${ratings(pool.disagreement.row)}` : empty(),
    actor: () => pool.actors.length ? `<p><b>${pool.actors.map(({ person }) => esc(person.name)).join(', ')}</b><br>${esc(T.films(pool.actors[0].films.size))}</p>` : empty(),
    longest: () => pool.longest ? `<p><b>${label(pool.longest)}</b><br>${esc(n(pool.longest.film.tmdb.runtime))} min</p>` : empty(),
    oldest: () => pool.oldest.length ? `<p><b>${label(pool.oldest[0])}</b></p>${pool.oldest[1] ? `<p>${esc(text.runnerUp)} ${label(pool.oldest[1])}</p>` : ''}` : empty(),
    director: () => {
      const { indexes, ranks, totals } = pool.directors(+from.value, other);
      const values = (xs) => xs.map((value, i) => count(indexes[i], value)).join(' ');
      return `${ranks.length ? `<ol class="gn-directors">${ranks.map(({ person, byMember }) => `<li><b>${esc(person.name)}</b><div class="gn-values">${values(byMember)}</div></li>`).join('')}</ol>` : empty()}<p>${esc(text.features)}</p><div class="gn-values">${values(totals)}</div>`;
    },
  };
  const close = (id) => {
    answer(id).hidden = true;
    answer(id).textContent = '';
    show(id).setAttribute('aria-expanded', 'false');
    show(id).textContent = text.show;
  };
  const reveal = (id) => {
    answer(id).hidden = false;
    answer(id).innerHTML = answers[id]();
    show(id).setAttribute('aria-expanded', 'true');
    show(id).textContent = text.hide;
  };
  for (const id of Object.keys(answers)) show(id).addEventListener('click', () => {
    if (answer(id).hidden) reveal(id);
    else close(id);
  });
  slider.addEventListener('input', () => {
    root.querySelector('output').textContent = half(+slider.value) + T.star;
    slider.setAttribute('aria-valuetext', half(+slider.value) + T.star);
    close('stars');
  });
  for (const button of root.querySelectorAll('[data-gn-average]')) button.addEventListener('click', () => {
    if (button.getAttribute('aria-pressed') === 'true') return;
    high = button.dataset.gnAverage === 'high';
    for (const peer of button.parentElement.children) peer.setAttribute('aria-pressed', String(peer === button));
    close('average');
  });
  from.addEventListener('change', () => { renderOpponents(); close('director'); });
  if (!pair) to.addEventListener('change', () => {
    other = to.value === 'rest' ? null : +to.value;
    close('director');
  });

  return (excluded) => {
    pool = quizPool(history, sides.length, excluded);
    const split = pool.disagreement;
    disagree.innerHTML = !pair && split ? esc(text.outlier(sides[split.member].user)) : esc(text.disagree);
    for (const id of Object.keys(answers)) close(id);
  };
}
