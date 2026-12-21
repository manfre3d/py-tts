import { createCutting } from './cutting.js';
import { createDisc } from './disc.js';
import { createPlayer, discLabel, formatTime } from './player.js';
import { createUpload } from './upload.js';

const SAMPLE_PATH = '/sample';

const { body } = document;
const pageTrack = JSON.parse(document.getElementById('track-data').textContent);
const disc = createDisc(document.getElementById('disc'));
const notice = document.getElementById('notice');

// The sample can open over the home page, in the start or processing state, which goes on
// underneath: its notice and its drawing are kept, and shown when the visitor comes back.
let homeScreen = body.dataset.screen;
let homeNotice = null;
const onHome = () => location.pathname !== SAMPLE_PATH;
const loadedOnHome = onHome();
// Everywhere but on the visitor's own recording, the track of the page is the sample
const isOwnRecording = loadedOnHome && homeScreen === 'result';
let ownTrack = isOwnRecording ? pageTrack : null;

// The label and the text last asked for by the home page, drawn only while it is on screen
const homeDrawing = {};
const homeDisc = {
  setLabel(label) {
    homeDrawing.label = () => disc.setLabel(label);
    if (onHome()) disc.setLabel(label);
  },
  showIdle(text) {
    homeDrawing.text = () => disc.showIdle(text);
    if (onHome()) disc.showIdle(text);
  },
  showCutting(text, char) {
    homeDrawing.text = () => disc.showCutting(text, char);
    if (onHome()) disc.showCutting(text, char);
  },
  changeRecord(label, text) {
    homeDrawing.label = () => disc.setLabel(label);
    homeDrawing.text = () => disc.showIdle(text);
    if (onHome()) disc.changeRecord(label, text);
  },
};

const sampleText = () => pageTrack.parts.map((part) => part.text).join(' ');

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

function showOwnRecording() {
  showNotice(homeNotice);
  player.load(ownTrack);
  show('result');
}

async function openRecord() {
  const response = await fetch('/track').catch(() => null);
  if (!response?.ok) {
    if (onHome()) location.assign('/');
    return;
  }
  ownTrack = await response.json();
  homeScreen = 'result';
  if (onHome()) showOwnRecording();
}

function showHome() {
  player.close();
  if (ownTrack) {
    showOwnRecording();
    return;
  }
  homeDrawing.label();
  homeDrawing.text();
  show(homeScreen);
  showNotice(homeNotice);
}

function showSample() {
  showNotice(null);
  player.load(pageTrack);
  show('result');
}

const player = createPlayer(disc, { onError: (message) => showNotice({ message }) });
const cutting = createCutting(homeDisc);

createUpload(homeDisc, {
  onSelect: () => setHomeNotice(null),
  onClear: () => homeDisc.changeRecord(discLabel(pageTrack), sampleText()),
  onStart(job) {
    setHomeNotice(null);
    cutting.start(job);
    setHomeScreen('processing');
  },
  onEvent: cutting.handle,
  onDone: openRecord,
  onError(error) {
    cutting.stop();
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

if (isOwnRecording) {
  player.load(ownTrack);
} else {
  document.getElementById('sample-meta').textContent = `${pageTrack.title}, ${formatTime(pageTrack.duration)}`;
  homeDisc.setLabel(discLabel(pageTrack));
  homeDisc.showIdle(sampleText());
  if (loadedOnHome) {
    disc.arrive();
  } else {
    homeScreen = 'start';
    player.load(pageTrack);
  }
}
