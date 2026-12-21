from unittest.mock import MagicMock, patch

import pytest
from gtts import gTTSError

from track import build_track
from utility import ConversionError, VoiceServiceBusy, split_text, text_to_speech


def fake_gtts(text, lang, tld):
    speech = MagicMock()
    speech.save.side_effect = lambda path: open(path, "wb").write(b"x" * 8000)
    return speech


def test_split_text_collapses_whitespace():
    assert split_text("one\n\n two   three") == ["one two three"]


def test_text_to_speech_returns_timed_parts(tmp_path):
    output = tmp_path / "out.mp3"
    progress = []
    with patch("utility.gTTS", side_effect=fake_gtts):
        parts = text_to_speech("word " * 150, "British English", str(output), lambda i, n: progress.append((i, n)))
    assert [part["duration"] for part in parts] == [1.0, 1.0]
    assert progress == [(1, 2), (2, 2)]
    assert output.stat().st_size == 16000


def test_too_many_requests_becomes_busy(tmp_path):
    error = gTTSError("429", response=MagicMock(status_code=429))
    with patch("utility.gTTS") as gtts:
        gtts.return_value.save.side_effect = error
        with pytest.raises(VoiceServiceBusy):
            text_to_speech("hello", "British English", str(tmp_path / "out.mp3"))
    assert not (tmp_path / "out.mp3").exists()


def test_empty_text_is_a_conversion_error(tmp_path):
    with pytest.raises(ConversionError):
        text_to_speech("  ", "British English", str(tmp_path / "out.mp3"))


def test_build_track_accumulates_start_times():
    track = build_track("T", "t.pdf", "British English", [
        {"text": "one two", "duration": 1.5}, {"text": "three", "duration": 2.0},
    ])
    assert [part["start"] for part in track["parts"]] == [0, 1.5]
    assert track["duration"] == 3.5
    assert track["words"] == 3
