"""Change requests: the selection-driven blocks the review page sends to the agent.

One record per sent block, kept under the profile's plugin-data folder. The routes store, list and
delete them; the desktop half is what sends the same block to the agent.
"""

import json

BASE = "/api/plugins/skill-review/requests"


def _body(**over):
    base = {"kind": "change", "profile": "dev", "subsystem": "memory", "key": "0123456789abcdef",
            "file": "MEMORY.md", "ranges": [{"start": 4, "end": 6, "text": "Uses metric units"}],
            "text": "Say it as metres and kilograms instead.", "summary": "", "sent": True}
    base.update(over)
    return base


def test_store_one_request_and_list_it(client):
    posted = client.post(BASE, json=_body()).json()
    assert posted["status"] == "stored"
    rec = posted["request"]
    assert rec["id"] and rec["kind"] == "change" and rec["profile"] == "dev"
    assert rec["subsystem"] == "memory" and rec["file"] == "MEMORY.md"
    assert rec["ranges"][0]["start"] == 4 and rec["ranges"][0]["end"] == 6
    assert rec["text"].startswith("Say it as") and rec["sent"] is True and rec["sent_error"] is None
    listed = client.get(BASE).json()
    assert listed["total"] == 1 and listed["items"][0]["id"] == rec["id"]


def test_list_is_newest_first_across_profiles(client):
    a = client.post(BASE, json=_body(text="first")).json()["request"]
    b = client.post(BASE, json=_body(profile="default", text="second")).json()["request"]
    items = client.get(BASE).json()["items"]
    assert [i["id"] for i in items] == [b["id"], a["id"]]
    assert {i["profile"] for i in items} == {"dev", "default"}


def test_a_request_keeps_every_quoted_range_of_one_send(client):
    ranges = [{"start": 1, "end": 2, "text": "alpha"}, {"start": 9, "end": 9, "text": "beta"}]
    rec = client.post(BASE, json=_body(ranges=ranges)).json()["request"]
    assert [r["text"] for r in rec["ranges"]] == ["alpha", "beta"]
    assert rec["ranges"][1]["start"] == 9 and rec["ranges"][1]["end"] == 9


def test_annotate_kind_and_bad_kind(client):
    rec = client.post(BASE, json=_body(kind="annotate", text="Leave this line alone.")).json()["request"]
    assert rec["kind"] == "annotate"
    assert client.post(BASE, json=_body(kind="rewrite")).status_code == 400


def test_missing_or_empty_parts_are_refused(client):
    assert client.post(BASE, json=_body(ranges=[])).status_code == 400
    assert client.post(BASE, json=_body(ranges=[{"start": 1, "text": "  "}])).status_code == 400
    assert client.post(BASE, json=_body(text="   ")).status_code == 400
    assert client.post(BASE, json=_body(file="")).status_code == 400
    assert client.post(BASE, json=_body(subsystem="identity")).status_code == 400
    assert client.post(BASE, json=_body(key="bad key")).status_code == 400


def test_a_range_with_end_before_start_is_refused(client):
    assert client.post(BASE, json=_body(ranges=[{"start": 6, "end": 4, "text": "x"}])).status_code == 400
    assert client.post(BASE, json=_body(ranges=[{"start": 0, "text": "x"}])).status_code == 400


def test_unknown_profile_is_404(client):
    assert client.post(BASE, json=_body(profile="nope")).status_code == 404


def test_a_failed_handoff_is_stored_with_its_reason(client):
    rec = client.post(BASE, json=_body(sent=False, sent_error="No chat is open to receive it.")).json()["request"]
    assert rec["sent"] is False and rec["sent_error"] == "No chat is open to receive it."


def test_delete_removes_one_record_and_is_idempotent(client):
    a = client.post(BASE, json=_body(text="one")).json()["request"]
    client.post(BASE, json=_body(text="two"))
    assert client.delete(f"{BASE}/{a['id']}").json()["status"] == "deleted"
    assert client.delete(f"{BASE}/{a['id']}").json()["status"] == "already_handled"
    assert client.get(BASE).json()["total"] == 1


def test_bad_request_id_is_400(client):
    assert client.delete(f"{BASE}/not-an-id").status_code == 400


def test_requests_are_kept_in_the_profiles_plugin_data(client, root):
    rec = client.post(BASE, json=_body()).json()["request"]
    path = root / "plugin-data" / "skill-review" / "requests.json"
    assert path.exists()
    rows = json.loads(path.read_text())
    assert [r["id"] for r in rows] == [rec["id"]]


def test_text_and_range_limits_are_enforced(client):
    assert client.post(BASE, json=_body(text="x" * 32001)).status_code == 413
    assert client.post(BASE, json=_body(ranges=[{"start": 1, "text": "x" * 8001}])).status_code == 413
    too_many = [{"start": i, "text": "x"} for i in range(1, 42)]
    assert client.post(BASE, json=_body(ranges=too_many)).status_code == 400
