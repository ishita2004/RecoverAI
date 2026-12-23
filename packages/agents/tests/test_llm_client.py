import json

import httpx
import pytest
from asyncio import run

from agents.llm import (
    ModelError,
    ModelNotConfigured,
    ModelSettings,
    OpenAICompatibleClient,
    parse_json_object,
)

SETTINGS = ModelSettings(base_url="http://model.test/v1", model_name="test-model",
                         api_key="not-a-real-key", timeout_seconds=5, max_attempts=2)


def _client(handler):
    return OpenAICompatibleClient(SETTINGS, transport=httpx.MockTransport(handler))


def test_sends_chat_request_and_parses_json():
    seen = {}

    def handler(request):
        seen["url"] = str(request.url)
        seen["auth"] = request.headers["authorization"]
        seen["body"] = json.loads(request.content)
        return httpx.Response(200, json={"choices": [{"message": {"content": '{"ok": true}'}}]})

    answer = run(_client(handler).complete_json("detection-1", "sys", "user"))

    assert answer == {"ok": True}
    assert seen["url"] == "http://model.test/v1/chat/completions"
    assert seen["auth"] == "Bearer not-a-real-key"
    assert seen["body"]["model"] == "test-model"
    assert seen["body"]["temperature"] == 0


def test_http_error_does_not_leak_key():
    client = _client(lambda request: httpx.Response(500))
    with pytest.raises(ModelError) as info:
        run(client.complete_json("detection-1", "sys", "user"))
    assert "not-a-real-key" not in str(info.value)


def test_non_json_answer_is_an_error():
    client = _client(lambda r: httpx.Response(200, json={"choices": [{"message": {"content": "hi"}}]}))
    with pytest.raises(ModelError):
        run(client.complete_json("detection-1", "sys", "user"))


def test_missing_base_url():
    with pytest.raises(ModelNotConfigured):
        OpenAICompatibleClient(ModelSettings(None, "m", None, 5, 2))


def test_key_not_in_settings_repr():
    assert "not-a-real-key" not in repr(SETTINGS)


def test_parse_json_with_code_fence():
    assert parse_json_object('```json\n{"a": 1}\n```') == {"a": 1}
