/**
 * Maps playback time to text. gTTS gives no word timings, so the position inside
 * a part is estimated as proportional to its characters.
 *
 * Ranges are { start, end } character offsets into `text`, end exclusive.
 */
const SENTENCE_END = /[.!?]['"’”)]*$/;
const MAX_PHRASE_CHARS = 140;

export function createTimeline(track) {
  const parts = [];
  let text = '';
  for (const part of track.parts) {
    if (text) text += ' ';
    parts.push({ ...part, offset: text.length });
    text += part.text;
  }
  const words = Array.from(text.matchAll(/\S+/g), (m) => ({
    start: m.index,
    end: m.index + m[0].length,
  }));
  const phrases = groupPhrases(text, words);

  function charAt(seconds) {
    const part = parts.findLast((p) => p.start <= seconds) ?? parts[0];
    const progress = Math.min(Math.max((seconds - part.start) / part.duration, 0), 1);
    return part.offset + Math.min(Math.floor(progress * part.text.length), part.text.length - 1);
  }

  return {
    text,
    wordAt(seconds) {
      const char = charAt(seconds);
      return words.findLast((w) => w.start <= char) ?? words[0];
    },
    phraseAt(word) {
      return phrases.findLast((p) => p.start <= word.start) ?? phrases[0];
    },
  };
}

function groupPhrases(text, words) {
  const phrases = [];
  let start = null;
  for (const word of words) {
    start ??= word.start;
    const tooLong = word.end - start >= MAX_PHRASE_CHARS;
    if (tooLong || SENTENCE_END.test(text.slice(word.start, word.end))) {
      phrases.push({ start, end: word.end });
      start = null;
    }
  }
  if (start !== null) phrases.push({ start, end: words.at(-1).end });
  return phrases;
}
