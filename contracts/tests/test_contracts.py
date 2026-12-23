"""Contract tests for contracts/ (contract 1.0).

Checks that every schema is valid, that the examples pass or fail as named,
that the OpenAPI file covers every endpoint in prompt Section 9 and that all its
references resolve, and that the sample claim and hash vector are consistent.

Other roles can copy load_registry() and validator() to test their own data.
"""

import hashlib
import json
from datetime import date, timedelta
from pathlib import Path

import pytest
import yaml
from jsonschema import Draft202012Validator, FormatChecker
from referencing import Registry, Resource

CONTRACTS = Path(__file__).resolve().parent.parent
EXAMPLES = CONTRACTS / "examples"
BASE = "https://contracts.recoverai.invalid/"


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def schema_files():
    return [p for p in CONTRACTS.rglob("*.json") if "$schema" in read_json(p)]


def load_registry() -> Registry:
    resources = []
    for path in schema_files():
        doc = read_json(path)
        resources.append((doc["$id"], Resource.from_contents(doc)))
    return Registry().with_resources(resources)


REGISTRY = load_registry()


def validator(ref: str) -> Draft202012Validator:
    """ref is relative to contracts/, e.g. 'agents/agent_output.schema.json' or
    'common.schema.json#/$defs/case'."""
    return Draft202012Validator(
        {"$ref": BASE + ref}, registry=REGISTRY, format_checker=FormatChecker()
    )


def is_valid(ref: str, data) -> bool:
    return not list(validator(ref).iter_errors(data))


# ---------- schemas themselves ----------

@pytest.mark.parametrize("path", schema_files(), ids=lambda p: p.relative_to(CONTRACTS).as_posix())
def test_schema_is_valid_and_id_matches_path(path):
    doc = read_json(path)
    Draft202012Validator.check_schema(doc)
    assert doc["$id"] == BASE + path.relative_to(CONTRACTS).as_posix()


def test_enums_match_prompt_section_7():
    d = read_json(CONTRACTS / "enums.json")["$defs"]
    assert d["case_stage"]["enum"] == ["detect", "check", "prove", "value", "demand", "negotiate", "payment", "closed", "stopped"]
    assert d["agent"]["enum"] == ["detection", "eligibility", "liability", "valuation", "negotiation", "payment"]
    assert d["agent_status"]["enum"] == ["ready", "needs_review", "blocked"]
    assert d["proposal_status"]["enum"] == ["pending", "approved", "changed", "rejected", "not_required"]
    assert d["decision"]["enum"] == ["approve", "change", "reject"]
    assert d["decision_type"]["enum"] == ["eligibility_unclear", "fault_split", "write_off", "demand_issue", "reply_issue", "settlement", "legal_action", "payment_mismatch"]
    assert d["user_role"]["enum"] == ["specialist", "manager", "legal", "finance", "compliance", "admin"]
    assert d["action_status"]["enum"] == ["queued", "sent", "refused", "failed"]
    assert d["action_type"]["enum"] == ["send_demand", "send_reminder", "send_reply", "update_claim", "post_payment"]


def test_approvers_cover_every_decision_type_with_valid_roles():
    enums = read_json(CONTRACTS / "enums.json")["$defs"]
    approvers = read_json(CONTRACTS / "approvers.json")["approvers"]
    assert set(approvers) == set(enums["decision_type"]["enum"])
    for rule in approvers.values():
        assert set(rule["roles"]) <= set(enums["user_role"]["enum"])
    assert approvers["legal_action"]["approvals_needed"] == 2
    assert set(approvers["legal_action"]["roles"]) == {"legal", "manager"}


# ---------- shared types ----------

@pytest.mark.parametrize("ref,value,ok", [
    ("case_id", "C-1042", True),
    ("case_id", "CL-1042", False),
    ("claim_id", "CL-1042", True),
    ("document_id", "D-7", True),
    ("document_id", "DM-1", False),
    ("demand_id", "DM-1", True),
    ("proposal_id", "PT-1", False),
    ("money_minor", 12600000, True),
    ("money_minor", 126000.5, False),
    ("money_minor", "12600000", False),
    ("pct", 101, False),
    ("currency", "USD", False),
    ("timestamp", "2026-12-23T10:15:00Z", True),
    ("timestamp", "2026-12-23 10:15", False),
    ("date", "2026-03-14", True),
    ("date", "14-03-2026", False),
])
def test_shared_types(ref, value, ok):
    assert is_valid(f"common.schema.json#/$defs/{ref}", value) is ok


def test_stopped_case_needs_stop_reason():
    case = {
        "id": "C-1042", "claim_id": "CL-1042", "stage": "stopped", "owner_id": None,
        "limitation_date": None, "third_party_fault_pct": None, "recoverable_minor": None,
        "expected_net_minor": None, "recovered_minor": 0, "currency": "INR",
        "stop_reason": None, "created_at": "2026-12-23T00:00:00Z",
    }
    assert not is_valid("common.schema.json#/$defs/case", case)
    case["stop_reason"] = "No third party identified"
    assert is_valid("common.schema.json#/$defs/case", case)


# ---------- examples ----------

def example_cases():
    for path in sorted(EXAMPLES.glob("*.json")):
        name = path.name
        if name.startswith("agent_output"):
            yield path, "agents/agent_output.schema.json"
        elif name.startswith("decision."):
            yield path, "api/schemas.json#/$defs/decision_request"
        elif name.startswith("error."):
            yield path, "api/schemas.json#/$defs/error"


