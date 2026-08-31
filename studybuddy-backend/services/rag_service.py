"""RAG service - PDF processing and retrieval"""
from pathlib import Path

import fitz
from langchain_text_splitters import RecursiveCharacterTextSplitter
from langchain_community.embeddings import HuggingFaceEmbeddings
from langchain_community.vectorstores import FAISS

VECTORSTORE_DIR = Path("vectorstore")
CHUNK_SIZE = 500
CHUNK_OVERLAP = 50
EMBEDDING_MODEL = "sentence-transformers/all-MiniLM-L6-v2"

_embeddings = None
_text_splitter = None


def _get_embeddings():
    global _embeddings
    if _embeddings is None:
        _embeddings = HuggingFaceEmbeddings(model_name=EMBEDDING_MODEL)
    return _embeddings


def _get_text_splitter():
    global _text_splitter
    if _text_splitter is None:
        _text_splitter = RecursiveCharacterTextSplitter(
            chunk_size=CHUNK_SIZE, chunk_overlap=CHUNK_OVERLAP
        )
    return _text_splitter


def extract_pdf_text(file_path: str) -> str:
    """Extract plain text from a PDF file."""
    doc = fitz.open(file_path)
    text = ""
    for page in doc:
        text += page.get_text()
    doc.close()
    return text.strip()


def process_pdf(file_path: str, student_id: str) -> str:
    """Extract text from PDF, chunk, save FAISS index, return first 300 chars as summary."""
    text = extract_pdf_text(file_path)

    if not text.strip():
        return ""

    summary = text.strip()[:300]

    chunks = _get_text_splitter().create_documents([text])
    if not chunks:
        return summary

    student_dir = VECTORSTORE_DIR / student_id
    student_dir.mkdir(parents=True, exist_ok=True)
    index_path = student_dir / "index.faiss"

    if index_path.exists():
        vectorstore = FAISS.load_local(
            str(student_dir), _get_embeddings(), allow_dangerous_deserialization=True
        )
        vectorstore.add_documents(chunks)
    else:
        vectorstore = FAISS.from_documents(chunks, _get_embeddings())

    vectorstore.save_local(str(student_dir))
    return summary


def rebuild_student_index(student_id: str, file_paths: list[str]) -> None:
    """Rebuild a student's FAISS index from remaining PDF files."""
    student_dir = VECTORSTORE_DIR / student_id
    student_dir.mkdir(parents=True, exist_ok=True)

    documents = []
    for raw_path in file_paths:
        file_path = Path(raw_path)
        if not file_path.exists():
            continue

        text = extract_pdf_text(str(file_path))
        if not text:
            continue

        documents.extend(_get_text_splitter().create_documents([text]))

    index_file = student_dir / "index.faiss"
    pickle_file = student_dir / "index.pkl"

    if not documents:
        if index_file.exists():
            index_file.unlink()
        if pickle_file.exists():
            pickle_file.unlink()
        return

    vectorstore = FAISS.from_documents(documents, _get_embeddings())
    vectorstore.save_local(str(student_dir))


def query_rag(question: str, student_id: str) -> str:
    """Load FAISS index, similarity search, return top 3 chunks joined. If no index, return empty string."""
    student_dir = VECTORSTORE_DIR / student_id
    index_path = student_dir / "index.faiss"

    if not index_path.exists():
        return ""

    vectorstore = FAISS.load_local(
        str(student_dir), _get_embeddings(), allow_dangerous_deserialization=True
    )
    docs = vectorstore.similarity_search(question, k=3)
    return "\n\n".join(d.page_content for d in docs)
