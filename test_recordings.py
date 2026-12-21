import os
import recordings


def make(tmp_path, name, size, age, now):
    path = tmp_path / name
    path.write_bytes(b"x" * size)
    os.utime(path, (now - age, now - age))


def test_recordings_expire_after_their_playing_time(tmp_path, monkeypatch):
    monkeypatch.setattr(recordings, "RECORDINGS_DIR", str(tmp_path))
    now, keep = 1_000_000, recordings.KEEP_SECONDS
    make(tmp_path, "old.mp3", 80_000, keep + 11, now)
    make(tmp_path, "old.json", 10, keep + 11, now)
    make(tmp_path, "playing.mp3", 80_000, keep + 9, now)
    make(tmp_path, "playing.json", 10, keep + 9, now)
    make(tmp_path, "broken.json.part", 10, keep + 1, now)
    recordings.delete_expired(now)
    assert sorted(path.name for path in tmp_path.iterdir()) == ["playing.json", "playing.mp3"]


def test_delete_leaves_other_recordings_alone(tmp_path, monkeypatch):
    monkeypatch.setattr(recordings, "RECORDINGS_DIR", str(tmp_path))
    make(tmp_path, "a.mp3", 1, 0, 1_000_000)
    make(tmp_path, "ab.mp3", 1, 0, 1_000_000)
    recordings.delete("a")
    assert [path.name for path in tmp_path.iterdir()] == ["ab.mp3"]
