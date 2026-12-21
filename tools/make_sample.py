"""Regenerate static/samples/alice from its PDF. Run from anywhere: python tools/make_sample.py"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from dotenv import load_dotenv

import ai_cleanup
from track import build_track, save_track
from utility import extract_text, text_to_speech

SAMPLE_DIR = ROOT / "static" / "samples" / "alice"
PDF = SAMPLE_DIR / "alice-chapter-1.pdf"
TITLE = "Alice's Adventures in Wonderland, chapter one"
ACCENT = "British English"


def main():
    load_dotenv(ROOT / ".env")
    raw = extract_text(str(PDF)).strip()
    text = ai_cleanup.clean_text(raw)
    parts = text_to_speech(
        text, ACCENT, str(SAMPLE_DIR / "alice.mp3"),
        progress_callback=lambda i, n: print(f"part {i} of {n}"),
    )
    track = build_track(TITLE, PDF.name, ACCENT, parts)
    if ai_cleanup.is_available():
        track["cleanup"] = {"before": raw, "after": text}
    save_track(track, SAMPLE_DIR / "alice.json")


if __name__ == "__main__":
    main()
