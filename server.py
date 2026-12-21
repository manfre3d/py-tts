from flask import (
    Flask, abort, render_template, request, session,
    jsonify, url_for, Response, stream_with_context, send_file,
)
from utility import (
    ConversionError, VoiceServiceBusy, text_to_speech, extract_text,
    split_text, resolve_accent, SUPPORTED_VOICES, DEFAULT_VOICE,
)
from track import build_track, save_track, load_track
from jobs import create_job, push, get_queue, cleanup
import ai_cleanup
import recordings
import io
import os
import json
import secrets
import threading
import tempfile
from dotenv import load_dotenv

load_dotenv()

ALLOWED_EXTENSIONS = {'pdf', 'txt', 'docx'}
SAMPLE_TRACK = 'static/samples/alice/alice.json'
SAMPLE_AUDIO = 'samples/alice/alice.mp3'
QUEUE_SECONDS = 5 * 60

app = Flask(__name__)
app.config['MAX_CONTENT_LENGTH'] = 16 * 1024 * 1024

app.secret_key = os.getenv("SECRET_KEY")
if not app.secret_key:
    import warnings
    warnings.warn("SECRET_KEY not set; using a random key, so sessions end when the server restarts")
    app.secret_key = secrets.token_hex(32)

app.config.update(
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=bool(os.getenv("RENDER")),
)

recordings.start_sweeper()


def allowed_file(filename):
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS


def read_upload(file_doc):
    ext = file_doc.filename.rsplit('.', 1)[1].lower()
    with tempfile.TemporaryDirectory() as tmp_dir:
        path = os.path.join(tmp_dir, f"upload.{ext}")
        file_doc.save(path)
        try:
            text = extract_text(path).strip()
        except Exception as e:
            app.logger.exception("Text extraction failed")
            raise ConversionError("This file could not be read. Try another one.") from e
    if not text:
        raise ConversionError("There is no readable text in this file.")
    return text


def delete_session_recording():
    job_id = session.get("job_id")
    if job_id:
        recordings.delete(job_id)


def load_session_track():
    job_id = session.get("job_id")
    if not job_id or not os.path.isfile(recordings.track_path(job_id)):
        return None
    track = load_track(recordings.track_path(job_id))
    track["audio_url"] = url_for('recording', job_id=job_id)
    return track


def load_sample_track():
    track = load_track(SAMPLE_TRACK)
    track["audio_url"] = url_for('static', filename=SAMPLE_AUDIO)
    return track


def render_app(screen, track):
    return render_template(
        "index.html",
        screen=screen,
        track=track,
        voices=SUPPORTED_VOICES,
        ai_available=ai_cleanup.is_available(),
    )


def _conversion_worker(job_id, text, filename, accent, use_ai):
    try:
        if use_ai:
            push(job_id, {"status": "cleaning"})
            text = ai_cleanup.clean_text(text)
        push(job_id, {"parts": split_text(text)})

        def on_progress(i, n):
            push(job_id, {"chunk": i, "total": n})

        os.makedirs(recordings.RECORDINGS_DIR, exist_ok=True)
        parts = text_to_speech(text, accent, recordings.audio_path(job_id), on_progress)
        save_track(build_track(filename, filename, accent, parts), recordings.track_path(job_id))
        push(job_id, {"done": True})
    except VoiceServiceBusy as e:
        push(job_id, {"error": str(e), "code": "busy"})
    except ConversionError as e:
        push(job_id, {"error": str(e), "code": "failed"})
    except Exception:
        app.logger.exception("Conversion failed")
        push(job_id, {"error": "The conversion failed. Try again in a minute.", "code": "failed"})
    finally:
        # The queue holds the text: drop it even if nobody ever follows the progress
        timer = threading.Timer(QUEUE_SECONDS, cleanup, [job_id])
        timer.daemon = True
        timer.start()


@app.route("/", methods=["GET"])
def home():
    track = load_session_track()
    if track:
        return render_app("result", track)
    return render_app("start", load_sample_track())


@app.route("/track")
def track():
    recording = load_session_track()
    if recording is None:
        return jsonify(error="No recording"), 404
    return jsonify(recording)


