"""A skill a pending create makes exists in the pending queue before it exists on disk.

A batch that creates a skill and writes its reference files, or a supporting file staged after
that create, belongs to that new skill. The review page must not call those blocks stale with
"The skill no longer exists." while the create is still pending, and once the create is accepted
the reference file is still pending.
"""

import json

from conftest import home_of, skill_content

BASE = "/api/plugins/skill-review"


def _apply(root, profile, payload):
    from agent.runtime_scope import bind_profile_scope
    from tools.skill_manager_tool import apply_skill_pending
    with bind_profile_scope(home_of(root, profile), hydrate_secrets=False):
        assert json.loads(apply_skill_pending(payload))["success"]


def files(client, kind="skills"):
    return client.get(f"{BASE}/files", params={"kind": kind}).json()


def entry(client, file, profile="dev"):
    found = [f for f in files(client)["files"] if f["file"] == file and f["profile"] == profile]
    assert len(found) == 1, (file, [f["file"] for f in files(client)["files"]])
    return found[0]


def diff(client, f):
    return client.get(f"{BASE}/files/{f['profile']}/{f['subsystem']}/{f['key']}/diff").json()


def blocks(d):
    return [s["block"] for s in d["segments"] if s["type"] == "block"]


def act(client, f, block_id, verb):
    return client.post(f"{BASE}/files/{f['profile']}/{f['subsystem']}/{f['key']}/blocks/{block_id}/{verb}").json()


def create_skill(name="comfyui", category=""):
    return {"action": "create", "name": name, "content": skill_content(name), "category": category}


def write_ref(name="comfyui", path="references/workflow-values.md", content="values are variables\n"):
    return {"action": "write_file", "name": name, "file_path": path, "file_content": content}


def test_new_skill_batch_keeps_its_reference_files_pending(client, stage):
    stage("dev", {"action": "batch", "operations": [create_skill(), write_ref()]}, origin="assistant_tool")
    ref = entry(client, "comfyui/references/workflow-values.md")
    assert ref["counts"] == {"total": 1, "pending": 1, "stale": 0, "conflict": 0}
    b = blocks(diff(client, ref))[0]
    assert b["state"] == "pending" and b["can_accept"] is True and b["reason"] is None
    assert b["removed"] == [] and [r["text"] for r in b["added"]] == ["values are variables"]
    assert entry(client, "comfyui/SKILL.md")["counts"]["pending"] == 1


def test_a_reference_staged_after_its_skill_create_is_not_stale(client, stage):
    stage("dev", create_skill(), origin="assistant_tool")
    stage("dev", write_ref(), origin="assistant_tool")
    ref = entry(client, "comfyui/references/workflow-values.md")
    assert ref["counts"]["pending"] == 1 and ref["counts"]["stale"] == 0
    assert blocks(diff(client, ref))[0]["state"] == "pending"


def test_a_created_skill_under_a_category_resolves_its_reference(client, stage):
    stage("dev", {"action": "batch", "operations": [create_skill(category="mlops"), write_ref()]},
          origin="assistant_tool")
    ref = entry(client, "comfyui/references/workflow-values.md")
    assert blocks(diff(client, ref))[0]["state"] == "pending"


def test_bad_reference_path_is_still_stale_for_a_pending_skill(client, stage, tmp_path):
    (tmp_path / "secret.txt").write_text("TOP SECRET\n")
    stage("dev", {"action": "batch", "operations": [
        create_skill(), write_ref(path="../../../../../secret.txt")]}, origin="assistant_tool")
    for f in files(client)["files"]:
        for b in blocks(diff(client, f)):
            if ".." in f["file"]:
                assert b["state"] == "stale" and b["can_accept"] is False
        assert "TOP SECRET" not in json.dumps(diff(client, f))


def test_accepting_the_create_keeps_the_reference_pending(client, stage):
    stage("dev", {"action": "batch", "operations": [create_skill(), write_ref()]}, origin="assistant_tool")
    skill = entry(client, "comfyui/SKILL.md")
    assert act(client, skill, blocks(diff(client, skill))[0]["id"], "accept")["status"] == "applied"
    ref = entry(client, "comfyui/references/workflow-values.md")
    assert ref["counts"]["pending"] == 1 and ref["counts"]["stale"] == 0
    b = blocks(diff(client, ref))[0]
    assert b["state"] == "pending"
    assert act(client, ref, b["id"], "accept")["status"] == "applied"


def test_rejecting_the_create_makes_the_reference_stale(client, stage):
    """The reference only holds while its create is pending: drop the create and it is stale."""
    stage("dev", create_skill(), origin="assistant_tool")
    stage("dev", write_ref(), origin="assistant_tool")
    skill = entry(client, "comfyui/SKILL.md")
    assert act(client, skill, blocks(diff(client, skill))[0]["id"], "reject")["status"] == "rejected"
    ref = entry(client, "comfyui/references/workflow-values.md")
    b = blocks(diff(client, ref))[0]
    assert b["state"] == "stale" and b["can_accept"] is False
    assert "no longer exists" in b["reason"]


def test_a_skill_that_never_existed_stays_stale(client, stage):
    stage("dev", write_ref(name="ghost"), origin="assistant_tool")
    ref = entry(client, "ghost/references/workflow-values.md")
    b = blocks(diff(client, ref))[0]
    assert b["state"] == "stale" and "The skill no longer exists." in b["reason"]


def test_accepting_a_reference_before_its_create_fails_and_keeps_it_staged(client, stage):
    """Hermes creates the skill first: a reference accepted while its create is still pending is
    refused, the record is left as it was, and the block stays pending."""
    stage("dev", {"action": "batch", "operations": [create_skill(), write_ref()]}, origin="assistant_tool")
    ref = entry(client, "comfyui/references/workflow-values.md")
    b = blocks(diff(client, ref))[0]
    r = act(client, ref, b["id"], "accept")
    assert r["status"] == "failed" and "comfyui" in (r["error"] or "")
    again = entry(client, "comfyui/references/workflow-values.md")
    assert again["counts"]["pending"] == 1 and blocks(diff(client, again))[0]["id"] == b["id"]
