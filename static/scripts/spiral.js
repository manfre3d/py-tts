/** Geometry of the record and choice of the text that fits on it. No DOM here. */
export const CENTER = 440;
export const OUTER_RADIUS = 420;
export const INNER_RADIUS = 160;
export const PITCH = 22;

const MAX_WINDOW_CHARS = 3000;
/** Letters vary in width along a text: the margin keeps its densest stretch on the spiral. */
const FILL = 0.93;

/** The arm: a fixed length around a fixed pivot, so its head travels on an arc like a real one. */
export const PIVOT = { x: 872, y: 8 };
export const ARM_LENGTH = 470;
const PIVOT_DISTANCE = Math.hypot(PIVOT.x - CENTER, PIVOT.y - CENTER);
const PIVOT_ANGLE = toDegrees(Math.atan2(PIVOT.y - CENTER, PIVOT.x - CENTER));

const STEPS_PER_TURN = 120;
const MAX_WORD_CHARS = 80;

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

/** How many characters of this average width fit on the spiral. */
export function windowChars(averageWidth) {
  const turns = (OUTER_RADIUS - INNER_RADIUS) / PITCH;
  const length = turns * Math.PI * (OUTER_RADIUS + INNER_RADIUS);
  return Math.min(Math.floor((length * FILL) / averageWidth), MAX_WINDOW_CHARS);
}

/**
 * The { start, end } slice of `text` to engrave around `position`, `size` characters
 * at most. Windows overlap by half and advance a page at a time, so the text stays
 * still in between.
 */
export function textWindow(text, position, size) {
  const lastStart = text.length - size;
  if (lastStart <= 0) return { start: 0, end: text.length };
  const pageChars = Math.floor(size / 2);
  const page = Math.max(Math.floor((position - size / 4) / pageChars), 0);
  const start = Math.min(page * pageChars, lastStart);
  return { start: nextWordStart(text, start), end: previousWordEnd(text, start + size) };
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

function toDegrees(radians) {
  return (radians * 180) / Math.PI;
}

/** The same angle between -180 and 180. */
export function wrapDegrees(angle) {
  return angle - 360 * Math.round(angle / 360);
}

/** Radius and angle of a point of the spiral. The angle keeps growing turn after turn. */
export function spiralPosition({ x, y }) {
  const radius = Math.hypot(x - CENTER, y - CENTER);
  const angle = toDegrees(Math.atan2(y - CENTER, x - CENTER));
  const estimate = ((OUTER_RADIUS - radius) / PITCH - 0.25) * 360;
  return { radius, angle: estimate + wrapDegrees(angle - estimate) };
}

/** Angle, seen from the center of the record, of the arm's head when it is at `radius`. */
export function needleAngle(radius) {
  const cosine = (PIVOT_DISTANCE ** 2 + radius ** 2 - ARM_LENGTH ** 2) / (2 * PIVOT_DISTANCE * radius);
  return PIVOT_ANGLE - toDegrees(Math.acos(cosine));
}

/** Direction of the arm, seen from its pivot, when its head is at `radius`. */
export function armAngle(radius) {
  const angle = (needleAngle(radius) * Math.PI) / 180;
  const x = CENTER + radius * Math.cos(angle) - PIVOT.x;
  const y = CENTER + radius * Math.sin(angle) - PIVOT.y;
  return (toDegrees(Math.atan2(y, x)) + 360) % 360;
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
