import { formatWords } from './player.js';
import { truncate } from './spiral.js';

const MAX_METER_PARTS = 40;
const MAX_NAME_CHARS = 48;
/** Until the first part is finished there is nothing to measure. */
const FIRST_MS_PER_CHAR = 4;
const SETTLE_MS = 200;

export function startCutting({ filename, words, parts, cleanup }) {
  return { filename, words, parts, cleanup, phase: 'read', done: 0 };
}

/** Applies a /progress event. `chunk` is the 1-based number of a part that is finished. */
export function advance(state, event) {
  if (event.status === 'cleaning') return { ...state, phase: 'clean' };
  if (event.parts) {
    const words = event.parts.reduce((sum, part) => sum + part.split(/\s+/).length, 0);
    return { ...state, phase: 'record', parts: event.parts, words };
  }
  if (event.chunk) return { ...state, done: event.chunk, phase: event.chunk < event.total ? 'record' : 'ready' };
  if (event.done) return { ...state, phase: 'done' };
  return state;
}

export function describe({ filename, words, parts, cleanup, phase, done }) {
  const total = parts.length;
  const status = {
    read: 'Reading your file',
    clean: 'Cleaning the text',
    record: `Cutting part\u00a0${done + 1}\u00a0of\u00a0${total}`,
    ready: 'Finishing the record',
    done: 'Your record is ready',
  }[phase];
  const names = cleanup ? ['read', 'clean', 'record', 'ready'] : ['read', 'record', 'ready'];
  const reached = phase === 'done' ? names.length : names.indexOf(phase);
  const size = total > 1 ? ' Each part is about 500 characters.' : '';
  const name = truncate(filename, (candidate) => candidate.length <= MAX_NAME_CHARS);
  return {
    status,
    meta: `${name}, ${formatWords(words)}.${size}`,
    total,
    done,
    cutting: phase === 'record' ? done : null,
    steps: names.map((name, i) => ({ name, state: i < reached ? 'ok' : i === reached ? 'cur' : 'todo' })),
  };
}

/**
 * Where the needle is, in characters of the joined parts. The server only says when a part
 * is finished: inside it the needle keeps the measured pace, then slows down and waits.
 */
export function cutPosition({ parts, done }, msPerChar, elapsed) {
  const length = joinedLength(parts, done);
  if (done >= parts.length) return Math.max(length - 1, 0);
  const progress = elapsed / (parts[done].length * msPerChar);
  const eased = progress < 0.8 ? progress : 1 - 0.2 * Math.exp(-(progress - 0.8) / 0.2);
  return length + eased * parts[done].length;
}

/** Characters of the first `count` parts, each followed by a space. */
function joinedLength(parts, count) {
  return parts.slice(0, count).reduce((sum, part) => sum + part.length + 1, 0);
}

export function describeTimeLeft(ms) {
  const seconds = ms / 1000;
  if (seconds < 8) return 'A few seconds left';
  if (seconds < 55) return `About ${Math.ceil(seconds / 10) * 10} seconds left`;
  const minutes = Math.round(seconds / 60);
  return `About ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} left`;
}

export function createCutting(disc) {
  const status = document.getElementById('cutting-status');
  const meta = document.getElementById('cutting-meta');
  const left = document.getElementById('cutting-left');
  const meter = document.getElementById('meter');
  const steps = [...document.querySelectorAll('#steps li')];
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let state;
  let text = '';
  let startedAt;
  let partStartedAt;
  let shown = 0;
  let shownAt;
  let frame = 0;

  function msPerChar() {
    return state.done ? (partStartedAt - startedAt) / joinedLength(state.parts, state.done) : FIRST_MS_PER_CHAR;
  }

  function engrave(now) {
    const goal = cutPosition(state, msPerChar(), reducedMotion.matches ? 0 : now - partStartedAt);
    shown = reducedMotion.matches ? goal : goal - (goal - shown) * Math.exp(-(now - shownAt) / SETTLE_MS);
    shownAt = now;
    disc.showCutting(text, shown);
  }

  function follow(now) {
    engrave(now);
    frame = requestAnimationFrame(follow);
  }

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
  }

  /** Keeps the drawing in step with the events that change what is being cut. */
  function track(event) {
    const now = performance.now();
    if (event.parts) {
      text = state.parts.join(' ');
      startedAt = partStartedAt = shownAt = now;
      shown = 0;
    } else if (event.chunk) {
      partStartedAt = now;
    } else {
      return;
    }
    if (reducedMotion.matches) engrave(now);
    else if (!frame) follow(now);
  }

  function renderMeter({ total, done, cutting }) {
    meter.setAttribute('aria-valuemax', total);
    meter.setAttribute('aria-valuenow', done);
    meter.setAttribute('aria-valuetext', `${done} of ${total}`);
    const single = total > MAX_METER_PARTS;
    const count = single ? 1 : total;
    if (meter.children.length !== count) {
      meter.replaceChildren(...Array.from({ length: count }, () => document.createElement('i')));
    }
    [...meter.children].forEach((bar, i) => {
      bar.className = single ? 'fill' : i < done ? 'done' : i === cutting ? 'now' : '';
      bar.style.width = single ? `${(done / total) * 100}%` : '';
    });
  }

  function render() {
    const view = describe(state);
    if (status.textContent !== view.status) status.textContent = view.status;
    meta.textContent = view.meta;
    renderMeter(view);
    for (const item of steps) {
      const step = view.steps.find(({ name }) => name === item.dataset.step);
      item.hidden = !step;
      item.className = step?.state ?? '';
    }
    const remaining = joinedLength(state.parts, view.total) - joinedLength(state.parts, view.done);
    left.textContent = view.cutting ? describeTimeLeft(remaining * msPerChar()) : '';
  }

  return {
    start(job) {
      stop();
      state = startCutting(job);
      render();
    },
    handle(event) {
      state = advance(state, event);
      track(event);
      render();
      if (event.done) stop();
    },
    stop,
  };
}
