"""Role C's model client, with clearer errors and support for newer models. Used by the local API."""

import asyncio
import json
import re
import time

import httpx

from agents.llm import ModelError, ModelSettings, OpenAICompatibleClient

import watch

REASONS = {
    400: "the model did not accept the request. Check MODEL_NAME",
    401: "the key is wrong or has expired. Check MODEL_API_KEY",
    403: "the key is not allowed to use this model. Check MODEL_API_KEY and MODEL_NAME",
    404: "the address or model name was not found. Check MODEL_BASE_URL and MODEL_NAME",
    429: "the usage limit was reached, or there is no credit left. Try again later",
}


WAITS = (3, 8, 20)  # seconds, used when the service does not say how long to wait


class _Transport(httpx.AsyncBaseTransport):
    """Sends the request. If a newer model refuses `temperature`, it is sent again without it.
    If the usage limit is reached, it waits and tries again, up to 3 times."""

    def __init__(self) -> None:
        self.status: int | None = None
        self.usage: object = None  # the tokens, for the monitoring

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        headers = {k: v for k, v in request.headers.items() if k == "authorization"}
        async with httpx.AsyncClient(timeout=httpx.Timeout(**request.extensions["timeout"])) as client:
            for wait in (*WAITS, None):
                response = await client.post(request.url, headers=headers, json=body)
                if response.status_code == 400 and "temperature" in body and "temperature" in response.text:
                    del body["temperature"]
                    response = await client.post(request.url, headers=headers, json=body)
                if response.status_code != 429 or wait is None:
                    break
                asked = response.headers.get("retry-after", "")
                await asyncio.sleep(min(int(asked), 30) if asked.isdigit() else wait)
        self.status = response.status_code
        answer = response.json() if response.is_success else {}
        self.usage = answer.get("usage") if isinstance(answer, dict) else None
        return httpx.Response(response.status_code, json=answer)


_NOTHING = re.compile(r"(no|none|nothing|there (is|are) no)\b[^.;]*(\b(conflict|disagree|contradict|inconsisten|discrepan)\w*[^.;]*)?\.?", re.IGNORECASE)
_TOPIC = re.compile(r"\b(conflict|disagree|contradict|inconsisten|discrepan)", re.IGNORECASE)
_BUT = re.compile(r"\b(but|however|except|although|though|while)\b", re.IGNORECASE)


def says_nothing(line: object) -> bool:
    """True for a line such as "No material conflicts found". A model sometimes puts one in its list of conflicts."""
    text = line.strip() if isinstance(line, str) else ""
    if not _NOTHING.fullmatch(text) or _BUT.search(text):
        return False
    return bool(_TOPIC.search(text)) or text.lower().rstrip(".") in ("no", "none", "nothing", "none found", "nothing found")


class ConnectedModel:
    def __init__(self) -> None:
        self.settings = ModelSettings.from_env()
        self.name = self.settings.model_name

    async def complete_json(self, prompt_id: str, system: str, user: str, schema: dict | None = None) -> dict:
        transport = _Transport()  # one per request, because cases can run at the same time
        start, ok = time.perf_counter(), False
        try:
            answer = await OpenAICompatibleClient(self.settings, transport).complete_json(prompt_id, system, user, schema)
            if isinstance(answer.get("conflicts"), list):
                answer["conflicts"] = [c for c in answer["conflicts"] if not says_nothing(c)]
            ok = True
            return answer
        except ModelError as e:
            if transport.status is None:
                raise ModelError("The AI model could not be reached. Check MODEL_BASE_URL and your internet connection") from None
            if transport.status >= 400:
                raise ModelError(f"AI model error {transport.status}: {REASONS.get(transport.status, 'the service has a problem. Try again later')}") from None
            raise e
        except ValueError:
            raise ModelError("The AI model sent an answer that is not JSON. Check MODEL_BASE_URL") from None
        finally:
            watch.model(ok, time.perf_counter() - start, transport.usage)
