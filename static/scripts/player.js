import { createTimeline } from './timeline.js';

const ARROW_KEY_SECONDS = 5;
const HINT_SECONDS = 10;
const HAS_OWN_SPACE_KEY = 'button, a, input, select, textarea';
const ARROW_DIRECTION = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 };

export function formatTime(seconds) {
  const whole = Math.floor(seconds);
  const pad = (value) => String(value).padStart(2, '0');
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor(whole / 60) % 60;
  return hours ? `${hours}:${pad(minutes)}:${pad(whole % 60)}` : `${minutes}:${pad(whole % 60)}`;
}

export function formatWords(count) {
  return `${count.toLocaleString('en-US')} ${count === 1 ? 'word' : 'words'}`;
}

export function discLabel({ filename, accent, words, duration }) {
  return {
    name: filename,
    detail: `${accent}, ${formatWords(words)}`,
    side: duration ? `Side A, ${formatTime(duration)}` : 'Side A',
  };
}

export function mp3Name(filename) {
  return filename.replace(/\.[^.]+$/, '') + '.mp3';
}

/** How much of the recording has been heard, from the TimeRanges of `audio.played`. */
export function playedSeconds(ranges) {
  return Array.from({ length: ranges.length }, (_, i) => ranges.end(i) - ranges.start(i)).reduce((sum, part) => sum + part, 0);
}

export function createPlayer(disc, { onError }) {
  const byId = (id) => document.getElementById(id);
  const audio = byId('audio');
  const play = byId('play');
  const seek = byId('seek');
  const speedButtons = [...byId('speed').children];
  const reading = byId('reading');
  const [before, current, after] = ['before', 'word', 'after'].map((name) => reading.querySelector(`.reading-${name}`));

  let track;
  let timeline;
  let shownWord;
  let shownTime;
  let grabbed = false;
  // The audio still sends events after the record has been given back to another screen
  let closed = true;

  function render() {
    if (closed) return;
    const seconds = audio.ended ? track.duration : Math.min(audio.currentTime, track.duration);
    seek.value = seconds;
    const time = formatTime(seconds);
    if (time !== shownTime) {
      shownTime = time;
      byId('time-current').textContent = time;
      seek.setAttribute('aria-valuetext', `${time} of ${formatTime(track.duration)}`);
    }
    const word = timeline.wordAt(seconds);
    if (word !== shownWord) {
      shownWord = word;
      const phrase = timeline.phraseAt(word);
      before.textContent = timeline.text.slice(phrase.start, word.start);
      current.textContent = timeline.text.slice(word.start, word.end);
      after.textContent = timeline.text.slice(word.end, phrase.end);
    }
    disc.showPlaying(timeline.text, timeline.charAt(seconds), { lifted: audio.paused && !grabbed });
  }

  // timeupdate fires about 4 times a second, too few to follow single words
  function follow() {
    render();
    if (!audio.paused) requestAnimationFrame(follow);
  }

  function showPlayState() {
    play.classList.toggle('is-playing', !audio.paused);
    play.setAttribute('aria-label', audio.paused ? 'Play' : 'Pause');
    render();
  }

  function start() {
    // A failed load is reported by the error event, an interrupted one needs no message
    audio.play().catch(() => {});
  }

  function seekTo(seconds) {
    audio.currentTime = Math.min(Math.max(seconds, 0), track.duration);
    render();
  }

  function toggle() {
    if (audio.paused) start();
    else audio.pause();
  }

  play.addEventListener('click', toggle);
  addEventListener('keydown', (event) => {
    const listening = document.body.dataset.screen === 'result';
    if (event.key !== ' ' || !listening || event.target.closest(HAS_OWN_SPACE_KEY)) return;
    event.preventDefault();
    toggle();
  });
  for (const button of document.querySelectorAll('[data-skip]')) {
    button.addEventListener('click', () => seekTo(audio.currentTime + Number(button.dataset.skip)));
  }

  let resume = false;
  disc.listen({
    onGrab() {
      grabbed = true;
      resume = !audio.paused;
      audio.pause();
    },
    onTurn: (char) => seekTo(timeline.timeAt(char)),
    onRelease() {
      grabbed = false;
      if (resume) start();
      else render();
    },
    onPick(char) {
      seekTo(timeline.timeAt(char));
      start();
    },
  });

  audio.addEventListener('play', () => {
    showPlayState();
    follow();
  });
  audio.addEventListener('pause', showPlayState);
  for (const type of ['timeupdate', 'seeked', 'ended']) audio.addEventListener(type, render);
  audio.addEventListener('timeupdate', () => {
    if (playedSeconds(audio.played) >= HINT_SECONDS) disc.hideHint();
  });
  audio.addEventListener('error', () => {
    showPlayState();
    onError('The recording could not be loaded. Reload the page, or convert the file again.');
  });

  seek.addEventListener('input', () => seekTo(seek.valueAsNumber));
  seek.addEventListener('keydown', (event) => {
    const direction = ARROW_DIRECTION[event.key];
    if (!direction) return;
    event.preventDefault();
    seekTo(audio.currentTime + direction * ARROW_KEY_SECONDS);
  });

  for (const button of speedButtons) {
    button.addEventListener('click', () => {
      // Loading a source resets playbackRate to defaultPlaybackRate
      audio.defaultPlaybackRate = audio.playbackRate = Number(button.dataset.rate);
      for (const other of speedButtons) other.setAttribute('aria-pressed', String(other === button));
    });
  }

  return {
    load(newTrack) {
      track = newTrack;
      closed = false;
      timeline = createTimeline(track);
      shownWord = shownTime = undefined;
      audio.src = track.audio_url;
      seek.max = track.duration;
      byId('track-title').textContent = track.title;
      byId('time-total').textContent = formatTime(track.duration);
      const download = byId('download');
      download.href = track.audio_url;
      download.download = mp3Name(track.filename);
      disc.setLabel(discLabel(track));
      render();
    },
    play: start,
    close() {
      closed = true;
      audio.pause();
    },
  };
}
