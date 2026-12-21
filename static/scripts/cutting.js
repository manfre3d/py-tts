import { formatWords } from './player.js';
import { truncate } from './spiral.js';

const MAX_METER_PARTS = 40;
const MAX_NAME_CHARS = 48;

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

export function createCutting(disc) {
  const status = document.getElementById('cutting-status');
  const meta = document.getElementById('cutting-meta');
  const meter = document.getElementById('meter');
  const steps = [...document.querySelectorAll('#steps li')];
  let state;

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
    if (view.cutting !== null) disc.showCutting(state.parts, view.cutting);
  }

  return {
    start(job) {
      state = startCutting(job);
      render();
    },
    handle(event) {
      state = advance(state, event);
      render();
    },
  };
}