@app.route("/recordings/<job_id>.mp3")
def recording(job_id):
    path = os.path.abspath(recordings.audio_path(job_id))
    if session.get("job_id") != job_id or not os.path.isfile(path):
        abort(404)
    response = send_file(path, mimetype="audio/mpeg", conditional=True, max_age=0)
    response.cache_control.private = True
    # It carries the name of the file on disk, which Chrome prefers to the one in the page
    response.headers.remove("Content-Disposition")
    return response


@app.route("/privacy")
def privacy():
    return render_template("privacy.html", keep_hours=recordings.KEEP_SECONDS // 3600)


@app.route("/sample")
def sample():
    return render_app("result", load_sample_track())


@app.route("/upload", methods=["POST"])
def upload():
    file_doc = request.files.get('doc_pdf')
    if not file_doc or not allowed_file(file_doc.filename):
        return jsonify(success=False, message="Only PDF, DOCX, and TXT files are allowed."), 400

    try:
        text = read_upload(file_doc)
    except ConversionError as e:
        return jsonify(success=False, message=str(e)), 422

    accent = resolve_accent(request.form.get("voice")) or DEFAULT_VOICE
    use_ai = request.form.get("use_ai_cleanup") == "true"

    delete_session_recording()
    job_id = create_job()
    session["job_id"] = job_id

    thread = threading.Thread(
        target=_conversion_worker,
        args=(job_id, text, file_doc.filename, accent, use_ai),
        daemon=True,
    )
    thread.start()

    return jsonify(job_id=job_id), 202


@app.route("/progress/<job_id>")
def progress(job_id):
    q = get_queue(job_id) if session.get("job_id") == job_id else None
    if q is None:
        return jsonify(error="Job not found"), 404

    def generate():
        try:
            while True:
                try:
                    event = q.get(timeout=300)
                except Exception:
                    yield f"data: {json.dumps({'error': 'Processing timed out', 'code': 'failed'})}\n\n"
                    break
                yield f"data: {json.dumps(event)}\n\n"
                if event.get("done") or event.get("error"):
                    break
        finally:
            cleanup(job_id)

    return Response(
        stream_with_context(generate()),
        mimetype="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.route("/preview", methods=["POST"])
def preview():
    file_doc = request.files.get('doc_pdf')
    if not file_doc or not allowed_file(file_doc.filename):
        return jsonify(success=False, message="Unsupported file type."), 400

    try:
        text = read_upload(file_doc)
    except ConversionError as e:
        return jsonify(success=False, message=str(e)), 422

    return jsonify(success=True, parts=split_text(text), word_count=len(text.split()))


@app.route("/reset", methods=["POST"])
def reset():
    delete_session_recording()
    session.pop("job_id", None)
    return jsonify(success=True)


@app.route("/api/status")
def api_status():
    return jsonify(ai_available=ai_cleanup.is_available())


@app.route("/api/voices")
def api_voices():
    return jsonify(voices=SUPPORTED_VOICES)


@app.route("/api/convert", methods=["POST"])
def api_convert():
    """Synchronous REST endpoint: POST a file, receive an MP3."""
    file_doc = request.files.get("file")
    if not file_doc or not allowed_file(file_doc.filename):
        return jsonify(error="Unsupported file type. Accepted: pdf, txt, docx"), 400

    accent = resolve_accent(request.form.get("voice", DEFAULT_VOICE))
    if accent is None:
        return jsonify(error=f"Unknown voice. Supported voices: {SUPPORTED_VOICES}"), 400

    try:
        text = read_upload(file_doc)
        with tempfile.TemporaryDirectory() as tmp_dir:
            output_path = os.path.join(tmp_dir, "converted.mp3")
            text_to_speech(text, accent, output_path)
            with open(output_path, "rb") as f:
                audio = io.BytesIO(f.read())
    except VoiceServiceBusy as e:
        return jsonify(error=str(e)), 503
    except ConversionError as e:
        return jsonify(error=str(e)), 422
    except Exception:
        app.logger.exception("API conversion failed")
        return jsonify(error="The conversion failed."), 500

    return send_file(
        audio,
        mimetype="audio/mpeg",
        as_attachment=True,
        download_name="converted.mp3",
    )


@app.route("/api-docs")
def api_docs():
    return render_template("api_docs.html", voices=SUPPORTED_VOICES)


if __name__ == "__main__":
    app.run(debug=True)
