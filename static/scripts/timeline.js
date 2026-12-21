/**
 * Maps playback time to text. gTTS gives no word timings, so the position inside
 * a part is estimated as proportional to its characters.
 *
 * Ranges are { start, end } character offsets into `text`, end exclusive.
 */
const SENTENCE_END = /[.!?]['"’”)]*$/;
const CLAUSE_END = /[,;:]['"’”)]*$/;
const MAX_PHRASE_CHARS = 90;
const MIN_CLAUSE_CHARS = 45;

/** Index of the last item whose `key` is not after `value`, 0 when there is none. */
export function lastAtOrBefore(items, value, key = 'start') {
  let low = 0;
  let high = items.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (items[middle][key] <= value) low = middle;
    else high = middle - 1;
  }
  return low;
}

export function wordsOf(text) {
  return Array.from(text.matchAll(/\S+/g), (m) => ({ start: m.index, end: m.index + m[0].length }));
}

export function createTimeline(track) {
  const parts = [];
  let text = '';
  for (const part of track.parts) {
    if (text) text += ' ';
    parts.push({ ...part, offset: text.length });
    text += part.text;
  }
  const words = wordsOf(text);
  const phrases = groupPhrases(text, words);

  /** Position in the text, as a fractional character. */
  function charAt(seconds) {
    const part = parts[lastAtOrBefore(parts, seconds)];
    const progress = Math.min(Math.max((seconds - part.start) / part.duration, 0), 1);
    return part.offset + progress * part.text.length;
  }

  return {
    text,
    charAt,
    timeAt(char) {
      const part = parts[lastAtOrBefore(parts, char, 'offset')];
      const progress = Math.min(Math.max((char - part.offset) / part.text.length, 0), 1);
      return part.start + progress * part.duration;
    },
    wordAt: (seconds) => words[lastAtOrBefore(words, charAt(seconds))],
    phraseAt: (word) => phrases[lastAtOrBefore(phrases, word.start)],
  };
}

function groupPhrases(text, words) {
  const phrases = [];
  let start = null;
  for (const word of words) {
    start ??= word.start;
    const length = word.end - start;
    const shown = text.slice(word.start, word.end);
    const pause = length >= MIN_CLAUSE_CHARS && CLAUSE_END.test(shown);
    if (pause || length >= MAX_PHRASE_CHARS || SENTENCE_END.test(shown)) {
      phrases.push({ start, end: word.end });
      start = null;
    }
  }
  if (start !== null) phrases.push({ start, end: words.at(-1).end });
  return phrases;
}
