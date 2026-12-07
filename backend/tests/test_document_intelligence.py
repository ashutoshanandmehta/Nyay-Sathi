"""Comprehensive tests for the Document Intelligence Layer."""

from __future__ import annotations

import io
import json
import zipfile

from docx import Document as DocxDocument
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw
from reportlab.pdfgen.canvas import Canvas

from app.agent.contracts import AgentAnswer, AgentTask, AnswerClaim
from app.agent.provider import ResponsesProvider
from app.agent.runner import PrimaryAgent
from app.answers.evidence import EvidenceRegistry
from app.config import Settings
from app.documents.analyzer import analyze_deterministic, detect_privacy_flags
from app.documents.contracts import VisionPageExtraction, VisualCue
from app.documents.preprocessing import detect_mime_type, is_safe_docx_zip, normalize_image_bytes
from app.documents.retrieval import CrossLingualDocumentSearch, chunk_document
from app.documents.vision import VisionDocumentExtractor
from app.rag.retrieval import HybridRetriever
from app.routing.segments import segment_message
from app.services.documents import extract_document

from .conftest import create_case


def _make_docx_bytes() -> bytes:
    doc = DocxDocument()
    doc.add_heading("Leave and License Rent Agreement", level=1)
    doc.add_paragraph("Landlord: Rajesh Sharma")
    doc.add_paragraph("Tenant: Priya Verma")
    doc.add_paragraph("Security deposit of ₹50,000 paid on 01/05/2026. Notice period of 30 days applies.")
    table = doc.add_table(rows=2, cols=2)
    table.rows[0].cells[0].text = "Item"
    table.rows[0].cells[1].text = "Amount"
    table.rows[1].cells[0].text = "Monthly Rent"
    table.rows[1].cells[1].text = "₹18,000"
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def _make_image_bytes(fmt: str = "PNG", size: tuple[int, int] = (640, 480)) -> bytes:
    img = Image.new("RGB", size, "white")
    draw = ImageDraw.Draw(img)
    draw.rectangle([20, 20, size[0] - 20, size[1] - 20], outline="black", width=4)
    draw.line([40, 120, size[0] - 40, 120], fill="black", width=3)
    buf = io.BytesIO()
    img.save(buf, format=fmt)
    return buf.getvalue()


class _FakeResponse:
    def __init__(self, text_payload: str):
        self._data = {
            "status": "completed",
            "output": [
                {
                    "type": "message",
                    "content": [{"type": "output_text", "text": text_payload}],
                }
            ],
        }

    def model_dump(self, **_kwargs):
        return self._data


class _FakeVisionClient:
    def __init__(self, vision_payload: VisionPageExtraction):
        self.calls: list[dict] = []
        self._payload = vision_payload
        self.responses = self

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def create(self, **kwargs):
        self.calls.append(kwargs)
        return _FakeResponse(self._payload.model_dump_json())


