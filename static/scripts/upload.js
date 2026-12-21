import { discLabel, formatWords } from './player.js';

const EXTENSIONS = /\.(pdf|docx|txt)$/i;
const MAX_BYTES = 16 * 1024 * 1024;

export const TOO_LARGE = 'This file is too large. The limit is 16 MB.';
export const BUSY = 'The voice service is busy. Try again in a minute, or play the sample.';
export const LOST = 'The connection was lost. Check your network and try again.';
const UNEXPECTED = 'The server did not answer as expected. Try again in a minute.';

/** A failure whose message can be shown as is. */
class FlowError extends Error {
  constructor(message, code = 'failed') {
    super(message);
    this.code = code;
  }
}

export function checkFile({ name, size }) {
  if (!EXTENSIONS.test(name)) return 'This file type is not supported. Choose a PDF, DOCX or TXT file.';
  return size > MAX_BYTES ? TOO_LARGE : null;
}

export async function readReply(response) {
  if (response.status === 413) throw new FlowError(TOO_LARGE);
  const data = await response.json().catch(() => null);
  if (!data) throw new FlowError(UNEXPECTED);
  if (!response.ok) throw new FlowError(data.message ?? UNEXPECTED);
  return data;
}

async function post(url, fields, signal) {
  const body = new FormData();
  for (const [name, value] of Object.entries(fields)) body.append(name, value);
  const response = await fetch(url, { method: 'POST', body, signal }).catch(() => {
    throw new FlowError(LOST);
  });
  return readReply(response);
}

/** Wraps an async task: a new call aborts the previous one, which then resolves to null. */
export function latestOnly(task) {
  let controller;
  return async (...args) => {
    controller?.abort();
    controller = new AbortController();
    const { signal } = controller;
    try {
      const value = await task(...args, signal);
      return signal.aborted ? null : { value };
    } catch (error) {
      if (signal.aborted) return null;
      throw error;
    }
  };
}

export function followJob(jobId, onEvent, Source = EventSource) {
  return new Promise((resolve, reject) => {
    const source = new Source(`/progress/${jobId}`);
    source.onmessage = ({ data }) => {
      const event = JSON.parse(data);
      if (event.error) {
        source.close();
        reject(new FlowError(event.code === 'busy' ? BUSY : event.error, event.code));
        return;
      }
      onEvent(event);
      if (event.done) {
        source.close();
        resolve();
      }
    };
    // The server drops the job with the connection, so a reconnection would find nothing
    source.onerror = () => {
      source.close();
      reject(new FlowError(LOST));
    };
  });
}

/**
 * `disc` shows the chosen file. Callbacks: onSelect() when a new file is taken,
 * onClear() when it turns out to be unreadable, onStart(job), onEvent(event), onDone() for the
 * conversion, onError(error) for all failures.
 */
export function createUpload(disc, { onSelect, onClear, onStart, onEvent, onDone, onError }) {
  const byId = (id) => document.getElementById(id);
  const input = byId('file-input');
  const dropZone = byId('drop-zone');
  const fileName = byId('file-name');
  const fileMeta = byId('file-meta');
  const fileLabel = byId('file-label');
  const voice = byId('voice');
  const convert = byId('convert');
  const empty = { name: fileName.textContent, meta: fileMeta.textContent, label: fileLabel.textContent };

  let selected = null;
  const preview = latestOnly((file, signal) => post('/preview', { doc_pdf: file }, signal));

  function showFile(name, meta) {
    fileName.textContent = name;
    fileMeta.textContent = meta;
    fileLabel.textContent = selected ? 'Change file' : empty.label;
    convert.hidden = !selected;
    document.body.toggleAttribute('data-file-chosen', Boolean(selected));
  }

  const label = () => discLabel({ ...selected, accent: voice.value });

  async function select(file) {
    const problem = checkFile(file);
    if (problem) {
      onError(new FlowError(problem));
      return;
    }
    onSelect();
    selected = null;
    showFile(file.name, 'Reading your file');
    try {
      const reply = await preview(file);
      if (!reply) return;
      const { parts, word_count: words } = reply.value;
      selected = { file, filename: file.name, words, parts };
      showFile(file.name, formatWords(words));
      disc.changeRecord(label(), parts.join(' '));
    } catch (error) {
      showFile(empty.name, empty.meta);
      onClear();
      onError(error);
    }
  }

  // Without this, choosing the same file again after a failure fires no change event
  input.addEventListener('click', () => {
    input.value = '';
  });
  input.addEventListener('change', () => {
    if (input.files.length) select(input.files[0]);
  });

  // A file dropped beside the zone would otherwise replace the page
  for (const type of ['dragover', 'drop']) addEventListener(type, (event) => event.preventDefault());
  dropZone.addEventListener('dragover', () => dropZone.classList.add('is-over'));
  dropZone.addEventListener('dragleave', (event) => {
    if (!dropZone.contains(event.relatedTarget)) dropZone.classList.remove('is-over');
  });
  dropZone.addEventListener('drop', (event) => {
    dropZone.classList.remove('is-over');
    if (event.dataTransfer.files.length) select(event.dataTransfer.files[0]);
  });

  voice.addEventListener('change', () => {
    if (selected) disc.setLabel(label());
  });

  byId('upload-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!selected) return;
    const { file, filename, words, parts } = selected;
    const cleanup = byId('use-ai-cleanup')?.checked ?? false;
    onStart({ filename, words, parts, cleanup });
    try {
      const { job_id: jobId } = await post('/upload', { doc_pdf: file, voice: voice.value, use_ai_cleanup: cleanup });
      await followJob(jobId, onEvent);
      onDone();
    } catch (error) {
      disc.showIdle(parts.join(' '));
      onError(error);
    }
  });
}
