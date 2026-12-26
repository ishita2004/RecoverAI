import json
from asyncio import run

import httpx
import pytest

from agents.llm import (
    ModelError,
    ModelNotConfigured,
    ModelSettings,
    OpenAICompatibleClient,
    parse_json_object,
)

SETTINGS = ModelSettings(base_url="http://model.test/v1", model_name="test-model",
                         api_key="not-a-real-key", timeout_seconds=5, max_attempts=2)
OK_ANSWER = {"choices": [{"message": {"content": '{"ok": true}'}}]}
SCHEMA = {"type": "object", "additionalProperties": False, "required": ["ok"],
          "properties": {"ok": {"type": "boolean"}}}


def _client(handler, settings=SETTINGS, waits=None):
    async def fake_sleep(seconds):
        if waits is not None:
            waits.append(seconds)

    return OpenAICompatibleClient(settings, transport=httpx.MockTransport(handler), sleep=fake_sleep)


def _recording(seen, responses=None):
    responses = list(responses or [httpx.Response(200, json=OK_ANSWER)])

    def handler(request):
        seen.append(request)
        return responses.pop(0) if len(responses) > 1 else responses[0]
    return handler


# ---------------------------------------------------------------- request shape and login


def test_sends_chat_request_with_bearer_key_and_parses_json():
    seen = []
    answer = run(_client(_recording(seen)).complete_json("detection-2", "sys", "user"))

    request = seen[0]
    body = json.loads(request.content)
    assert answer == {"ok": True}
    assert str(request.url) == "http://model.test/v1/chat/completions"
    assert request.headers["authorization"] == "Bearer not-a-real-key"
    assert body["model"] == "test-model" and body["temperature"] == 0
    assert body["response_format"] == {"type": "json_object"}   # no schema given


def test_strict_schema_is_sent_when_given():
    seen = []
    run(_client(_recording(seen)).complete_json("liability-2", "sys", "user", SCHEMA))

    response_format = json.loads(seen[0].content)["response_format"]
    assert response_format == {"type": "json_schema",
                               "json_schema": {"name": "liability-2", "schema": SCHEMA, "strict": True}}


def test_json_object_setting_turns_strict_schema_off():
    seen = []
    settings = ModelSettings(**{**SETTINGS.__dict__, "response_format": "json_object"})
    run(_client(_recording(seen), settings).complete_json("liability-2", "sys", "user", SCHEMA))
    assert json.loads(seen[0].content)["response_format"] == {"type": "json_object"}


def test_azure_api_key_header_and_api_version():
    seen = []
    settings = ModelSettings(base_url="https://demo.openai.azure.com/openai/deployments/dep",
                             model_name="dep", api_key="not-a-real-key", auth="api-key",
                             api_version="2024-10-21")
    run(_client(_recording(seen), settings).complete_json("detection-2", "sys", "user"))

    request = seen[0]
    assert request.headers["api-key"] == "not-a-real-key"
    assert "authorization" not in request.headers
    assert str(request.url) == ("https://demo.openai.azure.com/openai/deployments/dep"
                                "/chat/completions?api-version=2024-10-21")


def test_entra_login_uses_a_token_not_a_key(monkeypatch):
    from agents.llm import client as client_module

    class FakeToken:
        async def get(self):
            return "entra-token"

    monkeypatch.setattr(client_module, "_EntraToken", FakeToken)
    seen = []
    settings = ModelSettings(base_url="https://demo.openai.azure.com/openai/v1", auth="entra")
    run(_client(_recording(seen), settings).complete_json("detection-2", "sys", "user"))
    assert seen[0].headers["authorization"] == "Bearer entra-token"


def test_unknown_auth_mode_is_refused():
    with pytest.raises(ValueError):
        ModelSettings(base_url="http://x", auth="password")


# ---------------------------------------------------------------- busy provider


def test_waits_and_retries_when_busy_using_retry_after():
    seen, waits = [], []
    handler = _recording(seen, [httpx.Response(429, headers={"retry-after": "7"}),
                                httpx.Response(503),
                                httpx.Response(200, json=OK_ANSWER)])

    answer = run(_client(handler, waits=waits).complete_json("detection-2", "sys", "user"))

    assert answer == {"ok": True}
    assert len(seen) == 3
    assert waits == [7.0, 2]          # provider's Retry-After, then our own back-off


def test_retry_after_is_capped():
    waits = []
    handler = _recording([], [httpx.Response(429, headers={"retry-after": "3600"}),
                              httpx.Response(200, json=OK_ANSWER)])
    run(_client(handler, waits=waits).complete_json("detection-2", "sys", "user"))
    assert waits == [30.0]


def test_gives_up_after_all_retries():
    seen = []
    with pytest.raises(ModelError) as info:
        run(_client(_recording(seen, [httpx.Response(503)])).complete_json("d-2", "sys", "user"))
    assert len(seen) == SETTINGS.http_retries + 1
    assert "after 4 tries" in str(info.value)


def test_connection_errors_are_retried():
    calls = []

    def handler(request):
        calls.append(request)
        if len(calls) == 1:
            raise httpx.ConnectError("down")
        return httpx.Response(200, json=OK_ANSWER)

    assert run(_client(handler).complete_json("d-2", "sys", "user")) == {"ok": True}


def test_refused_request_is_not_retried_and_does_not_leak_key():
    seen = []
    with pytest.raises(ModelError) as info:
        run(_client(_recording(seen, [httpx.Response(401)])).complete_json("d-2", "sys", "user"))
    assert len(seen) == 1
    assert "401" in str(info.value)
    assert "not-a-real-key" not in str(info.value)


# ---------------------------------------------------------------- answers and settings


def test_non_json_answer_is_an_error():
    client = _client(lambda r: httpx.Response(200, json={"choices": [{"message": {"content": "hi"}}]}))
    with pytest.raises(ModelError):
        run(client.complete_json("detection-2", "sys", "user"))


def test_missing_base_url():
    with pytest.raises(ModelNotConfigured):
        OpenAICompatibleClient(ModelSettings(None, "m", None, 5, 2))


def test_key_not_in_settings_repr():
    assert "not-a-real-key" not in repr(SETTINGS)


def test_settings_from_environment(monkeypatch):
    monkeypatch.setenv("MODEL_BASE_URL", "https://demo.openai.azure.com/openai/v1")
    monkeypatch.setenv("MODEL_AUTH", "API-KEY")
    monkeypatch.setenv("MODEL_RESPONSE_FORMAT", "json_object")
    settings = ModelSettings.from_env()
    assert settings.auth == "api-key"
    assert settings.response_format == "json_object"


def test_parse_json_with_code_fence():
    assert parse_json_object('```json\n{"a": 1}\n```') == {"a": 1}


def test_temperature_can_be_left_out_for_reasoning_models(monkeypatch):
    monkeypatch.setenv("MODEL_BASE_URL", "http://model.test/v1")
    monkeypatch.setenv("MODEL_TEMPERATURE", "none")
    seen = []
    run(_client(_recording(seen), ModelSettings.from_env()).complete_json("d-2", "sys", "user"))
    assert "temperature" not in json.loads(seen[0].content)


def test_temperature_defaults_to_zero():
    seen = []
    run(_client(_recording(seen)).complete_json("d-2", "sys", "user"))
    assert json.loads(seen[0].content)["temperature"] == 0
