export function gameModeKey(users) {
  return `statsboxd-compare-mode:${users.slice().sort().join(',')}`;
}

export function mountCompareMode(root, game, stats, users, text, esc, mountGame) {
  const key = gameModeKey(users);
  let view = 'game', mounted = false;
  try { if (localStorage.getItem(key) === 'stats') view = 'stats'; } catch { /* storage unavailable */ }
  root.innerHTML = `<span class="mini gn-mode" role="group" aria-label="${esc(text.mode)}"><button type="button" data-mode="game" aria-controls="${game.id}">${esc(text.game)}</button><button type="button" data-mode="stats" aria-controls="${stats.id}">${esc(text.stats)}</button></span>`;
  const buttons = [...root.querySelectorAll('button')];
  const update = () => {
    game.hidden = view !== 'game';
    stats.hidden = !game.hidden;
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.mode === view));
    if (!game.hidden && !mounted) {
      mountGame();
      mounted = true;
    }
  };
  for (const button of buttons) button.addEventListener('click', () => {
    view = button.dataset.mode;
    update();
    try { localStorage.setItem(key, view); } catch { /* storage unavailable */ }
  });
  update();
}
