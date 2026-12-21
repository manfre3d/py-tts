"""Recordings on disk: an MP3 and the JSON of its track, deleted some time after they are made."""
import glob
import os
import threading
import time

RECORDINGS_DIR = "recordings"
KEEP_SECONDS = 2 * 60 * 60
_SWEEP_SECONDS = 5 * 60
_MP3_BYTES_PER_SECOND = 8000


def audio_path(job_id):
    return os.path.join(RECORDINGS_DIR, f"{job_id}.mp3")


def track_path(job_id):
    return os.path.join(RECORDINGS_DIR, f"{job_id}.json")


def delete(job_id):
    for path in glob.glob(os.path.join(RECORDINGS_DIR, f"{glob.escape(job_id)}.*")):
        try:
            os.remove(path)
        except FileNotFoundError:
            pass


def delete_expired(now=None):
    """Delete what is older than KEEP_SECONDS plus its playing time, so nobody is cut off."""
    now = time.time() if now is None else now
    for path in glob.glob(os.path.join(RECORDINGS_DIR, "*.*")):
        job_id = os.path.basename(path).split(".")[0]
        try:
            audio = audio_path(job_id)
            playing_time = os.path.getsize(audio) / _MP3_BYTES_PER_SECOND if os.path.exists(audio) else 0
            if now - os.path.getmtime(path) > KEEP_SECONDS + playing_time:
                delete(job_id)
        except FileNotFoundError:
            pass


def start_sweeper():
    def sweep():
        while True:
            delete_expired()
            time.sleep(_SWEEP_SECONDS)

    threading.Thread(target=sweep, daemon=True).start()
