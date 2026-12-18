// Markup the page's views share: HTML escaping, the segmented control and the tip's placement.

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const attributes = (attrs) => Object.entries(attrs).map(([name, value]) => ` ${name}="${esc(value)}"`).join('');

// A segmented control (.mini): one button per choice ({ label, pressed, attrs }), the chosen one
// pressed. Each choice's `attrs` tell its button apart (data-t, data-hy …); the control's own name
// it (data-tabs, role and aria-label) and `class` adds to .mini. A `disabled` control stands in for
// one still loading. Each view keeps its own state and wiring; press() moves the pressed button.
export const segmented = (choices, { class: more, disabled = false, ...attrs } = {}) =>
  `<div class="mini${more ? ` ${more}` : ''}"${attributes(attrs)}>${choices.map(({ label, pressed, attrs: own = {} }) =>
    `<button type="button"${attributes(own)}${disabled ? ' disabled' : ''} aria-pressed="${pressed ? 'true' : 'false'}">${esc(label)}</button>`).join('')}</div>`;

export function press(button) {
  for (const peer of button.parentElement.children) peer.setAttribute('aria-pressed', String(peer === button));
}

// Places a card's .tip (style.css), already filled and shown, with its foot at (x, y) of its
// positioned box `width` wide, kept inside that width. A tip that would rise past the box's top
// goes below the point instead, its top at `below`, when the caller gives one.
export function placeTip(tip, width, x, y, below) {
  const w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = `${Math.max(w / 2, Math.min(width - w / 2, x))}px`;
  tip.style.top = `${below != null && y - h < 0 ? below + h : y}px`;
}
