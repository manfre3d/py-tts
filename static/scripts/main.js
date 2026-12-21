import { createDisc } from './disc.js';

const track = JSON.parse(document.getElementById('track-data').textContent);
const disc = createDisc(document.getElementById('disc'));

disc.showIdle(track.parts.map((part) => part.text).join(' '));
