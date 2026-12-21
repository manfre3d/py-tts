/**
 * Draws the record. The static shapes live in templates/index.html; this module
 * owns #disc-rings, #disc-spiral, #disc-text, the label texts, #disc-spin's
 * rotation and #disc-arm.
 *
 * Colors are presentation attributes, so any CSS rule on the classes wins.
 */
import {
  CENTER, INNER_RADIUS, OUTER_RADIUS, PITCH,
  nextRotation, spiralPath, textWindow, truncate,
} from './spiral.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const LABEL_WIDTH = 224;

const NEEDLE_ANGLE = -55;
const PIVOT = { x: 872, y: 8 };
const HEAD_SIZE = 18;
/** From the baseline to the middle of the head: above the word, or level with it. */
const HEAD_ABOVE_WORD = 25;
const HEAD_ON_GROOVE = 5;
const HEAD_GAP = 5;

const WORD_TURN_MS = 400;
const MAX_TURN_MS = 1000;
const MS_PER_DEGREE = 4;

const INK = {
  cut: { class: 'disc-cut', fill: 'var(--groove, #F1EDE4)' },
  current: { class: 'disc-current', fill: 'var(--label, #F2683C)', 'font-weight': 700 },
  ahead: { class: 'disc-ahead', fill: 'var(--grey, #8C9791)' },
};

export function createDisc(svg) {
  const find = (id) => svg.querySelector(`#${id}`);
  const spin = find('disc-spin');
  const engraving = find('disc-text');
  const arm = find('disc-arm');
  const labels = {
    name: find('disc-label-name'),
    detail: find('disc-label-detail'),
    side: find('disc-label-side'),
  };
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let rotation = null;
  let redraw = () => {};
  let relabel = () => {};

  find('disc-spiral').setAttribute('d', spiralPath());
  find('disc-rings').replaceChildren(...createRings());
  spin.style.transformOrigin = `${CENTER}px ${CENTER}px`;

  // Every measure depends on the font, which can arrive after the first drawing.
  document.fonts.addEventListener('loadingdone', () => {
    relabel();
    redraw();
  });

  function draw(render) {
    redraw = () => render(false);
    render(true);
  }

  function engrave(segments) {
    const spans = segments.map(([text, ink]) => {
      const span = createElement('tspan', ink);
      span.textContent = text;
      return span;
    });
    engraving.replaceChildren(...spans);
    return spans;
  }

  function turnTo(angle, animate) {
    const from = rotation ?? angle;
    rotation = nextRotation(from, angle);
    const degrees = Math.abs(rotation - from);
    const duration = Math.min(Math.max(degrees * MS_PER_DEGREE, WORD_TURN_MS), MAX_TURN_MS);
    const easing = duration > WORD_TURN_MS ? 'ease-in-out' : 'linear';
    spin.style.transition = animate && !reducedMotion.matches ? `rotate ${duration}ms ${easing}` : 'none';
    spin.style.rotate = `${rotation}deg`;
  }

  return {
    setLabel({ name, detail, side }) {
      relabel = () => {
        fitLabel(labels.name, name);
        fitLabel(labels.detail, detail);
        fitLabel(labels.side, side);
      };
      relabel();
    },

    /** Start screen: the whole text already cut, no arm. */
    showIdle(text) {
      draw((animate) => {
        const { start, end } = textWindow(text, 0);
        engrave([[text.slice(start, end), INK.cut]]);
        arm.replaceChildren();
        turnTo(0, animate);
      });
    },

    /** Conversion: parts before `current` are cut, `current` (0-based) is being cut. */
    showCutting(parts, current) {
      const done = parts.slice(0, current).map((part) => `${part} `).join('');
      const text = done + (parts[current] ?? '');
      draw((animate) => {
        const { start } = textWindow(text, text.length);
        engrave([
          [text.slice(start, done.length), INK.cut],
          [text.slice(Math.max(start, done.length)), INK.current],
        ]);
        const last = engraving.getNumberOfChars() - 1;
        if (last < 0) {
          arm.replaceChildren();
          return;
        }
        const { angle, radius } = polar(engraving.getEndPositionOfChar(last));
        const clearance = ((HEAD_SIZE / 2 + HEAD_GAP) / radius) * (180 / Math.PI);
        turnTo(NEEDLE_ANGLE - clearance - angle, animate);
        arm.replaceChildren(...createArm(radius + HEAD_ON_GROOVE));
      });
    },

    /** Player: `word` is a { start, end } range into `text`, kept under the needle. */
    showPlaying(text, word) {
      draw((animate) => {
        const { start, end } = textWindow(text, word.start);
        const wordEnd = Math.min(word.end, end);
        const [, current] = engrave([
          [text.slice(start, word.start), INK.cut],
          [text.slice(word.start, wordEnd), INK.current],
          [text.slice(wordEnd, end), INK.ahead],
        ]);
        const { angle, radius } = polar(middleOf(current));
        turnTo(NEEDLE_ANGLE - angle, animate);
        arm.replaceChildren(...createArm(radius + HEAD_ABOVE_WORD));
      });
    },
  };
}

function createElement(name, attributes) {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

function createRings() {
  const rings = [];
  for (let r = INNER_RADIUS + 6; r < OUTER_RADIUS + 10; r += PITCH / 2) {
    rings.push(createElement('circle', {
      class: 'disc-ring', cx: CENTER, cy: CENTER, r, fill: 'none', stroke: '#2A322E',
    }));
  }
  return rings;
}

function createArm(radius) {
  const angle = (NEEDLE_ANGLE * Math.PI) / 180;
  const x = CENTER + radius * Math.cos(angle);
  const y = CENTER + radius * Math.sin(angle);
  const line = { x1: PIVOT.x, y1: PIVOT.y, x2: x, y2: y };
  const vinyl = 'var(--vinyl, #1E2421)';
  const edge = 'var(--line, #B9C4BD)';
  return [
    createElement('line', { class: 'disc-arm-edge', ...line, stroke: edge, 'stroke-width': 12 }),
    createElement('line', { class: 'disc-arm-tube', ...line, stroke: vinyl, 'stroke-width': 4 }),
    createElement('circle', {
      class: 'disc-arm-pivot', cx: PIVOT.x, cy: PIVOT.y, r: 30, fill: vinyl, stroke: edge, 'stroke-width': 7,
    }),
    createElement('rect', {
      class: 'disc-arm-head',
      x: x - HEAD_SIZE / 2, y: y - HEAD_SIZE / 2, width: HEAD_SIZE, height: HEAD_SIZE,
      fill: 'var(--label, #F2683C)', stroke: vinyl, 'stroke-width': 3,
      transform: `rotate(${NEEDLE_ANGLE} ${x} ${y})`,
    }),
  ];
}

function polar({ x, y }) {
  return {
    angle: (Math.atan2(y - CENTER, x - CENTER) * 180) / Math.PI,
    radius: Math.hypot(x - CENTER, y - CENTER),
  };
}

function middleOf(span) {
  const count = span.getNumberOfChars();
  const middle = Math.floor(count / 2);
  return count % 2
    ? midpoint(span.getStartPositionOfChar(middle), span.getEndPositionOfChar(middle))
    : span.getStartPositionOfChar(middle);
}

function midpoint(a, b) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function fitLabel(element, value) {
  const fits = (candidate) => {
    element.textContent = candidate;
    return element.getComputedTextLength() <= LABEL_WIDTH;
  };
  element.textContent = truncate(value, fits);
}