def test_docx_upload_extracts_headings_tables_and_blocks_macro_or_generic_zip(client):
    cid = create_case(client)
    docx_bytes = _make_docx_bytes()
    assert is_safe_docx_zip(docx_bytes) is True
    assert detect_mime_type(docx_bytes, None) == (
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    )

    up = client.post(
        f"/api/conversations/{cid}/attachments",
        files={
            "file": (
                "rent-agreement.docx",
                docx_bytes,
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
    )
    assert up.status_code == 200, up.text
    body = up.json()
    assert body["extraction_status"] == "complete"
    assert "## Leave and License Rent Agreement" in body["extracted_text"]
    assert "| Monthly Rent | ₹18,000 |" in body["extracted_text"]
    assert body["analysis"]["document_type"] == "agreement_contract"
    assert any(f["key"] == "amount" for f in body["analysis"]["extracted_fields"])
    assert "written_agreement" in body["analysis"]["checklist_tags"]

    # Generic zip archive must still be blocked by the security gate.
    zip_buf = io.BytesIO()
    with zipfile.ZipFile(zip_buf, "w") as zf:
        zf.writestr("readme.txt", "not a docx")
    bad_zip = client.post(
        f"/api/conversations/{cid}/attachments",
        files={"file": ("bundle.zip", zip_buf.getvalue(), "application/zip")},
    )
    assert bad_zip.status_code == 422

    # Macro-enabled docx containing vbaProject.bin must also be blocked.
    macro_buf = io.BytesIO()
    with zipfile.ZipFile(macro_buf, "w") as zf:
        zf.writestr("[Content_Types].xml", "<Types/>")
        zf.writestr("word/document.xml", "<w:document/>")
        zf.writestr("word/vbaProject.bin", b"malicious-macro")
    assert is_safe_docx_zip(macro_buf.getvalue()) is False
    bad_macro = client.post(
        f"/api/conversations/{cid}/attachments",
        files={"file": ("macro.docx", macro_buf.getvalue(), "application/octet-stream")},
    )
    assert bad_macro.status_code == 422


def test_webp_image_normalization_preview_endpoint_and_owner_isolation(client, isolated_app):
    cid = create_case(client)
    webp_bytes = _make_image_bytes("WEBP", size=(800, 600))
    assert detect_mime_type(webp_bytes, None) == "image/webp"

    _, clean_bytes, quality = normalize_image_bytes(webp_bytes, "image/webp", max_edge=512)
    assert clean_bytes
    assert quality["resized"] is True
    assert max(quality["normalized_size"]["width"], quality["normalized_size"]["height"]) == 512

    up = client.post(
        f"/api/conversations/{cid}/attachments",
        files={"file": ("defect-photo.webp", webp_bytes, "image/webp")},
    )
    assert up.status_code == 200, up.text
    att_id = up.json()["id"]

    # Owner can view decrypted image preview.
    preview = client.get(f"/api/conversations/{cid}/attachments/{att_id}/preview")
    assert preview.status_code == 200
    assert preview.headers["content-type"].startswith("image/webp")

    # Different owner gets 404.
    stranger = TestClient(isolated_app)
    stranger.get("/api/bootstrap")
    assert stranger.get(f"/api/conversations/{cid}/attachments/{att_id}/preview").status_code == 404


def test_vision_extractor_reads_whatsapp_and_upi_screenshots(tmp_path):
    settings = Settings(openai_api_key="test-key", chroma_path=tmp_path / "chroma")
    expected = VisionPageExtraction(
        extracted_text=(
            "[Other Party] 10:14 AM: Your refund of ₹4,999 is under process.\n"
            "[User] 10:16 AM: It has been 14 days, UTR 428910293847 still not credited."
        ),
        layout_type="chat_screenshot",
        readability="legible",
        language_detected="en",
        visual_cues=[
            VisualCue(kind="chat_bubbles", page=1, description="WhatsApp conversation between buyer and seller")
        ],
    )
    fake_client = _FakeVisionClient(expected)
    extractor = VisionDocumentExtractor(settings, factory=lambda **_kw: fake_client)

    img_bytes = _make_image_bytes("PNG", size=(720, 1280))
    text, status, meta = extract_document(
        img_bytes,
        "image/png",
        10,
        settings=settings,
        filename="whatsapp-chat.png",
        vision_extractor=extractor,
    )
    assert status == "vision_complete"
    assert "UTR 428910293847" in text
    assert meta["pages"][0]["method"] == "vision_llm"
    assert fake_client.calls[0]["input"][0]["content"][1]["type"] == "input_image"

    analysis = analyze_deterministic(
        filename="whatsapp-chat.png",
        mime_type="image/png",
        extracted_text=text,
        extraction_status=status,
        metadata=meta,
    )
    assert analysis.document_type in {"whatsapp_or_chat_screenshot", "upi_bank_statement"}
    assert any(f.key == "utr_reference" and f.value == "428910293847" for f in analysis.extracted_fields)
    assert any(c.kind == "chat_bubbles" for c in analysis.visual_cues)


def test_hybrid_pdf_page_merges_native_text_and_embedded_visual_content(tmp_path):
    # Create a PDF page with short header text AND an embedded PNG image -> classified as hybrid.
    pdf_buf = io.BytesIO()
    c = Canvas(pdf_buf)
    c.drawString(40, 760, "Order Receipt Header - Page 1")
    img_path = tmp_path / "embedded.png"
    img_path.write_bytes(_make_image_bytes("PNG", size=(300, 200)))
    c.drawImage(str(img_path), 40, 480, width=220, height=150)
    c.showPage()
    c.save()

    settings = Settings(openai_api_key="test-key", chroma_path=tmp_path / "chroma")
    vision_out = VisionPageExtraction(
        extracted_text="UPI Payment Successful ₹3,450 UTR 998877665544",
        layout_type="payment_screenshot",
        readability="legible",
        language_detected="en",
    )
    extractor = VisionDocumentExtractor(settings, factory=lambda **_kw: _FakeVisionClient(vision_out))
    text, status, meta = extract_document(
        pdf_buf.getvalue(),
        "application/pdf",
        10,
        pdf_engine="pymupdf",
        settings=settings,
        filename="hybrid-receipt.pdf",
        vision_extractor=extractor,
    )
    assert status == "complete"
    assert "Order Receipt Header - Page 1" in text
    assert "UTR 998877665544" in text
    assert meta["pages"][0]["page_kind"] == "hybrid"
    assert meta["pages"][0]["method"] == "hybrid_vision_llm"


def test_pii_detection_masks_aadhaar_pan_and_never_logs_raw_values(client, isolated_app):
    raw_text = (
        "Tax Invoice #INV-2026-88\n"
        "Seller: QuickKart Retail Pvt Ltd\n"
        "Date: 15/10/2026\n"
        "Total Amount: ₹12,500\n"
        "Customer Aadhaar: 4321 8765 9988\n"
        "PAN: ABCDE1234F\n"
    )
    flags = detect_privacy_flags(raw_text)
    kinds = {f.kind: f.masked_sample for f in flags}
    assert kinds["aadhaar"] == "XXXX-XXXX-9988"
    assert kinds["pan"].endswith("X") and "ABCDE1234F" not in kinds["pan"]

    cid = create_case(client)
    up = client.post(
        f"/api/conversations/{cid}/attachments",
        files={"file": ("invoice.txt", raw_text.encode(), "text/plain")},
    )
    assert up.status_code == 200
    assert up.json()["analysis"]["document_type"] == "invoice_receipt"
    assert len(up.json()["analysis"]["privacy_flags"]) >= 2

    # Security audit log must record only counts, never raw Aadhaar or PAN.
    audit_blob = json.dumps(isolated_app.state.db.security_audit_events(20))
    assert "4321 8765 9988" not in audit_blob
    assert "ABCDE1234F" not in audit_blob


def test_document_memory_reconciliation_flags_contradiction_stages_proposals_and_reanalyzes(client):
    cid = create_case(client)
    # First establish user-reported amount = 18000 in CaseMemory via normal turn.
    turn = client.post(
        f"/api/conversations/{cid}/turns",
        json={
            "content": "Defective phone cost ₹18,000 and seller refused refund",
            "request_id": "doc-reconcile-1",
            "language": "en",
            "attachment_ids": [],
        },
    )
    assert turn.status_code == 200

    # Now upload an invoice showing ₹10,500 + Order ID + Invoice Number.
    invoice_text = (
        "TAX INVOICE\n"
        "Invoice No: INV-4411\n"
        "Order ID: OD99887766\n"
        "Date: 02/11/2026\n"
        "Seller: Apex Electronics\n"
        "Total Amount: ₹10,500\n"
    )
    up = client.post(
        f"/api/conversations/{cid}/attachments",
        files={"file": ("apex-invoice.txt", invoice_text.encode(), "text/plain")},
    )
    assert up.status_code == 200, up.text
    payload = up.json()
    att_id = payload["id"]

    # Contradiction detected without silently overwriting user's existing amount fact.
    assert payload["contradictions_detected"]
    assert "order_id" in payload["proposed_fact_keys"]
    assert "invoice_number" in payload["proposed_fact_keys"]

    detail = client.get(f"/api/conversations/{cid}").json()
    assert detail["case_memory"]["facts"]["amount"]["value"] == "18000"
    assert any(
        c.get("source_document_id") == att_id and c.get("field_key") == "amount"
        for c in detail["case_memory"]["contradictions"]
    )
    assert any(
        p["message_id"] == f"doc:{att_id}" and "order_id" in p["proposed_facts"]
        for p in detail["case_proposals"]
    )

    # Editing text via PATCH re-runs structured analysis and updates fields.
    patched = client.patch(
        f"/api/conversations/{cid}/attachments/{att_id}",
        json={"extracted_text": "TAX INVOICE\nOrder ID: OD11223344\nTotal Amount: ₹18,000\n"},
    )
    assert patched.status_code == 200
    assert any(
        f["key"] == "order_id" and f["value"] == "OD11223344"
        for f in patched.json()["analysis"]["extracted_fields"]
    )

    # Explicit reanalyze endpoint works cleanly.
    reanalyzed = client.post(f"/api/conversations/{cid}/attachments/{att_id}/reanalyze")
    assert reanalyzed.status_code == 200
    assert reanalyzed.json()["attachment_id"] == att_id


def test_cross_lingual_retrieval_and_evidence_registry_distinct_chunk_ids():
    # Two distinct paragraphs on page 1 -> must NOT collide in EvidenceRegistry.
    long_p1 = "Paragraph A: " + ("Seller terms and general warranty details. " * 30)
    long_p2 = "Paragraph B: UPI Bank Statement — Debited INR 4,999 on 12 Oct 2026 via UTR 556677889900."
    full_text = f"{long_p1}\n\n{long_p2}"
    doc = {
        "id": "att-multi-chunk",
        "filename": "statement.pdf",
        "extraction_status": "complete",
        "extracted_text": full_text,
        "metadata_json": json.dumps(
            {"pages": [{"page": 1, "start": 0, "end": len(full_text), "method": "pdf_text"}]}
        ),
        "analysis": {"document_type": "upi_bank_statement", "summary": "Bank statement showing debit"},
    }
    chunks = chunk_document(doc, target_chars=600, max_chars=900)
    assert len(chunks) >= 2
    assert len({c["start"] for c in chunks}) == len(chunks)

    # Hinglish query must surface the English UPI/debit chunk first!
    hits = CrossLingualDocumentSearch().search(
        "mera paisa kab kata tha? khata check karo", [doc], limit=4
    )
    assert hits
    assert "Debited INR 4,999" in hits[0]["text"]

    # EvidenceRegistry must keep every chunk from page 1 under distinct keys (no collision!).
    registry = EvidenceRegistry(
        {
            "current_message": "mera paisa kab kata tha?",
            "message_id": "m1",
            "passages": [],
            "memory": {"version": 1, "facts": {}},
            "context": {
                "relevant_evidence": chunks,
                "document_summaries": [{"document_id": doc["id"], "filename": doc["filename"], "summary": "Bank statement"}],
            },
        }
    )
    doc_keys = [k for k in registry.entries if k.startswith("document:att-multi-chunk:1:")]
    assert len(doc_keys) == len(chunks)
    assert "document:att-multi-chunk:summary" in registry.entries


def test_primary_agent_read_case_document_tool_and_consent_isolation(tmp_path):
    settings = Settings(
        openai_api_key="test-key",
        database_path=tmp_path / "db.sqlite3",
        chroma_path=tmp_path / "chroma",
    )
    retriever = HybridRetriever(settings)

    class ToolCallingProvider:
        def __init__(self):
            self.round = 0
            self.saw_has_documents = []
            self.tool_outputs = []

        def complete(self, items, instructions, budget, *, review=False, has_documents=False, stage="primary", **kwargs):
            if stage == "routing" or kwargs.get("schema") is not None and kwargs["schema"].__name__ == "RouteDecision":
                from app.agent.contracts import RouteDecision

                return (
                    [],
                    [],
                    RouteDecision(
                        route="fast",
                        reason="Uploaded lease is available for direct inspection.",
                        existing_evidence_sufficient=True,
                        applicability_uncertain=False,
                    ),
                )
            if review:
                from app.agent.contracts import AgentReview, ClaimVerdict

                return (
                    [],
                    [],
                    AgentReview(
                        claims=[
                            ClaimVerdict(
                                claim_id="c1",
                                support="supported",
                                reason="Document quote verified",
                                requires_public_evidence=False,
                            )
                        ],
                        primary_question_answered=True,
                        next_action_useful=True,
                    ),
                )
            self.round += 1
            self.saw_has_documents.append(has_documents)
            if self.round == 1:
                return (
                    [
                        {
                            "type": "function_call",
                            "call_id": "call-doc-1",
                            "name": "read_case_document",
                            "arguments": json.dumps(
                                {"document_id": "att-1", "page_start": 2, "page_end": 2}
                            ),
                        }
                    ],
                    [
                        {
                            "type": "function_call",
                            "call_id": "call-doc-1",
                            "name": "read_case_document",
                            "arguments": json.dumps(
                                {"document_id": "att-1", "page_start": 2, "page_end": 2}
                            ),
                        }
                    ],
                    None,
                )
            self.tool_outputs.append(items[-1]["output"])
            segs = segment_message("Check page 2 clause")
            return (
                [],
                [],
                AgentAnswer(
                    central_question="Check page 2 clause",
                    tasks=[
                        AgentTask(
                            task_id="task-1",
                            title="Inspect page 2",
                            intent="evidence",
                            domain="tenancy",
                            case_link="existing",
                            source_segment_ids=[segs[0]["id"]],
                        )
                    ],
                    claims=[
                        AnswerClaim(
                            claim_id="c1",
                            task_id="task-1",
                            kind="practical",
                            block_type="direct_answer",
                            grounding="practical_precaution",
                            text="Page 2 states a 30-day written notice period for vacating the flat.",
                            evidence_ids=["document:att-1:2:31"],
                        )
                    ],
                ),
            )

    provider = ToolCallingProvider()
    agent = PrimaryAgent(settings, retriever, provider=provider)
    page1 = "Page 1: Cover and party names."
    page2 = "Page 2: Clause 9 requires 30-day written notice before vacating."
    full = f"{page1}\n{page2}"
    state = {
        "request_id": "req-doc-tool",
        "owner_id": "owner-1",
        "conversation_id": "conv-1",
        "message_id": "msg-1",
        "current_message": "Check page 2 clause",
        "language": "en",
        "memory": {"version": 1, "domain": "tenancy", "facts": {}},
        "summary": "",
        "passages": [],
        "context": {
            "relevant_evidence": [],
            "document_summaries": [
                {"document_id": "att-1", "filename": "lease.pdf", "document_type": "agreement_contract", "summary": "2-page lease"}
            ],
        },
        "authorized_documents": [
            {
                "id": "att-1",
                "filename": "lease.pdf",
                "mime_type": "application/pdf",
                "extraction_status": "complete",
                "extracted_text": full,
                "metadata_json": json.dumps(
                    {
                        "pages": [
                            {"page": 1, "start": 0, "end": len(page1), "method": "pdf_text"},
                            {"page": 2, "start": len(page1) + 1, "end": len(full), "method": "pdf_text"},
                        ]
                    }
                ),
            }
        ],
    }
    result = agent.invoke(state, "thread-doc-tool")
    assert provider.saw_has_documents[0] is True
    assert provider.tool_outputs
    parsed_tool = json.loads(provider.tool_outputs[0])
    assert parsed_tool["status"] == "ok"
    assert "30-day written notice" in parsed_tool["excerpts"][0]["text"]
    assert "30-day written notice" in result["response"]

    # Attempting to read an unauthorized / withheld document ID is cleanly blocked.
    blocked, visual = agent._read_case_document(
        state,
        req=__import__("app.documents.contracts", fromlist=["DocumentReadRequest"]).DocumentReadRequest(
            document_id="att-withheld-99"
        ),
    )
    assert blocked["status"] == "not_found_or_withheld"
    assert visual is None
