import json

import pytest
from fastapi.testclient import TestClient

from app.services.guidance import guidance_parts

from .conftest import create_case


def seed_answer(
    client, *, role="assistant", status="complete", safe=True, grounding="practical_precaution"
):
    cid = create_case(client)
    message = client.app.state.db.add_message(
        cid,
        role,
        "Offline refund fixture",
        None,
        status,
        {
            "verification": {"publication_safe": safe},
            "resolution_blocks": [
                {
                    "block_id": "block-actions",
                    "block_type": "immediate_actions",
                    "grounding": grounding,
                    "content": "1. Save the order confirmation.\n2. Keep the reply, if available.",
                }
            ],
        },
    )
    return cid, {
        "message_id": message["id"],
        "block_id": "block-actions",
        "item_index": 0,
        "status": "completed",
    }


def test_guided_progress_is_persisted_idempotent_and_never_a_submission(client):
    cid, body = seed_answer(client)
    url = f"/api/conversations/{cid}/guided-actions"
    first = client.post(url, json={**body, "title": "Invented legal instruction"})
    assert first.status_code == 200
    record = first.json()
    assert record["title"] == "Save the order confirmation."
    assert json.loads(record["notes"])["kind"] == "guided_step"
    retry = client.post(url, json=body)
    assert retry.status_code == 200
    assert retry.json()["id"] == record["id"]
    assert retry.json()["created_at"] == record["created_at"]
    undone = client.post(url, json={**body, "status": "pending"})
    assert undone.json()["id"] == record["id"]
    detail = client.get(f"/api/conversations/{cid}").json()
    assert len(detail["user_actions"]) == 1
    assert detail["user_actions"][0]["status"] == "pending"
    assert detail["submission_steps"] == []


@pytest.mark.parametrize(
    "changes",
    [
        {"safe": False},
        {"role": "user"},
        {"status": "failed"},
        {"grounding": "requires_confirmation"},
    ],
)
def test_only_published_preparation_can_be_tracked(client, changes):
    cid, body = seed_answer(client, **changes)
    response = client.post(f"/api/conversations/{cid}/guided-actions", json=body)
    assert response.status_code == 409
    assert client.get(f"/api/conversations/{cid}").json()["user_actions"] == []


def test_guided_progress_checks_message_membership_and_owner(client, isolated_app):
    cid, body = seed_answer(client)
    other_cid = create_case(client)
    assert (
        client.post(f"/api/conversations/{other_cid}/guided-actions", json=body).status_code == 404
    )
    with TestClient(isolated_app) as other:
        other.get("/api/bootstrap")
        other.headers.update({"X-CSRF-Token": other.cookies.get("nyay_csrf")})
        assert other.post(f"/api/conversations/{cid}/guided-actions", json=body).status_code == 404
    assert client.get(f"/api/conversations/{cid}").json()["user_actions"] == []


@pytest.mark.parametrize(
    "patch",
    [{"item_index": -1}, {"item_index": True}, {"item_index": 100}, {"status": "submitted"}],
)
def test_invalid_guided_reference_is_rejected(client, patch):
    cid, body = seed_answer(client)
    assert (
        client.post(f"/api/conversations/{cid}/guided-actions", json={**body, **patch}).status_code
        == 422
    )


def test_guided_step_requires_csrf_and_preserves_qualifications(client):
    cid, body = seed_answer(client)
    client.headers.pop("X-CSRF-Token")
    assert client.post(f"/api/conversations/{cid}/guided-actions", json=body).status_code == 403
    assert guidance_parts("1. Keep the receipt.\n   Only if available.") == [
        {"content": "1. Keep the receipt.\n   Only if available.", "trackable": False}
    ]
