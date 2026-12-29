"""A person thinks the fault share of the AI is not fair and changes it, with the decision or after it. With the pretend model of test_with_model.py."""

from test_server import as_user, decide, get, pending, wait_stage
from test_with_model import add, client, new_case, normal  # noqa: F401

POLICE = b"Police report (demo)\nThe van driver failed to stop at the light."


def change(client, case, pct, reason="The witness knows the driver", user=1):  # noqa: F811
    return client.post(f"/cases/{case}/fault-share", headers=as_user(user), json={"pct": pct, "reason": reason})


def what_if(client, case):  # noqa: F811
    return get(client, f"/cases/{case}/what-if")["what_if"]


def test_the_share_changes_after_the_decision_and_the_letter_is_written_again(client):  # noqa: F811
    case = new_case(client, "CL-FAIR-1")
    add(client, case, "a.txt", POLICE, "text/plain", "police_report")
    split = pending(client, "fault_split", case)
    said = split["output"]["proposal"]["third_party_fault_pct"]
    w = what_if(client, case)
    assert (w["change"], w["proposal_id"], w["now_pct"], w["confirmed"], w["confirmed_by"]) == ("decision", split["id"], said, False, None)
    assert change(client, case, 60).status_code == 409  # it still waits for the decision
    assert decide(client, split).status_code == 201
    letter = pending(client, "demand_issue", case)
    w = what_if(client, case)
    assert (w["change"], w["suggested_pct"], w["confirmed_by"]) == ("now", said, "Asha Menon")
    for user in (2, 3, 4, 5, 6):
        assert change(client, case, 60, user=user).status_code == 403
    assert change(client, case, 60, reason="  ").status_code == 400 and change(client, case, said).status_code == 400
    assert change(client, case, 0).status_code in (400, 422) and change(client, case, 101).status_code in (400, 422)
    assert get(client, f"/cases/{case}")["third_party_fault_pct"] == said  # nothing changed so far
    r = change(client, case, 60)
    assert r.status_code == 200 and r.json()["worth_it"] is True
    now = get(client, f"/cases/{case}")
    assert (now["third_party_fault_pct"], now["recoverable_minor"]) == (60, w["rows"][60]["recoverable_minor"])
    assert decide(client, letter).status_code == 409  # the letter with the old amount can never be sent
    new = pending(client, "demand_issue", case)
    assert new["id"] != letter["id"] and new["output"]["proposal"]["amount_minor"] == w["rows"][60]["recoverable_minor"] != letter["output"]["proposal"]["amount_minor"]
    w = what_if(client, case)
    assert (w["now_pct"], w["suggested_pct"], w["confirmed_by"], w["change"]) == (60, said, "Asha Menon", "now")
    event = next(e for e in get(client, f"/cases/{case}/events")["items"] if e["action"] == "fault_share_changed")
    assert event["details"] == {"from": said, "to": 60, "reason": "The witness knows the driver"} and event["actor"] == "U-1"
    assert decide(client, new).status_code == 201
    wait_stage(client, "negotiate", case)
    assert change(client, case, 50).status_code == 409 and "60%" in what_if(client, case)["why_not"]
    for path in ("insights", "activity", "valuation", "replay", "papers", "next"):
        get(client, f"/cases/{case}/{path}")


def test_a_share_that_is_too_low_is_said(client):  # noqa: F811
    case = new_case(client, "CL-FAIR-2")
    add(client, case, "a.txt", POLICE, "text/plain", "police_report")
    assert decide(client, pending(client, "fault_split", case)).status_code == 201
    pending(client, "demand_issue", case)
    assert change(client, case, 1).json()["worth_it"] is False


def test_sample_cases_say_how_the_share_can_change(client):  # noqa: F811
    for c in get(client, "/cases")["items"]:
        w = what_if(client, c["id"])
        if w is None:
            continue
        assert w["change"] in ("decision", "now", None) and (w["change"] or w["why_not"]), c["id"]
        assert (w["proposal_id"] is not None) == (w["change"] == "decision")
        print(c["id"], c["stage"], w["change"], w["why_not"])
        if w["change"] == "now":
            r = change(client, c["id"], 50 if w["now_pct"] != 50 else 60)
            assert r.status_code == 200, r.text
            letter = pending(client, "demand_issue", c["id"])
            assert letter["output"]["proposal"]["amount_minor"] == get(client, f"/cases/{c['id']}")["recoverable_minor"]
