/**
 * Draws the record. The static shapes live in templates/index.html; this module
 * owns #disc-rings, #disc-spiral, #disc-text, the label texts, the rotation of
 * #disc-spin and the content of #disc-arm.
 *
 * Record and arm are two separate layers that only turn: that is a job for the
 * compositor, and the text is painted again only when a word changes color. Painting
 * it is slow in Safari, so colors must change at once, without transitions.
 */
import {
  ARM_LENGTH, CENTER, INNER_RADIUS, OUTER_RADIUS, PITCH, PIVOT,
  armAngle, needleAngle, spiralPath, spiralPosition, textWindow, truncate, windowChars, wrapDegrees,
} from './spiral.js';
import { lastAtOrBefore, wordsOf } from './timeline.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const LABEL_WIDTH = 224;
const LABEL_RADIUS = 132;

const HEAD_SIZE = 18;
/** From the baseline to the middle of the head: above the word, or level with it. */
const HEAD_ABOVE_WORD = 24;
const HEAD_ON_GROOVE = 5;
const LETTER_MIDDLE = 5;
/** How far the head moves away from the word when the arm is lifted. */
const LIFT = 16;
/** Head beside the record, on nothing. */
const REST_RADIUS = 472;

/** Words still hot after the needle has cut them. */
const HOT_WORDS = 5;

const GLIDE_MS = 800;
const LIFT_MS = 260;
const LEAVE_MS = 260;
const ENTER_MS = 620;
/** A larger step than normal playback makes: the listener moved to another point. */
const JUMP_DEGREES = 20;
/** A pointer that moves less than this is a click. */
const DRAG_PIXELS = 5;