@pytest.mark.parametrize("path,ref", list(example_cases()), ids=lambda x: getattr(x, "name", x))
def test_example_matches_its_name(path, ref):
    expect_valid = ".invalid" not in path.name
    assert is_valid(ref, read_json(path)) is expect_valid


def test_signal_examples():
    for name, payload in read_json(EXAMPLES / "signals.valid.json").items():
        assert is_valid(f"workflow/signals.schema.json#/$defs/{name}", payload)


def test_connectors_example_and_unique_key_format():
    ex = read_json(EXAMPLES / "connectors_action.valid.json")
    assert is_valid("connectors/action.schema.json#/$defs/action_request", ex["request"])
    assert is_valid("connectors/action.schema.json#/$defs/action_response", ex["response"])
    req = ex["request"]
    assert req["unique_key"] == f'{req["action_type"]}:{req["approval_id"]}'


def test_payload_hash_vector():
    vec = read_json(EXAMPLES / "payload_hash_vector.json")
    text = json.dumps(vec["payload"], sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    assert text == vec["canonical_json"]
    assert hashlib.sha256(text.encode("utf-8")).hexdigest() == vec["sha256_hex"]
    assert is_valid("agents/agent_output.schema.json#/$defs/negotiation_proposal", vec["payload"])


def test_sample_claim_is_consistent():
    """Fixture check only. The real calculation belongs to packages/rules (role D)."""
    s = read_json(EXAMPLES / "sample_claim.json")
    claim, inp, exp = s["claim"], s["inputs"], s["expected"]
    assert is_valid("common.schema.json#/$defs/claim", claim)
    assert (claim["id"], s["case_id"], claim["jurisdiction"]) == ("CL-1042", "C-1042", "DEMO")

    def pct_of(amount, pct):  # integer maths, round half up
        return (amount * pct + 50) // 100

    base = claim["paid_minor"] + claim["deductible_minor"] - claim["salvage_minor"]
    recoverable = pct_of(base, inp["third_party_fault_pct"]) - inp["recovered_minor"]
    expected_net = pct_of(recoverable, inp["probability_pct"]) - inp["remaining_cost_minor"]
    assert recoverable == exp["recoverable_minor"] == 12600000
    assert expected_net == exp["expected_net_minor"] == 6760000
    limit = date.fromisoformat(claim["loss_date"]) + timedelta(days=1095)
    assert limit.isoformat() == exp["limitation_date"]


# ---------- OpenAPI ----------

OPENAPI_PATH = CONTRACTS / "api" / "openapi.yaml"
OPENAPI = yaml.safe_load(OPENAPI_PATH.read_text(encoding="utf-8"))

SECTION_9 = [
    ("get", "/me"), ("post", "/claims/import"), ("get", "/cases"), ("get", "/cases/{id}"),
    ("get", "/cases/{id}/events"), ("post", "/cases/{id}/documents"),
    ("get", "/documents/{id}/content"), ("get", "/cases/{id}/proposals"),
    ("post", "/proposals/{id}/decision"), ("post", "/webhooks/replies"),
    ("post", "/webhooks/payments"), ("get", "/metrics/portfolio"),
]
METHODS = {"get", "post", "put", "patch", "delete"}


def test_openapi_has_exactly_the_section_9_endpoints():
    found = {(m, p) for p, item in OPENAPI["paths"].items() for m in item if m in METHODS}
    assert found == set(SECTION_9)


def test_openapi_security():
    assert OPENAPI["security"] == [{"bearer": []}]
    for method, path in SECTION_9:
        op = OPENAPI["paths"][path][method]
        if path.startswith("/webhooks/"):
            assert op["security"] == [{"webhook_secret": []}]
        else:
            assert "security" not in op  # uses the global bearer rule
    secret = OPENAPI["components"]["securitySchemes"]["webhook_secret"]
    assert (secret["in"], secret["name"]) == ("header", "X-Webhook-Secret")


def _refs(node):
    if isinstance(node, dict):
        for key, value in node.items():
            if key == "$ref" and isinstance(value, str):
                yield value
            else:
                yield from _refs(value)
    elif isinstance(node, list):
        for value in node:
            yield from _refs(value)


def _resolve_pointer(doc, pointer):
    for part in pointer.lstrip("/").split("/"):
        if part:
            doc = doc[part.replace("~1", "/").replace("~0", "~")]
    return doc


@pytest.mark.parametrize("path", [OPENAPI_PATH, *schema_files()], ids=lambda p: p.relative_to(CONTRACTS).as_posix())
def test_every_ref_resolves(path):
    doc = OPENAPI if path == OPENAPI_PATH else read_json(path)
    for ref in _refs(doc):
        file_part, _, pointer = ref.partition("#")
        target = doc if not file_part else read_json((path.parent / file_part).resolve())
        _resolve_pointer(target, pointer)  # raises KeyError if missing


def test_list_responses_use_list_page():
    for path in ["/cases", "/cases/{id}/events", "/cases/{id}/proposals"]:
        schema = OPENAPI["paths"][path]["get"]["responses"]["200"]["content"]["application/json"]["schema"]
        assert schema["$ref"] == "schemas.json#/$defs/list_page"
