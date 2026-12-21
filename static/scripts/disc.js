/**
 * Draws the record. The static shapes live in templates/index.html; this module
 * owns #disc-rings, #disc-spiral, #disc-text, the label texts, #disc-spin's
 * transform and #disc-arm.
 */
export function createDisc(svg) {
  return {
    setLabel({ name, detail, side }) {},

    /** Start screen: the whole text already cut, no arm. */
    showIdle(text) {},

    /** Conversion: parts before `current` are cut, `current` (0-based) is being cut. */
    showCutting(parts, current) {},

    /** Player: `word` is a { start, end } range into `text`, kept under the needle. */
    showPlaying(text, word) {},
  };
}
