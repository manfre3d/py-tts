"""A track describes a finished recording: what the player needs besides the MP3."""
import json


def build_track(title, filename, accent, parts):
    timed_parts = []
    start = 0
    for part in parts:
        timed_parts.append({**part, "start": round(start, 3)})
        start += part["duration"]
    return {
        "title": title,
        "filename": filename,
        "accent": accent,
        "words": sum(len(part["text"].split()) for part in parts),
        "duration": round(start, 3),
        "parts": timed_parts,
    }


def save_track(track, path):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(track, f, ensure_ascii=False, indent=2)


def load_track(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)
