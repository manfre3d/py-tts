# py-tts — PDF to Speech

**py-tts** converts PDF, DOCX, and TXT documents to MP3 audio using text-to-speech. Built with Flask.

<p align="center">
    <img src="static/assets/preview.png" alt="py-tts app preview">
</p>

## Features

- **Drag-and-drop upload** with instant text preview (first 500 characters) and word count
- **Real-time progress** via Server-Sent Events — chunk-by-chunk updates while audio is generated
- **Eight voice presets** — Matthew, Joanna, Amy, Brian, Emma, Russell, Nicole, Joey
- **AI text cleanup** (optional) — GPT-4o-mini removes headers, page numbers, and PDF extraction artifacts before conversion
- **WaveSurfer.js waveform player** with click-to-seek, play/pause, and 0.75×–2× playback speed
- **Animated bear mascot** — lip-sync driven by the decoded audio peaks during playback
- **Multi-format support** — PDF, DOCX, and TXT files, up to 16 MB
- **REST API** — `POST /api/convert` returns raw MP3 for programmatic access
- Download generated MP3
- Responsive Bootstrap 5 design

### About the voices

TTS is provided by [gTTS](https://github.com/pndurette/gTTS) (Google Translate's speech endpoint), which
exposes regional accents rather than distinct speakers. The eight voice names in the UI map to three
English accents via the gTTS `tld` parameter (see `_VOICE_TLD` in `utility.py`):

| Voice | Accent | gTTS `tld` |
|---|---|---|
| Matthew, Joanna, Joey | US English | `com` |
| Amy, Brian, Emma | UK English | `co.uk` |
| Russell, Nicole | Australian English | `com.au` |

All output is English (`lang='en'`). Voices sharing an accent produce identical audio.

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
| `SECRET_KEY` | Yes (prod) | Flask session secret key. If unset, the app warns and falls back to an insecure dev key |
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
```

25 tests covering routes, SSE progress streaming, and AI cleanup fallbacks.

## API Reference

A full interactive reference is available at `/api-docs`. Quick overview:

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/voices` | List available voice names |
| `GET` | `/api/status` | Whether AI cleanup is configured (`OPENAI_API_KEY` present) |
| `POST` | `/api/convert` | Synchronous conversion — accepts `file` + optional `voice`, returns `audio/mpeg` |

```bash
# List available voices
curl http://localhost:5000/api/voices

# Convert a PDF to MP3
curl -X POST http://localhost:5000/api/convert \
  -F "file=@document.pdf" \
  -F "voice=Joanna" \
  --output audio.mp3
```

`/api/convert` is synchronous and does **not** run AI cleanup — that is a web-UI-only option.

## Architecture

```
server.py              Flask routes: /, /upload, /progress/<id> (SSE), /preview, /reset, /api/*, /api-docs
utility.py             Text extraction (PDF/DOCX/TXT), chunking, gTTS pipeline with progress callbacks
jobs.py                In-process job registry (uuid → queue.Queue) — no Redis needed
ai_cleanup.py          OpenAI GPT-4o-mini text normalizer with graceful fallback to raw text
templates/base.html    Layout, CDN assets (Bootstrap 5, WaveSurfer 7, Poppins)
templates/index.html   Upload form, player, and the inline SVG bear mascot
templates/api_docs.html  Rendered API reference
static/scripts/script.js  MojiEyes / MojiMouth animation classes, upload + SSE client, WaveSurfer wiring
```

The upload flow:
1. `POST /upload` — extracts text synchronously, starts a background thread, returns `{job_id}` in HTTP 202
2. `GET /progress/<job_id>` — SSE stream; the client receives `{status: "cleaning"}` when AI cleanup runs, then `{chunk, total}` events during conversion, then `{done: true}`
3. On `done`, the browser redirects to `/` where the WaveSurfer player renders the generated MP3

Text is split into ~500-character chunks (`textwrap.wrap`); each chunk becomes one gTTS request written to a
temp file, and the chunks are concatenated byte-wise into the final MP3. Conversion time scales linearly with
chunk count.

Uploads are written to `/tmp/uploads` and deleted immediately after extraction. Generated audio lives at
`static/assets/<job_id>.mp3` and is deleted when the user resets.

## Limitations

- **Single worker only.** The job registry (`jobs.py`) is a module-level dict and the conversion runs in a
  thread of the serving process. With multiple gunicorn workers, `/progress/<job_id>` may hit a worker that
  does not own the job and return 404.
- **Ephemeral audio storage.** MP3s are written to the local filesystem; on platforms with ephemeral disks
  they vanish on restart. Files are only cleaned up on explicit reset — abandoned sessions leave orphans.
- **SSE timeout.** The progress stream gives up after 300 s without an event and emits
  `{"error": "Processing timed out"}`.
- **No authentication or rate limiting** on the API. gTTS itself is subject to Google's throttling.

## Deployment

The app is deployed on [Render](https://py-tts.onrender.com). No `Procfile` is committed — the start command
is configured in the Render service settings (`gunicorn server:app`); use `--workers 1` for the reasons above.

## License

MIT
