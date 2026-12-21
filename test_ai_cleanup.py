import os
import pytest
from unittest.mock import patch, MagicMock


def test_is_available_with_key():
    with patch.dict(os.environ, {'OPENAI_API_KEY': 'test-key'}):
        from ai_cleanup import is_available
        assert is_available() is True


def test_is_available_without_key():
    env = {k: v for k, v in os.environ.items() if k != 'OPENAI_API_KEY'}
    with patch.dict(os.environ, env, clear=True):
        from ai_cleanup import is_available
        assert is_available() is False


def test_clean_text_returns_original_when_no_client():
    from ai_cleanup import clean_text
    with patch('ai_cleanup._get_client', return_value=None):
        result = clean_text("some raw text")
    assert result == "some raw text"


def test_clean_text_calls_gpt4o_mini_and_returns_cleaned():
    mock_client = MagicMock()
    mock_client.chat.completions.create.return_value = MagicMock(
        choices=[MagicMock(message=MagicMock(content="  cleaned text  "))]
    )
    from ai_cleanup import clean_text
    with patch('ai_cleanup._get_client', return_value=mock_client):
        result = clean_text("raw text")

    assert result == "cleaned text"
    call_kwargs = mock_client.chat.completions.create.call_args[1]
    assert call_kwargs['model'] == 'gpt-4o-mini'
    assert call_kwargs['temperature'] == 0.0


def echo_client(finish_reason="stop", fail_on=None):
    def create(messages, **kwargs):
        content = messages[1]["content"]
        if fail_on and fail_on in content:
            raise Exception("API error")
        return MagicMock(choices=[MagicMock(message=MagicMock(content=content.upper()), finish_reason=finish_reason)])

    client = MagicMock()
    client.chat.completions.create.side_effect = create
    return client


def test_clean_text_covers_a_long_document_in_order():
    words = [f"w{i}" for i in range(30_000)]
    client = echo_client()
    from ai_cleanup import clean_text
    with patch('ai_cleanup._get_client', return_value=client):
        result = clean_text(" ".join(words))
    assert result.lower().split() == words
    assert client.chat.completions.create.call_count > 1


def test_clean_text_keeps_the_raw_chunk_that_fails():
    words = [f"w{i}" for i in range(5_000)]
    from ai_cleanup import clean_text
    with patch('ai_cleanup._get_client', return_value=echo_client(fail_on="w4999")):
        result = clean_text(" ".join(words)).split()
    assert result[0] == "W0"
    assert result[-1] == "w4999"
    assert len(result) == len(words)


def test_clean_text_discards_a_truncated_reply():
    from ai_cleanup import clean_text
    with patch('ai_cleanup._get_client', return_value=echo_client(finish_reason="length")):
        assert clean_text("raw text") == "raw text"


def test_clean_text_returns_original_on_api_exception():
    mock_client = MagicMock()
    mock_client.chat.completions.create.side_effect = Exception("API error")
    from ai_cleanup import clean_text
    with patch('ai_cleanup._get_client', return_value=mock_client):
        result = clean_text("raw text")
    assert result == "raw text"
