import io
import pytest
from unittest.mock import patch, MagicMock
from werkzeug.datastructures import FileStorage
from server import app, _conversion_worker
from track import build_track, save_track
from utility import VoiceServiceBusy


@pytest.fixture
def client():
    app.config['TESTING'] = True
    with app.test_client() as client:
        yield client


# ── Home and sample routes ────────────────────────────────────────────────────

def test_home_starts_with_the_sample_track(client):
    html = client.get("/").get_data(as_text=True)
    assert 'data-screen="start"' in html
    assert "samples/alice/alice.mp3" in html


def test_home_shows_the_session_track(client, tmp_path, monkeypatch):
    monkeypatch.setattr("recordings.RECORDINGS_DIR", str(tmp_path))
    track = build_track("notes.pdf", "notes.pdf", "British English", [{"text": "Hi there", "duration": 1.0}])
    save_track(track, tmp_path / "job-1.json")
    with client.session_transaction() as sess:
        sess["job_id"] = "job-1"
    html = client.get("/").get_data(as_text=True)
    assert 'data-screen="result"' in html
    assert "/recordings/job-1.mp3" in html


def test_sample_opens_the_player_without_calling_gtts(client):
    with patch("utility.gTTS") as gtts:
        html = client.get("/sample").get_data(as_text=True)
    assert 'data-screen="result"' in html
    gtts.assert_not_called()


def test_sample_files_are_served(client):
    assert client.get("/static/samples/alice/alice.mp3").status_code == 200


@pytest.mark.parametrize("available", [True, False])
def test_ai_toggle_only_when_available(client, available):
    with patch("server.ai_cleanup.is_available", return_value=available):
        html = client.get("/").get_data(as_text=True)
    assert ('id="use-ai-cleanup"' in html) is available
    assert "OPENAI_API_KEY" not in html


def test_track_returns_only_the_session_recording(client, tmp_path, monkeypatch):
    monkeypatch.setattr("recordings.RECORDINGS_DIR", str(tmp_path))
    recording = build_track("notes.pdf", "notes.pdf", "British English", [{"text": "Hi there", "duration": 1.0}])
    save_track(recording, tmp_path / "job-1.json")
    assert client.get("/track").status_code == 404
    with client.session_transaction() as sess:
        sess["job_id"] = "job-1"
    response = client.get("/track")
    assert response.get_json() == {**recording, "audio_url": "/recordings/job-1.mp3"}


# ── Privacy ───────────────────────────────────────────────────────────────────

def test_recording_is_served_only_to_its_session(client, tmp_path, monkeypatch):
    monkeypatch.setattr("recordings.RECORDINGS_DIR", str(tmp_path))
    (tmp_path / "job-1.mp3").write_bytes(b"0123456789")
    assert client.get("/recordings/job-1.mp3").status_code == 404
    with client.session_transaction() as sess:
        sess["job_id"] = "job-1"
    response = client.get("/recordings/job-1.mp3", headers={"Range": "bytes=2-4"})
    assert response.status_code == 206
    assert response.data == b"234"
    assert "private" in response.headers["Cache-Control"]
    assert "Content-Disposition" not in response.headers


@patch("server.threading.Thread", return_value=MagicMock())
def test_new_upload_deletes_the_previous_recording(mock_thread, client, tmp_path, monkeypatch):
    monkeypatch.setattr("recordings.RECORDINGS_DIR", str(tmp_path))
    for name in ("job-1.mp3", "job-1.json", "job-2.mp3"):
        (tmp_path / name).write_bytes(b"x")
    with client.session_transaction() as sess:
        sess["job_id"] = "job-1"
    data = {'doc_pdf': (io.BytesIO(b"Hi there"), 'notes.txt')}
    assert client.post("/upload", data=data, content_type='multipart/form-data').status_code == 202
    assert [path.name for path in tmp_path.iterdir()] == ["job-2.mp3"]


def test_visitors_are_told_where_the_text_goes(client):
    with patch("server.ai_cleanup.is_available", return_value=True):
        html = client.get("/").get_data(as_text=True)
    assert "Your text is sent to Google" in html
    assert "sends the text to OpenAI" in html
    checkbox = html[html.index('id="use-ai-cleanup"'):].split(">")[0]
    assert "checked" not in checkbox


