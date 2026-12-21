import { createCutting } from './cutting.js';
import { createDisc } from './disc.js';
import { createPlayer, discLabel, formatTime } from './player.js';
import { createUpload } from './upload.js';

const SAMPLE_PATH = '/sample';

const { body } = document;
const track = JSON.parse(document.getElementById('track-data').textContent);
const disc = createDisc(document.getElementById('disc'));
const notice = document.getElementById('notice');

// The sample can open over the home page, in the start or processing state, which goes on
// underneath: its notice and its drawing are kept, and shown when the visitor comes back.
let homeScreen = body.dataset.screen;
let homeNotice = null;
let recordReady = false;
const homeDrawing = {};
const onHome = () => location.pathname !== SAMPLE_PATH;
const loadedOnHome = onHome();

const homeDisc = Object.fromEntries(
  ['setLabel', 'showIdle', 'showCutting'].map((method) => [method, (...args) => {
    homeDrawing[method === 'setLabel' ? 'label' : 'text'] = () => disc[method](...args);
    if (onHome()) disc[method](...args);
  }]),
);

function drawSample() {
  homeDisc.setLabel(discLabel(track));
  homeDisc.showIdle(track.parts.map((part) => part.text).join(' '));
}

const HEADINGS = { start: '.screen-start h1', processing: '#cutting-status', result: '#track-title' };

function show(screen) {
  body.dataset.screen = screen;
  const heading = document.querySelector(HEADINGS[screen]);
  heading.tabIndex = -1;
  heading.focus();
}

function showNotice(content) {
  notice.hidden = !content;
  if (!content) return;
  document.getElementById('notice-text').textContent = content.message;
  document.getElementById('notice-sample').hidden = content.code !== 'busy';
  notice.scrollIntoView({ block: 'nearest' });
}

function setHomeNotice(content) {
  homeNotice = content;
  if (onHome()) showNotice(content);
}

function setHomeScreen(screen) {
  homeScreen = screen;
  if (onHome()) show(screen);
}

function openRecord() {
  recordReady = true;
  if (onHome()) location.assign('/');
}

function showHome() {
  player.pause();
  if (recordReady) {
    openRecord();
    return;
  }
  homeDrawing.label();
  homeDrawing.text();
  show(homeScreen);
  showNotice(homeNotice);
}

function showSample() {
  showNotice(null);
  player.load(track);
  show('result');
}

const player = createPlayer(disc, { onError: (message) => showNotice({ message }) });
const cutting = createCutting(homeDisc);

createUpload(homeDisc, {
  onSelect: () => setHomeNotice(null),
  onClear: drawSample,
  onStart(job) {
    setHomeNotice(null);
    cutting.start(job);
    setHomeScreen('processing');
  },
  onEvent: cutting.handle,
  onDone: openRecord,
  onError(error) {
    if (homeScreen === 'processing') setHomeScreen('start');
    setHomeNotice(error);
  },
});

for (const link of document.querySelectorAll('[data-play-sample]')) {
  link.addEventListener('click', (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    homeNotice = null;
    history.pushState(null, '', SAMPLE_PATH);
    showSample();
    player.play();
  });
}

addEventListener('popstate', () => (onHome() ? showHome() : showSample()));

document.getElementById('reset').addEventListener('click', async () => {
  // On the sample, a reset would delete the visitor's own recording
  if (!onHome()) {
    if (loadedOnHome) history.back();
    else location.assign('/');
    return;
  }
  try {
    const response = await fetch('/reset', { method: 'POST' });
    if (!response.ok) throw new Error(response.statusText);
    location.assign('/');
  } catch {
    showNotice({ message: 'The page could not be reset. Check your network and try again.' });
  }
});

// Everywhere but on the visitor's own recording, the track of the page is the sample
if (loadedOnHome && homeScreen === 'result') {
  player.load(track);
} else {
  document.getElementById('sample-meta').textContent = `${track.title}, ${formatTime(track.duration)}`;
  drawSample();
  if (!loadedOnHome) {
    homeScreen = 'start';
    player.load(track);
  }
}
