import { memberName } from './compare-view.js';

export const USERNAME = /^[a-z0-9_]{2,40}$/;
export const MAX_MEMBERS = 6;
export const RECENT_LIMIT = 50;
const KEY = 'statsboxd-compare-names';

export function knownNames() {
  try {
    const names = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(names) ? [...new Set(names.filter((name) => typeof name === 'string' && USERNAME.test(name)))].slice(0, RECENT_LIMIT) : [];
  } catch { return []; }
}

function keepNames(names) {
  try { localStorage.setItem(KEY, JSON.stringify(names.slice(0, RECENT_LIMIT))); } catch { /* storage is optional */ }
}

export function rememberCompareName(name) {
  keepNames([name, ...knownNames().filter((user) => user !== name)]);
}

// A member without a published or kept .zip can join a comparison: the link names them, and the
// comparison counts their films once they add their .zip there. A name the relay could not check
// is not taken for one without a .zip. `invite` copies the comparison link they would join.
export function openComparePicker(invoker, users, { T, esc, usernameOf, localCounts, sharedCounts, invite, open }) {
  const t = T.compare, [first] = users;
  const field = document.createElement('dialog');
  field.className = 'cmp-field';
  field.setAttribute('aria-labelledby', 'cmp-field-label');
  field.innerHTML = `<div class="cmp-picker">
    <header><h2 id="cmp-field-label">${esc(users.length === 1 ? t.compareWith(first) : t.addSomeone)}</h2><button type="button" class="link" data-close>${esc(T.close)}</button></header>
    <form><label class="sr" for="cmp-username">${esc(t.username)}</label><div><input id="cmp-username" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="${esc(t.username)}" autofocus><button type="submit" class="btn2">${esc(t.add)}</button></div><p class="sub" role="alert" hidden></p></form>
    <p class="sub" data-picker-status role="status" hidden></p><div class="cmp-picker-list"></div>
    <footer><button type="button" class="btn" data-compare disabled>${esc(t.compareCount(users.length))}</button></footer>
  </div>`;
  const form = field.querySelector('form'), input = form.querySelector('input'), alert = form.querySelector('p');
  const list = field.querySelector('.cmp-picker-list'), status = field.querySelector('[data-picker-status]');
  const compare = field.querySelector('[data-compare]');
  const picked = new Set();
  let recent = knownNames(), local = new Map(), shared = new Map(), missing = new Set(), typed = '', request = 0;
  const has = (user) => local.has(user) || shared.has(user);
  const known = (user) => has(user) || missing.has(user);
  const names = () => [...new Set([...recent, ...local.keys()])].filter((user) => !users.includes(user));
  const message = (text) => { status.textContent = text; status.hidden = !text; };
  const cleared = () => { input.removeAttribute('aria-invalid'); alert.hidden = true; };
  const bad = (text) => { alert.textContent = text; alert.hidden = false; input.setAttribute('aria-invalid', 'true'); input.focus(); };
  const row = (user) => {
    const count = local.get(user) ?? shared.get(user), index = [...picked].indexOf(user);
    // With six members, someone not picked can be neither picked nor invited to this comparison.
    const full = index === -1 && users.length + picked.size === MAX_MEMBERS;
    const forget = recent.includes(user) ? `<button type="button" class="link cmp-forget" data-user="${esc(user)}" data-op="forget" aria-label="${esc(`${t.forgetName} ${user}`)}">${esc(t.forgetName)}</button>` : '';
    if (!known(user)) return `<li><div class="cmp-no-zip"><strong>${esc(user)}</strong></div>${forget}</li>`;
    // A picked member keeps the colour of their place in the link; one without a .zip stays grey.
    const name = index === -1 ? `<span>${esc(user)}</span>` : count == null ? memberName(user, 'pending', esc) : memberName(user, users.length + index, esc);
    const pick = `<button type="button" class="cmp-pick" data-user="${esc(user)}" data-op="pick" aria-pressed="${index !== -1}" ${full ? 'disabled' : ''}>${name}<span class="muted num">${esc(count == null ? t.noZip : T.films(count))}</span></button>`;
    if (count != null) return `<li>${pick}${forget}</li>`;
    const ask = `<button type="button" class="link" data-user="${esc(user)}" data-op="ask"${full ? ' disabled' : ''}>${esc(user === typed ? t.askMember(user) : t.askForZip)}</button>`;
    return `<li><div class="cmp-no-zip">${pick}${user === typed ? `<p class="sub">${esc(t.needsZip(user))}</p>` : ''}${ask}</div>${forget}</li>`;
  };
  const render = () => {
    if (!field.open) return;
    const { user, op } = document.activeElement?.dataset || {};
    const whole = [], without = [], unchecked = [];
    for (const user of names()) (has(user) ? whole : missing.has(user) ? without : unchecked).push(user);
    const rows = (items) => items.length ? `<ul>${items.map(row).join('')}</ul>` : '';
    const full = users.length + picked.size === MAX_MEMBERS && names().some((user) => known(user) && !picked.has(user));
    list.innerHTML = `${full ? `<p class="sub">${esc(t.memberLimit)}</p>` : ''}${rows(whole)}${without.length ? `<h3>${esc(t.waitingZip)}</h3>${rows(without)}` : ''}${rows(unchecked)}`;
    compare.textContent = t.compareCount(users.length + picked.size);
    compare.disabled = !picked.size;
    if (op) ([...list.querySelectorAll('button')].find((button) => button.dataset.user === user && button.dataset.op === op && !button.disabled) || input).focus({ preventScroll: true });
  };
  const refresh = async () => {
    const run = ++request;
    const candidates = names().filter((user) => !local.has(user));
    if (!candidates.length) { message(''); render(); return; }
    message(t.pickerLoading);
    let found;
    try { found = await sharedCounts(candidates); } catch { /* unavailable is not a missing ZIP */ }
    if (!field.open || run !== request) return;
    shared = found || new Map();
    missing = found ? new Set(candidates.filter((user) => !found.has(user))) : new Set();
    for (const user of picked) if (!known(user)) picked.delete(user);
    message(found ? '' : t.pickerUnavailable);
    render();
  };
  // The comparison may draw its Add someone button again while the picker is open: the one with
  // the same id takes the focus back.
  field.addEventListener('close', () => { field.remove(); (invoker.isConnected ? invoker : invoker.id && document.getElementById(invoker.id))?.focus(); });
  field.addEventListener('click', (e) => { if (e.target === field) field.close(); });
  field.querySelector('[data-close]').addEventListener('click', () => field.close());
  input.addEventListener('input', cleared);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const user = usernameOf(input.value);
    if (!USERNAME.test(user)) return bad(T.errBadUser);
    if (users.includes(user) || picked.has(user)) return bad(t.sameUser);
    if (users.length + picked.size === MAX_MEMBERS) return bad(t.memberLimit);
    cleared();
    typed = user;
    input.value = '';
    recent = [user, ...recent.filter((other) => other !== user)].slice(0, RECENT_LIMIT);
    keepNames(recent);
    render();
    await initialized;
    if (!field.open || typed !== user) return;
    await refresh();
    if (!field.open || typed !== user) return;
    if (known(user) && users.length + picked.size < MAX_MEMBERS) {
      picked.add(user);
      render();
    }
  });
  list.addEventListener('click', (e) => {
    const button = e.target.closest('button[data-op]');
    if (!button) return;
    const { user, op } = button.dataset;
    if (op === 'ask') return invite(button, [...users, ...picked, ...(picked.has(user) ? [] : [user])]);
    if (op === 'forget') { picked.delete(user); recent = recent.filter((name) => name !== user); keepNames(recent); }
    else if (!picked.delete(user) && users.length + picked.size < MAX_MEMBERS) picked.add(user);
    render();
  });
  compare.addEventListener('click', () => open([...users, ...picked]));
  document.body.appendChild(field);
  field.showModal();
  message(t.pickerLoading);
  const initialized = localCounts().then((counts) => { local = counts; }, () => {});
  void initialized.then(() => { if (field.open && !typed) void refresh(); });
}