@pytest.mark.parametrize("path", ["/", "/sample", "/api-docs"])
def test_every_page_links_to_privacy(client, path):
    assert 'href="/privacy"' in client.get(path).get_data(as_text=True)


def test_privacy_page_names_who_receives_the_text(client):
    response = client.get("/privacy")
    html = response.get_data(as_text=True)
    assert response.status_code == 200
    for text in ("Google", "OpenAI", "Render", "about 2 hours", "Garante"):
        assert text in html


# ── Metadata ──────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("path, title", [
    ("/", "Viva Voce: listen to your documents"),
    ("/privacy", "Privacy, Viva Voce"),
    ("/api-docs", "API reference, Viva Voce"),
])
def test_link_previews_describe_their_own_page(client, path, title):
    html = client.get(path).get_data(as_text=True)
    assert f"<title>{title}</title>" in html
    assert f'<meta property="og:title" content="{title}" />' in html
    assert f'<link rel="canonical" href="https://py-tts.onrender.com{path}" />' in html


# ── Upload route ──────────────────────────────────────────────────────────────

@patch("server.threading.Thread")
@patch("server.extract_text")
def test_upload_post_success(mock_extract_text, mock_thread, client):
    mock_extract_text.return_value = "some text"
    mock_thread.return_value = MagicMock()
    with patch.object(FileStorage, 'save'):
        data = {'doc_pdf': (io.BytesIO(b"fake pdf content"), 'test.pdf')}
        response = client.post("/upload", data=data, content_type='multipart/form-data')
    assert response.status_code == 202
    json_data = response.get_json()
    assert "job_id" in json_data
    mock_extract_text.assert_called_once()
    mock_thread.assert_called_once()


@patch("server.extract_text")
def test_upload_post_exception(mock_extract_text, client):
    mock_extract_text.side_effect = Exception("PDF error")
    with patch.object(FileStorage, 'save'):
        data = {'doc_pdf': (io.BytesIO(b"fake pdf content"), 'test.pdf')}
        response = client.post("/upload", data=data, content_type='multipart/form-data')
    assert response.status_code == 422
    json_data = response.get_json()
    assert json_data["success"] is False
    assert "PDF error" not in json_data["message"]


def test_upload_rejects_unsupported_type(client):
    data = {'doc_pdf': (io.BytesIO(b"not valid"), 'test.exe')}
    response = client.post("/upload", data=data, content_type='multipart/form-data')
    assert response.status_code == 400
    json_data = response.get_json()
    assert json_data["success"] is False


def test_upload_accepts_txt(client):
    """TXT files are now a supported format."""
    with patch("server.extract_text", return_value="hello world"), \
         patch("server.threading.Thread", return_value=MagicMock()), \
         patch.object(FileStorage, 'save'):
        data = {'doc_pdf': (io.BytesIO(b"plain text content"), 'test.txt')}
        response = client.post("/upload", data=data, content_type='multipart/form-data')
    assert response.status_code == 202


def test_upload_accepts_docx(client):
    """DOCX files are now a supported format."""
    with patch("server.extract_text", return_value="docx content"), \
         patch("server.threading.Thread", return_value=MagicMock()), \
         patch.object(FileStorage, 'save'):
        data = {'doc_pdf': (io.BytesIO(b"fake docx"), 'test.docx')}
        response = client.post("/upload", data=data, content_type='multipart/form-data')
    assert response.status_code == 202


# ── Preview route ─────────────────────────────────────────────────────────────

@patch("server.extract_text")
def test_preview_returns_text(mock_extract_text, client):
    mock_extract_text.return_value = "Hello world this is preview text"
    with patch.object(FileStorage, 'save'):
        data = {'doc_pdf': (io.BytesIO(b"fake pdf content"), 'test.pdf')}
        response = client.post("/preview", data=data, content_type='multipart/form-data')
    assert response.status_code == 200
    json_data = response.get_json()
    assert json_data["success"] is True
    assert json_data["parts"] == ["Hello world this is preview text"]
    assert json_data["word_count"] == 6


def test_preview_rejects_unsupported_type(client):
    data = {'doc_pdf': (io.BytesIO(b"not valid"), 'test.exe')}
    response = client.post("/preview", data=data, content_type='multipart/form-data')
    assert response.status_code == 400
    assert response.get_json()["success"] is False


