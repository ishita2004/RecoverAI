"""A wrong paper is changed, replaced or removed, and the agents read the papers again. With the pretend model of test_with_model.py."""

import time

import server
from test_server import as_user, decide, get, pending, wait_stage
from test_with_model import ASKED, MODE, add, client, new_case, normal  # noqa: F401

POLICE = b"Police report (demo)\nThe van driver failed to stop at the light."
WRONG = b"Police report (demo)\nAnother accident in another town. The van driver failed to stop."


def edit(client, case, paper, action, user=1, reason="", type="", data=None):  # noqa: F811
    return client.post(f"/cases/{case}/documents/{paper}/edit", headers=as_user(user), data={"action": action, "reason": reason, "type": type},
                       files={"file": ("right.txt", data, "text/plain")} if data else None)


def papers(client, case):  # noqa: F811
    return get(client, f"/cases/{case}/papers")


def test_before_the_agents_start_a_paper_changes_freely(client, monkeypatch):  # noqa: F811
    monkeypatch.setattr(server, "START_WAIT_SECONDS", 1.5)
    case = new_case(client, "CL-EDIT-1")
    first, notes = add(client, case, "a.txt", WRONG, "text/plain", "police_report"), add(client, case, "n.txt", b"Shopping list", "text/plain", "claim_notes")
    other = add(client, case, "p.txt", b"Clause 9: the insurer may recover.", "text/plain", "photo")
    assert edit(client, case, first, "replace", user=2, data=POLICE).status_code == 403  # only the specialist
    assert edit(client, case, first, "replace").status_code == 400                      # no file
    assert "same file" in edit(client, case, first, "replace", data=WRONG).json()["error"]["message"]
    assert edit(client, case, other, "type", type="photo").status_code == 400            # nothing changes
    new = edit(client, case, first, "replace", data=POLICE).json()["document_id"]
    assert edit(client, case, notes, "remove").status_code == 200 and edit(client, case, other, "type", type="Policy").status_code == 200
    assert edit(client, case, notes, "remove").status_code == 404                       # it is gone already
    page = papers(client, case)
    assert [(f["id"], f["type"], f["read"]) for f in page["files"]] == [(new, "police_report", False), (other, "policy", False)]
    assert [(r["id"], r["new_id"], r["by"]) for r in page["removed"]] == [(first, new, "Asha Menon"), (notes, None, "Asha Menon")]
    assert client.get(f"/documents/{first}/content", headers=as_user(1)).content == WRONG  # nothing is deleted
    pending(client, "fault_split", case)
    mine = [a for a in ASKED if new in a]
    assert mine and not any("Shopping list" in a or "another town" in a for a in mine)
    assert papers(client, case)["read_again"] is None


def test_a_wrong_paper_that_stopped_the_case(client):  # noqa: F811
    MODE["eligibility"] = "not_eligible"
    case = new_case(client, "CL-EDIT-2")
    add(client, case, "a.txt", POLICE, "text/plain", "police_report")
    wrong = add(client, case, "p.txt", b"Clause 12 Waiver of recovery: we do not recover from anybody.", "text/plain", "policy")
    wait_stage(client, "stopped", case)
    MODE["eligibility"] = "eligible"
    assert client.post(f"/cases/{case}/read-again", headers=as_user(1)).status_code == 409  # nothing was changed yet
    assert "write why" in edit(client, case, wrong, "replace", data=b"Clause 9: the insurer may recover.").json()["error"]["message"]
    assert edit(client, case, wrong, "replace", reason="Policy of another customer", data=b"Clause 9: the insurer may recover.").status_code == 200
    again = papers(client, case)["read_again"]
    assert "The Find and Check agents had already read it." in again["text"] and again["why_not"] is None
    MODE["status"] = 401  # a wrong key: the answers that are there must stay
    r = client.post(f"/cases/{case}/read-again", headers=as_user(1))
    assert r.status_code == 503 and "nothing was changed" in r.json()["error"]["message"] and get(client, f"/cases/{case}")["stage"] == "stopped"
    MODE["status"] = 200
    assert client.post(f"/cases/{case}/read-again", headers=as_user(2)).status_code == 403
    assert client.post(f"/cases/{case}/read-again", headers=as_user(1)).status_code == 202
    now = get(client, f"/cases/{case}")
    assert (now["stage"], now["stop_reason"], now["parties"]) == ("detect", None, [])  # the name came from the old papers
    pending(client, "fault_split", case)
    assert papers(client, case)["read_again"] is None
    assert [p["agent"] for p in get(client, f"/cases/{case}/activity")["earlier"]] == ["detection", "eligibility"]
    said = [e for e in get(client, f"/cases/{case}/events")["items"] if e["action"] in ("document_changed", "agents_started_over")]
    assert [e["action"] for e in said] == ["agents_started_over", "document_changed"] and said[1]["details"]["reason"] == "Policy of another customer"


def test_a_letter_never_uses_a_removed_paper_and_a_sent_one_locks_the_papers(client):  # noqa: F811
    case = new_case(client, "CL-EDIT-3")
    wrong = add(client, case, "a.txt", WRONG, "text/plain", "police_report")
    assert decide(client, pending(client, "fault_split", case)).status_code == 201
    letter = pending(client, "demand_issue", case)
    new = edit(client, case, wrong, "replace", reason="Report of another accident", data=POLICE).json()["document_id"]
    assert get(client, f"/cases/{case}")["facts"] == []
    insights = get(client, f"/cases/{case}/insights")
    assert insights["cautions"][0]["key"] == "paper_changed" and insights["reason_needed"] is True
    assert decide(client, letter, reason="").status_code == 400
    refused = decide(client, letter)
    assert refused.status_code == 400 and wrong in refused.json()["error"]["message"]
    assert client.post(f"/cases/{case}/read-again", headers=as_user(1)).status_code == 202
    assert decide(client, letter).status_code == 409  # the old letter does not count any more
    second = pending(client, "fault_split", case)
    assert second["output"]["evidence"][0]["document_id"] == new and decide(client, second).status_code == 201
    assert decide(client, pending(client, "demand_issue", case)).status_code == 201
    wait_stage(client, "negotiate", case)
    assert "letter relied on" in edit(client, case, new, "remove", reason="Too late").json()["error"]["message"]
    page = papers(client, case)
    assert page["locked"] and page["read_again"] is None
    assert not [c for c in get(client, f"/cases/{case}/insights")["cautions"] if c["key"] == "paper_changed"]


def test_everything_still_opens_after_a_paper_is_gone(client):  # noqa: F811
    case = "C-1047"
    paper = next(f["id"] for f in papers(client, case)["files"] if f["type"] == "police_report" or f["read"])
    assert edit(client, case, paper, "remove", reason="Wrong case").status_code == 200
    assert "written in advance" in papers(client, case)["read_again"]["why_not"]
    assert client.post(f"/cases/{case}/read-again", headers=as_user(1)).status_code == 409
    assert client.get(f"/documents/{paper}/content", headers=as_user(1)).status_code == 200
    for path in ("", "/proposals", "/events", "/insights", "/papers", "/activity", "/valuation", "/replay", "/next", "/extras", "/letters", "/report"):
        r = client.get(f"/cases/{case}{path}", headers=as_user(1))
        assert r.status_code in (200, 404), (path, r.text)
        assert r.status_code == 200 or path == "/report", path
    assert client.get("/my-day", headers=as_user(1)).status_code == 200


def test_the_changes_are_saved(tmp_path):
    import saving
    assert {"removed", "edits", "earlier"} <= set(saving.PLAIN)
