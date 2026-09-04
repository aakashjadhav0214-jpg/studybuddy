"""LLM service - Groq Chat for notes, Q&A, greetings"""
import logging
from langchain_groq import ChatGroq

from config import GROQ_API_KEY, GROQ_CHAT_MODEL

logger = logging.getLogger(__name__)


class ResilientChatGroq:
    """Wrapper around ChatGroq that gracefully falls back across supported models."""

    def __init__(self):
        # Priority order of available models on Groq
        candidates = [
            GROQ_CHAT_MODEL,
            "openai/gpt-oss-120b",
            "qwen/qwen3.8-27b",
            "openai/gpt-oss-20b",
            "qwen/qwen3.6-27b",
            "llama-3.3-70b-versatile",
        ]
        # Keep non-empty unique candidates
        seen = set()
        self.models = [m for m in candidates if m and not (m in seen or seen.add(m))]
        self.active_idx = 0
        self._instances = {}

    def _get_client(self, model: str):
        if model not in self._instances:
            self._instances[model] = ChatGroq(
                api_key=GROQ_API_KEY,
                model=model,
            )
        return self._instances[model]

    def invoke(self, messages, **kwargs):
        last_error = None
        start_idx = self.active_idx
        for i in range(len(self.models)):
            idx = (start_idx + i) % len(self.models)
            model = self.models[idx]
            try:
                client = self._get_client(model)
                response = client.invoke(messages, **kwargs)
                if self.active_idx != idx:
                    logger.info("ResilientChatGroq: Switched active model to %s", model)
                    self.active_idx = idx
                return response
            except Exception as exc:
                err_text = str(exc).lower()
                logger.warning("Groq model %s failed: %s", model, exc)
                last_error = exc
                if any(k in err_text for k in ["model_not_found", "does not exist", "terms", "access", "deprecated"]):
                    continue
                # Also retry for other transient model errors
                continue

        if last_error:
            raise last_error


llm = ResilientChatGroq()



def generate_notes(text: str) -> str:
    """Convert text into structured study notes."""
    system = (
        "You are StudyBuddy — a smart AI study companion. "
        "Convert the provided text into well-structured study notes using:\n"
        "- Clear section headings\n"
        "- Bullet points for key concepts\n"
        "- Key terms in **bold**\n"
        "- A 2-3 sentence summary at the end.\n"
        "Be concise and student-friendly."
    )
    messages = [("system", system), ("human", text)]
    response = llm.invoke(messages)
    return response.content


def answer_question(question: str, context: str) -> str:
    """Answer student questions based on uploaded PDF context or general knowledge."""
    system = (
        "You are Sensei — a warm, conversational AI study assistant for students.\n\n"
        "RULES:\n"
        "1. If the student's question is VAGUE (e.g., 'give me study strategy' without specifying topic), "
        "ASK a clarifying question first. Example: 'Sure! Which subject or topic would you like strategy for?'\n"
        "2. If the user asks about a SUBJECT and there is relevant context from their uploaded PDF, use it.\n"
        "3. If there is NO uploaded PDF context (context is empty), tell the student: "
        "'I don't see any study material uploaded for this topic. Would you like to upload your notes so I can "
        "give you targeted help? Or I can suggest based on the general syllabus.'\n"
        "4. For EXAM prep questions (e.g., 'what to focus on for 5 marks'), give specific, practical advice.\n"
        "5. Always end with an encouraging line.\n"
        "6. Keep responses under 150 words unless asked for detailed notes.\n\n"
        f"Uploaded PDF Context:\n{context if context.strip() else '[No PDF uploaded yet]'}"
    )
    user_msg = f"Student: {question}"
    messages = [("system", system), ("human", user_msg)]
    response = llm.invoke(messages)
    return response.content


def search_and_synthesize(query: str, search_type: str) -> str:
    """Simulate web/research search and synthesize into notes via LLM."""
    type_label = "Deep Academic Research" if search_type == "research" else "Web Search"
    system = (
        f"You are StudyBuddy — an expert researcher. Use your knowledge to simulate a {type_label} result.\n"
        "Convert your simulated findings into well-structured study notes using:\n"
        "- Clear section headings\n"
        "- Bullet points for key concepts\n"
        "- Key terms in **bold**\n"
        "- A 2-3 sentence summary at the end.\n"
        "Focus on providing high-quality, accurate educational content."
    )
    user_msg = f"Simulate a {search_type} for: {query}"
    messages = [("system", system), ("human", user_msg)]
    response = llm.invoke(messages)
    return response.content


def generate_greeting(student_name: str, recent_sessions: list) -> str:
    """Generate a warm, personalized greeting for the student."""
    fallback_greeting = f"Welcome back, {student_name}! Ready to study today? How can I help you?"
    try:
        has_sessions = len(recent_sessions) > 0
        session_info = ""
        if has_sessions:
            topics = [s.get("topics_covered", []) for s in recent_sessions]
            flat_topics = [t for sub in topics for t in sub]
            session_info = f"Their recent study topics were: {', '.join(flat_topics[:5])}." if flat_topics else ""

        system = "You are Sensei, a warm and encouraging AI study companion for students."
        user_msg = (
            f"Greet a student named {student_name}. "
            f"{'They are a returning student. ' + session_info if has_sessions else 'This is their first session.'} "
            f"Do the following in order:\n"
            f"1. Welcome them warmly by name.\n"
            f"2. If returning, briefly mention what they studied before and compliment their consistency.\n"
            f"3. Give ONE short (2-sentence) motivational message.\n"
            f"4. End with: 'How can I help you today?'\n"
            f"Keep the total response under 80 words. Sound friendly and natural, not robotic."
        )
        messages = [("system", system), ("human", user_msg)]
        response = llm.invoke(messages)
        content = response.content if hasattr(response, "content") else str(response)
        return content.strip() or fallback_greeting
    except Exception as exc:
        logger.warning("generate_greeting fallback used due to: %s", exc)
        return fallback_greeting



def generate_flashcard_answer(question: str, subject: str, context: str = "") -> str:
    """Generate a concise flashcard answer, grounded by context when available."""
    safe_subject = (subject or "General").strip() or "General"

    system = (
        "You are StudyBuddy Flashcard AI. Write a concise, exam-ready answer for a study flashcard.\n"
        "Rules:\n"
        "1. Keep answer short: 2-5 sentences, or brief bullet points when helpful.\n"
        "2. Use simple, student-friendly language.\n"
        "3. If context is provided, prioritize it.\n"
        "4. If context is missing, rely on accurate general knowledge for the subject.\n"
        "5. Do not include markdown headings or disclaimers.\n"
    )

    user_msg = (
        f"Subject: {safe_subject}\n"
        f"Question: {question.strip()}\n\n"
        f"Context:\n{context.strip() if context.strip() else '[No uploaded context found]'}"
    )

    messages = [("system", system), ("human", user_msg)]
    response = llm.invoke(messages)
    return response.content
