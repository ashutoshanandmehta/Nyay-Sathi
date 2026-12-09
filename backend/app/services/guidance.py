"""Published-answer progress references; kept compatible with the web/Edge guidance contract."""

import hashlib
import json
import re
import uuid
from typing import Any


def guidance_parts(content: str) -> list[dict[str, Any]]:
    parts = []
    for paragraph in re.split(r"\n\s*\n", content.strip()):
        if not paragraph:
            continue
        matches = [
            re.match(r"^\s*(?:[-*•]|\d+[.)])\s+(.+)$", line) for line in paragraph.split("\n")
        ]
        texts = [match[1] for match in matches] if all(matches) else [paragraph]
        for text in texts:
            parts.append(
                {
                    "content": text,
                    "trackable": 2 <= len(text) <= 300
                    and not re.search(r"[\n\r]", text)
                    and not re.match(r"^\s*(?:#|>|```|\||---)", text),
                }
            )
    return parts


def guided_step(message: dict, block_id: str, item_index: int) -> str | None:
    meta = message.get("metadata") or {}
    verification = meta.get("verification") or {}
    if (
        message.get("role") != "assistant"
        or message.get("status") != "complete"
        or not (verification.get("passed") is True or verification.get("publication_safe") is True)
        or meta.get("publication_status") in {"withheld", "failed", "pending"}
    ):
        return None
    for block in meta.get("resolution_blocks") or []:
        if (
            block.get("block_id") != block_id
            or block.get("block_type") not in {"immediate_actions", "evidence_checklist"}
            or block.get("grounding")
            not in {"reported_by_user", "practical_precaution", "verified_legal_source"}
            or block.get("publication_status", "approved") not in {"approved", "partial"}
            or not isinstance(block.get("content"), str)
        ):
            continue
        parts = guidance_parts(block["content"])
        if 0 <= item_index < len(parts) and parts[item_index]["trackable"]:
            return parts[item_index]["content"]
    return None


def guided_action_id(owner_id: str, cid: str, ref: dict, text: str) -> str:
    value = [
        "nyay.guided.v1",
        owner_id,
        cid,
        ref["message_id"],
        ref["block_id"],
        ref["item_index"],
        text,
    ]
    digest = hashlib.sha256(
        json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()
    ).hexdigest()
    return str(uuid.UUID(hex=digest[:32]))
