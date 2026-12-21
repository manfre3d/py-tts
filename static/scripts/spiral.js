/** Geometry of the record and choice of the text that fits on it. No DOM here. */
export const CENTER = 440;
export const OUTER_RADIUS = 420;
export const INNER_RADIUS = 160;
export const PITCH = 22;

/** Fits on the spiral even when every character is one em wide. */
export const WINDOW_CHARS = 1400;
const PAGE_CHARS = WINDOW_CHARS / 2;
const PAGE_MARGIN = WINDOW_CHARS / 4;

const STEPS_PER_TURN = 120;
const MAX_WORD_CHARS = 80;
const SAME_ANGLE = 0.5;

/** Archimedean spiral, clockwise and inwards from the top of the record. */
export function spiralPoint(turns) {
  const radius = OUTER_RADIUS - PITCH * turns;
  const angle = (turns - 0.25) * 2 * Math.PI;
  return { x: CENTER + radius * Math.cos(angle), y: CENTER + radius * Math.sin(angle) };
}

export function spiralPath() {
  const turns = (OUTER_RADIUS - INNER_RADIUS) / PITCH;
  const steps = Math.ceil(turns * STEPS_PER_TURN);
  const points = Array.from({ length: steps + 1 }, (_, i) => {
    const { x, y } = spiralPoint((i / steps) * turns);
    return `${x.toFixed(2)} ${y.toFixed(2)}`;
  });
  return `M${points.join('L')}`;
}

/**
 * The { start, end } slice of `text` to engrave around `position`. Windows overlap
 * by half and advance a page at a time, so the text stays still in between.
 */
export function textWindow(text, position) {
  const lastStart = text.length - WINDOW_CHARS;
  if (lastStart <= 0) return { start: 0, end: text.length };
  const page = Math.max(Math.floor((position - PAGE_MARGIN) / PAGE_CHARS), 0);
  const start = Math.min(page * PAGE_CHARS, lastStart);
  return { start: nextWordStart(text, start), end: previousWordEnd(text, start + WINDOW_CHARS) };
}

function nextWordStart(text, index) {
  if (index === 0 || /\s/.test(text[index - 1])) return index;
  const space = text.slice(index, index + MAX_WORD_CHARS).search(/\s/);
  return space < 0 ? index : index + space + 1;
}

function previousWordEnd(text, index) {
  if (index === text.length || /\s/.test(text[index])) return index;
  const from = index - MAX_WORD_CHARS;
  const space = text.slice(from, index).search(/\s\S*$/);
  return space < 0 ? index : from + space;
}

/**
 * Degrees to reach `target` from `current` turning only counterclockwise, the way
 * the text is read under a fixed needle.
 */
export function nextRotation(current, target) {
  const turn = (((current - target) % 360) + 360) % 360;
  return turn > 360 - SAME_ANGLE ? current + (360 - turn) : current - turn;
}

/** Longest version of `value` accepted by `fits`, ending with an ellipsis if cut. */
export function truncate(value, fits) {
  if (fits(value)) return value;
  const chars = Array.from(value);
  const cut = (count) => `${chars.slice(0, count).join('').trimEnd()}…`;
  let low = 0;
  let high = chars.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (fits(cut(middle))) low = middle;
    else high = middle - 1;
  }
  return cut(low);
}