@patch("server.extract_text", return_value="word " * 300)
def test_preview_returns_part_boundaries(mock_extract_text, client):
    data = {'doc_pdf': (io.BytesIO(b"text"), 'test.txt')}
    response = client.post("/preview", data=data, content_type='multipart/form-data')
    parts = response.get_json()["parts"]
    assert len(parts) == 3
    assert all(len(part) <= 500 for part in parts)


@pytest.mark.parametrize("route", ["/preview", "/upload"])
def test_document_without_text_is_rejected(client, route):
    data = {'doc_pdf': (io.BytesIO(b"  \n "), 'scan.txt')}
    response = client.post(route, data=data, content_type='multipart/form-data')
    assert response.status_code == 422
    assert response.get_json()["message"] == "There is no readable text in this file."


# ── Conversion worker ─────────────────────────────────────────────────────────

def run_worker(monkeypatch, tmp_path, **tts):
    events = []
    monkeypatch.setattr("recordings.RECORDINGS_DIR", str(tmp_path))
    monkeypatch.setattr("server.push", lambda job_id, event: events.append(event))
    with patch("server.text_to_speech", **tts):
        _conversion_worker("job-1", "Hi there", "notes.pdf", "British English", False)
    return events


def test_worker_saves_the_track(monkeypatch, tmp_path):
    events = run_worker(monkeypatch, tmp_path, return_value=[{"text": "Hi there", "duration": 1.0}])
    assert events == [{"parts": ["Hi there"]}, {"done": True}]
    assert (tmp_path / "job-1.json").exists()


def test_worker_reports_a_busy_voice_service(monkeypatch, tmp_path):
    events = run_worker(monkeypatch, tmp_path, side_effect=VoiceServiceBusy())
    assert events[-1] == {"error": "The voice service is busy. Try again in a minute.", "code": "busy"}


def test_worker_hides_technical_errors(monkeypatch, tmp_path):
    events = run_worker(monkeypatch, tmp_path, side_effect=RuntimeError("secret path"))
    assert events[-1]["code"] == "failed"
    assert "secret path" not in events[-1]["error"]


# ── Reset route ───────────────────────────────────────────────────────────────

@patch("server.delete_session_recording")
def test_reset_success(mock_safe_delete, client):
    with client.session_transaction() as sess:
        sess["job_id"] = "test-job-id"
    response = client.post("/reset")
    assert response.status_code == 200
    assert response.get_json()["success"] is True
    mock_safe_delete.assert_called_once()
    with client.session_transaction() as sess:
        assert "job_id" not in sess


@patch("server.delete_session_recording")
def test_reset_when_no_session(mock_safe_delete, client):
    with client.session_transaction() as sess:
        sess.pop("job_id", None)
    response = client.post("/reset")
    assert response.status_code == 200
    assert response.get_json()["success"] is True
    mock_safe_delete.assert_called_once()


# ── API routes ────────────────────────────────────────────────────────────────

def test_api_voices_returns_list(client):
    response = client.get("/api/voices")
    assert response.status_code == 200
    assert response.get_json()["voices"] == ["British English", "American English", "Australian English"]


def test_api_status_returns_bool(client):
    response = client.get("/api/status")
    assert response.status_code == 200
    json_data = response.get_json()
    assert "ai_available" in json_data
    assert isinstance(json_data["ai_available"], bool)


def convert(client, voice):
    data = {'file': (io.BytesIO(b"Hi there"), 'notes.txt'), 'voice': voice}
    return client.post("/api/convert", data=data, content_type='multipart/form-data')


@pytest.mark.parametrize("voice, accent", [("Amy", "British English"), ("Australian English", "Australian English")])
def test_api_convert_accepts_accents_and_legacy_names(client, voice, accent):
    def fake_tts(text, used_accent, output_path):
        assert used_accent == accent
        with open(output_path, "wb") as f:
            f.write(b"mp3")

    with patch("server.text_to_speech", side_effect=fake_tts):
        response = convert(client, voice)
    assert response.status_code == 200
    assert response.data == b"mp3"


def test_api_convert_rejects_unknown_voice(client):
    assert convert(client, "Nobody").status_code == 400


def test_api_convert_busy_returns_503(client):
    with patch("server.text_to_speech", side_effect=VoiceServiceBusy()):
        assert convert(client, "Amy").status_code == 503
