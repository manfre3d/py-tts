from gtts import gTTS, gTTSError
from pdfminer.high_level import extract_text as _pdf_extract_text
import textwrap
import tempfile
import os
import shutil

MAX_PART_CHARS = 500

# gTTS always returns constant bitrate MP3 at 64 kbps
_MP3_BYTES_PER_SECOND = 64_000 / 8

DEFAULT_VOICE = "American English"

_ACCENT_TLD = {
    "British English": "co.uk",
    "American English": "com",
    "Australian English": "com.au",
}
SUPPORTED_VOICES = list(_ACCENT_TLD)

# Names the API accepted before voices became accents
_LEGACY_VOICES = {
    "Matthew": "American English",
    "Joanna": "American English",
    "Joey": "American English",
    "Amy": "British English",
    "Brian": "British English",
    "Emma": "British English",
    "Russell": "Australian English",
    "Nicole": "Australian English",
}


class ConversionError(Exception):
    """A failure whose message can be shown to the user as is."""


class VoiceServiceBusy(ConversionError):
    def __init__(self):
        super().__init__("The voice service is busy. Try again in a minute.")


def resolve_accent(voice):
    """Return the accent for an accent or legacy voice name, None if unknown."""
    if voice in _ACCENT_TLD:
        return voice
    return _LEGACY_VOICES.get(voice)


def split_text(text):
    normalized = " ".join(text.split())
    return textwrap.wrap(normalized, MAX_PART_CHARS, break_long_words=False, break_on_hyphens=False)


def _save_speech(text, accent, path):
    try:
        gTTS(text=text, lang='en', tld=_ACCENT_TLD[accent]).save(path)
    except gTTSError as e:
        if getattr(e.rsp, "status_code", None) == 429:
            raise VoiceServiceBusy() from e
        raise


def text_to_speech(text, accent, output_path, progress_callback=None):
    """Write the MP3 to output_path and return its parts as [{"text", "duration"}]."""
    chunks = split_text(text)
    if not chunks:
        raise ConversionError("There is no readable text in this file.")

    parts = []
    with tempfile.TemporaryDirectory() as tmp_dir:
        part_path = os.path.join(tmp_dir, "part.mp3")
        merged_path = os.path.join(tmp_dir, "merged.mp3")
        with open(merged_path, "wb") as merged:
            for i, chunk in enumerate(chunks, start=1):
                _save_speech(chunk, accent, part_path)
                with open(part_path, "rb") as part:
                    size = merged.write(part.read())
                parts.append({"text": chunk, "duration": round(size / _MP3_BYTES_PER_SECOND, 3)})
                if progress_callback:
                    progress_callback(i, len(chunks))
        shutil.move(merged_path, output_path)
    return parts


def extract_text_from_pdf(path):
    return _pdf_extract_text(path)


def extract_text_from_txt(path):
    with open(path, 'r', encoding='utf-8', errors='replace') as f:
        return f.read()


def extract_text_from_docx(path):
    import docx
    doc = docx.Document(path)
    return '\n'.join(p.text for p in doc.paragraphs if p.text.strip())


def extract_text(path):
    ext = path.rsplit('.', 1)[-1].lower()
    if ext == 'pdf':
        return extract_text_from_pdf(path)
    elif ext == 'txt':
        return extract_text_from_txt(path)
    elif ext == 'docx':
        return extract_text_from_docx(path)
    raise ValueError(f"Unsupported file type: .{ext}")
