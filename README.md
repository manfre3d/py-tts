# Viva Voce

**Viva Voce** (repository `py-tts`) turns PDF, DOCX, and TXT documents into MP3 audio you can listen to, using text-to-speech. Built with Flask.

<p align="center">
    <img src="static/assets/preview.png" alt="Viva Voce app preview">
</p>

## Features

- **The document as a record**: the text is engraved on a spiral and turns under the needle, word by word, while the MP3 plays
- **A record you can touch**: click a word to hear it from there, or turn the record to move back and forth; an arrow on the record says so at first
- **Sample without keys or network**: `/sample` opens a recording that ships with the repo
- **Real-time progress** via Server-Sent Events: the needle cuts the text word by word, with the time left
- **Three English accents**: British, American, Australian
- **AI text cleanup** (optional): GPT-4o-mini removes headers, page numbers, and PDF extraction artifacts before conversion
- **Native audio player** with seek, 10-second skips, space bar, 0.75× to 2× speed, and MP3 download
- **PDF, DOCX and TXT** files, up to 16 MB
- **REST API**: `POST /api/convert` returns an MP3
- No front-end framework, build step or CDN: native ES modules and self-hosted fonts

### About the voices

TTS is provided by [gTTS](https://github.com/pndurette/gTTS) (Google Translate's speech endpoint), which
exposes regional accents rather than distinct speakers. All output is English (`lang='en'`).

| Accent | gTTS `tld` | Older names the API still accepts |
|---|---|---|
| American English | `com` | Matthew, Joanna, Joey |
| British English | `co.uk` | Amy, Brian, Emma |
| Australian English | `com.au` | Russell, Nicole |

### About the highlighted word

gTTS returns no word timings. The current word is estimated from the position inside the current part, in
proportion to its characters, so it can run slightly ahead of or behind the voice. The duration of each part
is known, so the error does not build up over the document.

### Where the text goes

gTTS sends the whole text of a document to Google Translate, through an undocumented endpoint and with no data
processing agreement. AI cleanup, off unless the visitor asks for it, sends the text to OpenAI. The page says so before
a file is chosen, and `/privacy` gives the details: if you run your own copy, replace the contact there.

## Getting Started

### Prerequisites

- Python 3.9+ (developed against 3.9.6; Flask 3.0 requires 3.8+)
- An `OPENAI_API_KEY` if you want AI text cleanup (optional)
- Network access at runtime — gTTS calls a remote Google endpoint for every chunk

### Installation

```bash
git clone https://github.com/yourusername/py-tts.git
cd py-tts
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
```

### Environment variables

Create a `.env` file in the project root:

| Variable | Required | Description |
|---|---|---|
| `SECRET_KEY` | Yes (prod) | Flask session secret key. If unset, the app warns and uses a random key, so sessions end when the server restarts |
| `OPENAI_API_KEY` | No | Enables AI text cleanup via GPT-4o-mini |

### Running the app

```bash
python server.py
```

Visit `http://127.0.0.1:5000` in your browser.

For production, run under a WSGI server with a **single worker** (see [Limitations](#limitations)):

```bash
gunicorn --workers 1 --threads 8 --timeout 300 server:app
```

### Running tests

```bash
pytest
node --test tests_js/*.test.js
```

The JavaScript tests use the Node test runner and need no packages.

### Regenerating the sample

```bash
python tools/make_sample.py
```

It rewrites `static/samples/alice/` and calls gTTS, plus OpenAI if `OPENAI_API_KEY` is set.

## API Reference

A full reference is available at `/api-docs`. Quick overview:

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/voices` | List available accents |
| `GET` | `/api/status` | Whether AI cleanup is configured (`OPENAI_API_KEY` present) |
| `POST` | `/api/convert` | Synchronous conversion — accepts `file` + optional `voice`, returns `audio/mpeg` |

```bash
# List available voices
curl http://localhost:5000/api/voices

# Convert a PDF to MP3
curl -X POST http://localhost:5000/api/convert \
  -F "file=@document.pdf" \
  -F "voice=British English" \
  --output audio.mp3
```

`/api/convert` is synchronous and does **not** run AI cleanup — that is a web-UI-only option.

## Architecture

```
server.py                    Flask routes: /, /sample, /track, /recordings/<id>.mp3, /privacy, /upload, /preview, /progress/<id> (SSE), /reset, /api/*, /api-docs
utility.py                   Text extraction (PDF/DOCX/TXT), splitting, accents, gTTS pipeline
recordings.py                Where recordings live and when they are deleted
track.py                     Track metadata: title, accent, words, and the start and duration of each part
jobs.py                      In-process job registry (uuid → queue.Queue)
ai_cleanup.py                OpenAI GPT-4o-mini text normalizer, falls back to the raw text
tools/make_sample.py         Generates static/samples/alice/
templates/                   base.html (layout), index.html (start, processing and result screens), api_docs.html
static/styles/               style.css (fonts, tokens, shared parts), app.css, docs.css
static/scripts/main.js       Wires the screens, browser history and notices
static/scripts/upload.js     File selection, upload and SSE client
static/scripts/cutting.js    Conversion progress, pace of the needle and time left
static/scripts/player.js     Player on a native <audio> element
static/scripts/timeline.js   Playback time ↔ position in the text, current word and phrase
static/scripts/disc.js       Draws and turns the record, moves the arm, follows the hand; spiral.js holds the geometry
```

The upload flow:
1. `POST /upload` — extracts text synchronously, starts a background thread, returns `{job_id}` in HTTP 202
2. `GET /progress/<job_id>` — SSE stream; the client receives `{status: "cleaning"}` when AI cleanup runs, `{parts}` with the text about to be recorded, a `{chunk, total}` event for each finished part, then `{done: true}`. A failure sends `{error, code}`, where `code` is `busy` when gTTS throttles
3. On `done`, the browser reads the new recording from `GET /track` and opens the player without reloading

Text is split into parts of up to 500 characters (`textwrap.wrap`); each part becomes one gTTS request, and the
results are concatenated byte-wise into the final MP3. Conversion time scales linearly with the number of parts.

The record holds up to 3,000 characters, depending on how wide they are. Longer documents show the stretch of text around the current word.

Uploads are written to a private temporary directory and deleted right after extraction. Generated audio and its
metadata live in `recordings/`, outside the static files, and only the session that made them can open them. They are
deleted on reset, when the same visitor converts another file, and in any case 2 hours plus their playing time after
they were made.

## Limitations

- **Single worker only.** The job registry (`jobs.py`) is a module-level dict and the conversion runs in a
  thread of the serving process. With multiple gunicorn workers, `/progress/<job_id>` may hit a worker that
  does not own the job and return 404.
- **Ephemeral audio storage.** MP3s are written to the local filesystem; on platforms with ephemeral disks
  they vanish on restart.
- **A lost progress stream cannot be resumed.** The conversion goes on in the server, but the page reports an
  error and the visitor has to start again.
- **SSE timeout.** The progress stream gives up after 300 s without an event and emits
  `{"error": "Processing timed out", "code": "failed"}`.
- **No authentication or rate limiting** on the API. gTTS itself is subject to Google's throttling; the page then offers the sample.

## Deployment

The app is deployed on [Render](https://py-tts.onrender.com). No `Procfile` is committed — the start command
is configured in the Render service settings (`gunicorn server:app`); use `--workers 1` for the reasons above.

## License

MIT