export function createDisc(root) {
  const find = (id) => root.querySelector(`#${id}`);
  const spin = find('disc-spin');
  const engraving = find('disc-text');
  const arm = find('disc-arm');
  const labels = {
    name: find('disc-label-name'),
    detail: find('disc-label-detail'),
    side: find('disc-label-side'),
  };
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  find('disc-spiral').setAttribute('d', spiralPath());
  find('disc-rings').replaceChildren(...createRings());
  arm.firstElementChild.append(...createArm());
  arm.style.transformOrigin = `${(PIVOT.x / CENTER) * 50}% ${(PIVOT.y / CENTER) * 50}%`;

  /* ---------- Movement ---------- */

  // What is on screen is the target plus a gap that closes: the target can go on moving,
  // as it does while the voice reads, and the two never have to wait for each other.
  let target = { rotation: 0, radius: REST_RADIUS, lift: 0 };
  let shown = target;
  let gap = null;
  let frame = 0;

  function paint(now) {
    const left = gap ? (1 - Math.min(Math.max((now - gap.start) / gap.ms, 0), 1)) ** 3 : 0;
    if (!left) gap = null;
    shown = Object.fromEntries(Object.entries(target).map(([key, value]) => [key, value + (gap?.[key] ?? 0) * left]));
    spin.style.transform = `rotate(${shown.rotation}deg)`;
    arm.style.transform = `rotate(${armAngle(shown.radius + shown.lift * LIFT)}deg)`;
    cancelAnimationFrame(frame);
    frame = gap ? requestAnimationFrame(paint) : 0;
  }

  function moveTo(next, glideMs) {
    target = next;
    if (glideMs && !reducedMotion.matches) {
      gap = {
        rotation: wrapDegrees(shown.rotation - next.rotation),
        radius: shown.radius - next.radius,
        lift: shown.lift - next.lift,
        ms: glideMs,
        start: performance.now(),
      };
    }
    paint(performance.now());
  }

  /* ---------- Text ---------- */

  let page = null;
  let mode = null;
  let redraw = () => {};
  let relabel = () => {};

  /** Engraves the stretch of text around `char`. Returns whether it had to change. */
  function engrave(text, char) {
    const size = page?.text === text ? page.size : windowChars(averageWidth(text));
    const { start, end } = textWindow(text, char, size);
    if (page?.text === text && page.start === start && page.end === end) return false;
    const words = wordsOf(text.slice(start, end));
    const spans = words.map((word, i) => {
      const span = document.createElementNS(SVG_NS, 'tspan');
      span.textContent = text.slice(start + word.start, start + (words[i + 1]?.start ?? word.end));
      return span;
    });
    engraving.replaceChildren(...spans);
    page = { text, size, start, end, words, spans, places: [], cursor: 0, hot: 0 };
    return true;
  }

  /** Where the i-th word starts. Measured once, when it is needed: it is slow for the browser. */
  function placeOf(i) {
    page.places[i] ??= spiralPosition(
      i < page.words.length
        ? engraving.getStartPositionOfChar(page.words[i].start)
        : engraving.getEndPositionOfChar(engraving.getNumberOfChars() - 1),
    );
    return page.places[i];
  }

  const startOf = (i) => page.words[i]?.start ?? page.end - page.start;

  function placeAt(char) {
    const local = Math.min(Math.max(char - page.start, 0), page.end - page.start);
    const i = lastAtOrBefore(page.words, local);
    const [from, to] = [placeOf(i), placeOf(i + 1)];
    const progress = (local - startOf(i)) / (startOf(i + 1) - startOf(i));
    return {
      angle: from.angle + (to.angle - from.angle) * progress,
      radius: from.radius + (to.radius - from.radius) * progress,
    };
  }

  /** Index of the word found at this angle along the groove. */
  function wordAtAngle(angle) {
    let low = 0;
    let high = page.words.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (placeOf(middle).angle <= angle) low = middle;
      else high = middle - 1;
    }
    return low;
  }

  /** The inverse of placeAt: the character found `degrees` further along the groove. */
  function charAfterTurn(char, degrees) {
    const angle = placeAt(char).angle + degrees;
    const i = wordAtAngle(angle);
    const [from, to] = [placeOf(i).angle, placeOf(i + 1).angle];
    const progress = Math.min(Math.max((angle - from) / (to - from), 0), 1);
    return page.start + startOf(i) + (startOf(i + 1) - startOf(i)) * progress;
  }

  /**
   * Colors the words whose state can have changed, or all of them when the page or the mode
   * is new. The words from `hot` to the cursor are the ones to look at again next time.
   */
  function ink(inkOf, cursor, all, hot = cursor) {
    const { spans, cursor: previous } = page;
    if (!all && cursor === previous) return;
    const from = all ? 0 : Math.max(Math.min(cursor, page.hot), 0);
    const to = all ? spans.length : Math.max(cursor, previous) + 1;
    for (const [i, span] of spans.slice(from, to).entries()) span.dataset.ink = inkOf(from + i);
    page.cursor = cursor;
    page.hot = hot;
  }

  function show(nextMode, text, char) {
    const newPage = engrave(text, char);
    const changed = newPage || mode !== nextMode;
    mode = nextMode;
    root.classList.toggle('is-playable', mode === 'playing');
    return changed;
  }

  // Every measure depends on the font, which can arrive after the first drawing
  document.fonts.addEventListener('loadingdone', () => {
    page = null;
    relabel();
    redraw();
  });

  /* ---------- Changing the record ---------- */

  let arriving = null;
  let sliding = null;

  /** Ends at once a change of record that something else has overtaken. */
  function settle() {
    if (!arriving) return;
    const finish = arriving;
    arriving = null;
    sliding.cancel();
    finish();
  }

  async function slide(keyframes, options) {
    sliding = spin.animate({ translate: keyframes }, options);
    await sliding.finished.catch(() => {});
  }

  async function enter() {
    await slide(['120% 0', '0 0'], { duration: ENTER_MS, easing: 'cubic-bezier(.2, .8, .3, 1)' });
  }

  /* ---------- Hand on the record ---------- */

  let hand = null;
  let pointed;
  let position = 0;
  let listener = {};

  function handAngle({ clientX, clientY }) {
    const box = root.getBoundingClientRect();
    const x = clientX - box.left - box.width / 2;
    const y = clientY - box.top - box.height / 2;
    return { angle: (Math.atan2(y, x) * 180) / Math.PI, radius: (Math.hypot(x, y) / box.width) * CENTER * 2 };
  }

  /** Computed on the spiral: WebKit does not tell which word of a curved text was hit. */
  function wordUnder(event) {
    const { angle, radius } = handAngle(event);
    const direction = ((angle - shown.rotation) * Math.PI) / 180;
    const baseline = radius - LETTER_MIDDLE;
    const { angle: along } = spiralPosition({
      x: CENTER + baseline * Math.cos(direction),
      y: CENTER + baseline * Math.sin(direction),
    });
    const isEngraved = along >= placeOf(0).angle && along <= placeOf(page.words.length).angle;
    return isEngraved ? wordAtAngle(along) : -1;
  }

  function point(word) {
    if (pointed) delete pointed.dataset.pointed;
    pointed = page?.spans[word];
    if (pointed) pointed.dataset.pointed = '';
  }

  root.addEventListener('pointerdown', (event) => {
    const { angle, radius } = handAngle(event);
    if (mode !== 'playing' || event.button !== 0 || !event.isPrimary) return;
    if (radius < LABEL_RADIUS || radius > CENTER) return;
    hand = { angle, x: event.clientX, y: event.clientY, word: wordUnder(event), turning: false };
  });

  root.addEventListener('pointermove', (event) => {
    if (!hand) {
      if (event.pointerType === 'mouse') point(mode === 'playing' ? wordUnder(event) : -1);
      return;
    }
    if (!hand.turning) {
      if (Math.hypot(event.clientX - hand.x, event.clientY - hand.y) < DRAG_PIXELS) return;
      hand.turning = true;
      point(-1);
      root.setPointerCapture(event.pointerId);
      root.classList.add('is-held');
      disc.hideHint();
      listener.onGrab();
    }
    const { angle } = handAngle(event);
    const turned = wrapDegrees(angle - hand.angle);
    hand.angle = angle;
    listener.onTurn(charAfterTurn(position, -turned));
  });

  function release(event) {
    if (!hand) return;
    const { turning, word } = hand;
    hand = null;
    root.classList.remove('is-held');
    if (turning) listener.onRelease();
    // Half a character in, so that rounding the time cannot fall on the previous word
    else if (event.type === 'pointerup' && word >= 0) listener.onPick(page.start + startOf(word) + 0.5);
  }

  root.addEventListener('pointerup', release);
  root.addEventListener('pointercancel', release);
  root.addEventListener('pointerleave', () => point(-1));

  /* ---------- What the page can ask for ---------- */

  const disc = {
    setLabel({ name, detail, side }) {
      settle();
      relabel = () => {
        fitLabel(labels.name, name);
        fitLabel(labels.detail, detail);
        fitLabel(labels.side, side);
      };
      relabel();
    },

    /** Start screen: the whole text already cut, the arm beside the record. */
    showIdle(text) {
      settle();
      redraw = () => disc.showIdle(text);
      const changed = show('idle', text, 0);
      ink(() => 'cut', 0, changed);
      moveTo({ rotation: 0, radius: REST_RADIUS, lift: 0 }, changed ? GLIDE_MS : 0);
    },

    /** The record slides away and another one takes its place. */
    async changeRecord(label, text) {
      settle();
      const place = () => {
        disc.setLabel(label);
        disc.showIdle(text);
      };
      if (reducedMotion.matches) {
        place();
        return;
      }
      arriving = place;
      await slide(['0 0', '120% 0'], { duration: LEAVE_MS, easing: 'ease-in' });
      if (arriving !== place) return;
      settle();
      await enter();
    },

    /** The first record of the visit slides in. */
    arrive() {
      if (!reducedMotion.matches) enter();
    },

    /** Conversion: the text before `char` is cut, the rest of the record is still blank. */
    showCutting(text, char) {
      settle();
      redraw = () => disc.showCutting(text, char);
      const changed = show('cutting', text, char);
      const complete = char > text.length - 1.5;
      const cursor = complete ? page.words.length : lastAtOrBefore(page.words, char - page.start);
      // However fast the needle goes, every word it has passed is hot at least once
      const hot = changed ? cursor - HOT_WORDS : Math.min(cursor - HOT_WORDS, page.cursor);
      ink((i) => (i >= cursor ? 'uncut' : i >= hot ? 'current' : 'cut'), cursor, changed, hot);
      const { angle, radius } = placeAt(char);
      const head = radius + HEAD_ON_GROOVE;
      moveTo({ rotation: needleAngle(head) - angle, radius: head, lift: 0 }, changed ? GLIDE_MS : 0);
    },

    /** Player: the text at `char`, which can be a fraction, is under the needle. */
    showPlaying(text, char, { lifted }) {
      settle();
      redraw = () => disc.showPlaying(text, char, { lifted });
      const changed = show('playing', text, char);
      position = char;
      const cursor = lastAtOrBefore(page.words, char - page.start);
      ink((i) => (i < cursor ? 'cut' : i === cursor ? 'current' : 'ahead'), cursor, changed);
      const still = reducedMotion.matches ? page.start + (startOf(cursor) + page.words[cursor].end) / 2 : char;
      const { angle, radius } = placeAt(still);
      const head = radius + HEAD_ABOVE_WORD;
      const next = { rotation: needleAngle(head) - angle, radius: head, lift: Number(lifted) };
      const jumped = !hand?.turning && Math.abs(next.rotation - target.rotation) > JUMP_DEGREES;
      moveTo(next, changed || jumped ? GLIDE_MS : next.lift !== target.lift ? LIFT_MS : 0);
    },

    /** The visitor has turned the record, or has had time to read that it can be turned. */
    hideHint() {
      root.classList.add('is-hint-done');
    },

    /** Callbacks for the hand on the record: onGrab(), onTurn(char), onRelease(), onPick(char). */
    listen(callbacks) {
      listener = callbacks;
    },
  };

  paint(performance.now());
  return disc;
}

