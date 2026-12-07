"""Private evidence search. Callers supply only authorised case attachments."""

from app.documents.retrieval import CrossLingualDocumentSearch, chunk_document


class EvidenceSearchService:
    def __init__(self) -> None:
        self._engine = CrossLingualDocumentSearch()

    def chunks(self, document):
        return chunk_document(document)

    def search(self, query, documents, limit=8, *, query_embedding=None):
        return self._engine.search(query, documents, limit=limit, query_embedding=query_embedding)

    def read_pages(self, document, *, page_start=None, page_end=None, query=None):
        return self._engine.read_pages(
            document, page_start=page_start, page_end=page_end, query=query
        )
