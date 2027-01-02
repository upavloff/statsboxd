// The page and door stay live. Only the travelling text has a temporary visual double.
const EASE = 'cubic-bezier(.32,.72,0,1)';
const GROW = 550, OUT = 150, IN_AT = 260, IN = 240;
const FULL = 'inset(0px 0px 0px 0px round 0px)';
const px = (value) => `${value}px`;

function firstLine(title, length) {
  const text = title.firstChild;
  if (text?.nodeType !== Node.TEXT_NODE) return title.getBoundingClientRect();
  const range = document.createRange();
  range.setStart(text, 0);
  range.setEnd(text, length);
  return range.getClientRects()[0] || title.getBoundingClientRect();
}

export function createDoorMotion(app) {
  let finish = () => {};
  // Complete before the next press acts on the live page (or before resize changes its geometry).
  document.addEventListener('click', () => finish(), true);
  window.addEventListener('resize', () => finish());
  for (const event of ['wheel', 'touchmove']) window.addEventListener(event, () => finish(), { passive: true });

  function move({ reverse = false, findDoor, findTitle, pageContent, render, scroll = 0 }) {
    finish();
    const leaving = app.firstElementChild;
    if (!leaving || !app.animate) { render(); window.scrollTo(0, scroll); return; }
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const duration = reduced ? 150 : GROW * (reverse ? .8 : 1);
    const oldWidth = app.clientWidth, oldScroll = window.scrollY;
    const pane = document.createElement('div');
    pane.className = 'door-past';
    pane.inert = true;
    pane.setAttribute('aria-hidden', 'true');
    pane.style.width = px(oldWidth);
    pane.style.setProperty('--door-scroll', px(-oldScroll));
    const posterTimes = [...leaving.querySelectorAll('.pt-poster-track')]
      .map((track) => track.getAnimations()[0]?.currentTime);

    render();
    window.scrollTo(0, scroll);
    app.after(pane);
    pane.append(leaving);
    leaving.querySelectorAll('.pt-poster-track').forEach((track, i) => {
      const animation = track.getAnimations()[0];
      if (animation && posterTimes[i] != null) animation.currentTime = posterTimes[i];
    });
    const surface = reverse ? pane : app;
    surface.classList.add('door-surface');
    const animations = [], undo = [];
    const animate = (element, frames, easing = 'linear') => {
      const animation = element.animate(frames, { duration, easing, fill: 'both', direction: reverse ? 'reverse' : 'normal' });
      animations.push(animation);
      return animation;
    };
    const fade = (element, a, b, start, end, easing = EASE) => {
      const frames = [{ opacity: a, offset: 0 }];
      if (start) frames.push({ opacity: a, offset: start });
      frames.at(-1).easing = easing;
      frames.push({ opacity: b, offset: end });
      if (end < 1) frames.push({ opacity: b, offset: 1 });
      animate(element, frames);
    };
    const complete = finish = () => {
      if (finish !== complete) return;
      finish = () => {};
      for (const animation of animations) animation.cancel();
      for (const restore of undo) restore();
      surface.classList.remove('door-surface');
      pane.remove();
      if (reverse && document.activeElement === document.body) {
        findDoor(app)?.querySelector('button, a')?.focus({ preventScroll: true });
      }
    };

    const door = findDoor(reverse ? app : pane);
    const page = reverse ? leaving : app.firstElementChild;
    const title = page && findTitle(page);
    if (reduced || !door || !title) {
      animate(surface, [{ opacity: 0 }, { opacity: 1 }]).onfinish = finish;
      return;
    }

    const rect = door.getBoundingClientRect(), box = surface.getBoundingClientRect();
    const clip = `inset(${rect.top - box.top}px ${box.right - rect.right}px ${box.bottom - rect.bottom}px ${rect.left - box.left}px round 20px)`;
    const backgroundColor = getComputedStyle(door).backgroundColor;
    const pageColor = getComputedStyle(document.body).backgroundColor;
    animate(surface, [{ clipPath: clip, backgroundColor }, { clipPath: FULL, backgroundColor: pageColor }], EASE).onfinish = finish;

    // Lift the real door over the expanding surface while its contents fade. Keep its grid cell
    // occupied, so the other door and the home header stay exactly where they were.
    const slot = document.createElement('div');
    slot.style.height = px(rect.height);
    door.before(slot);
    const tracks = [...door.querySelectorAll('.pt-poster-track')];
    const times = tracks.map((track) => track.getAnimations()[0]?.currentTime);
    app.after(door);
    door.classList.add('door-front');
    tracks.forEach((track, i) => {
      const animation = track.getAnimations()[0];
      if (animation && times[i] != null) animation.currentTime = times[i];
    });
    Object.assign(door.style, { left: px(rect.left), top: px(rect.top), width: px(rect.width), height: px(rect.height) });
    door.inert = true;
    door.setAttribute('aria-hidden', 'true');
    undo.push(() => {
      door.classList.remove('door-front');
      for (const key of ['left', 'top', 'width', 'height']) door.style.removeProperty(key);
      door.inert = false;
      door.removeAttribute('aria-hidden');
      slot.replaceWith(door);
    });
    fade(door, 1, 0, 0, OUT / GROW);
    for (const element of pageContent(page)) fade(element, 0, 1, IN_AT / GROW, (IN_AT + IN) / GROW);

    const source = door.querySelector('h2'), text = source.textContent, targetText = title.textContent;
    let shared = 0;
    while (shared < text.length && text[shared] === targetText[shared]) shared++;
    if (!shared) { fade(title, 0, 1, IN_AT / GROW, (IN_AT + IN) / GROW); return; }
    const from = firstLine(source, shared), to = firstLine(title, shared);
    const boxTitle = title.getBoundingClientRect(), style = getComputedStyle(title);
    const ghost = document.createElement('span');
    ghost.className = 'door-title-flight';
    ghost.setAttribute('aria-hidden', 'true');
    ghost.textContent = targetText.slice(0, shared);
    // Use the destination's typesetting for both layers. The unshared suffix keeps its space
    // (including line breaks) but is not visible until the real title fades in.
    const suffix = document.createElement('span');
    suffix.textContent = targetText.slice(shared);
    suffix.style.visibility = 'hidden';
    ghost.append(suffix);
    Object.assign(ghost.style, { left: px(boxTitle.left), top: px(boxTitle.top), width: px(boxTitle.width),
      font: style.font, lineHeight: style.lineHeight, letterSpacing: style.letterSpacing,
      textAlign: style.textAlign, color: style.color });
    app.after(ghost);
    source.style.visibility = 'hidden';
    undo.push(() => { source.style.removeProperty('visibility'); ghost.remove(); });
    const start = `translate(${px(from.left - to.left)}, ${px(from.top - to.top)}) scale(${from.width / to.width}, ${parseFloat(getComputedStyle(source).fontSize) / parseFloat(style.fontSize)})`;
    const origin = `${px(to.left - boxTitle.left)} ${px(to.top - boxTitle.top)}`;
    const flight = [{ transform: start, transformOrigin: origin }, { transform: 'none', transformOrigin: origin }];
    animate(ghost, flight, EASE);
    animate(title, flight, EASE);
    fade(ghost, 1, 0, .35, .8, 'linear');
    fade(title, 0, 1, .35, .8, 'linear');
  }

  return { move, finish: () => finish() };
}