function createElement(name, attributes) {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

function createRings() {
  const rings = [];
  for (let r = INNER_RADIUS + 6; r < OUTER_RADIUS + 10; r += PITCH / 2) {
    rings.push(createElement('circle', { cx: CENTER, cy: CENTER, r }));
  }
  return rings;
}

/** Drawn at angle zero, pointing right from its pivot. */
function createArm() {
  const head = PIVOT.x + ARM_LENGTH;
  const tube = { x1: PIVOT.x, y1: PIVOT.y, x2: head, y2: PIVOT.y };
  return [
    createElement('line', { class: 'disc-arm-edge', ...tube }),
    createElement('line', { class: 'disc-arm-tube', ...tube }),
    createElement('circle', { class: 'disc-arm-pivot', cx: PIVOT.x, cy: PIVOT.y, r: 30 }),
    createElement('rect', {
      class: 'disc-arm-head',
      x: head - HEAD_SIZE / 2, y: PIVOT.y - HEAD_SIZE / 2, width: HEAD_SIZE, height: HEAD_SIZE,
    }),
  ];
}

const SAMPLE_CHARS = 4000;
const canvas = document.createElement('canvas').getContext('2d');

/** Average width of the characters of `text` as they are engraved. */
function averageWidth(text) {
  const sample = text.slice(0, SAMPLE_CHARS);
  if (!sample) return 1;
  const style = getComputedStyle(document.querySelector('.disc-text'));
  canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  return canvas.measureText(sample).width / sample.length + (parseFloat(style.letterSpacing) || 0);
}

function fitLabel(element, value) {
  const fits = (candidate) => {
    element.textContent = candidate;
    return element.getComputedTextLength() <= LABEL_WIDTH;
  };
  element.textContent = truncate(value, fits);
}
