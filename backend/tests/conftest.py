import os
from collections.abc import Generator
from pathlib import Path
from typing import Any

import pytest
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage
from langchain_core.outputs import ChatGeneration, ChatResult
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

# Ensure tests never touch production/dev sqlite files
os.environ["DATABASE_URL"] = "sqlite:///:memory:"
os.environ["GROQ_API_KEY"] = ""

from app.db.base import Base
from app.db.seed import seed_database


class ScriptedToolChatModel(BaseChatModel):
    """Test double that plays back real LangChain AIMessages (including tool_calls)
    so we can test the FULL compiled LangGraph StateGraph + real SQLite tools
    deterministically without needing live external LLM credentials."""

    responses: list[Any]
    cursor: int = 0
    model_name: str = "scripted-test-model"

    @property
    def _llm_type(self) -> str:
        return "scripted-tool-chat-model"

    def bind_tools(self, tools, **kwargs):
        return self

    def _generate(
        self,
        messages: list[BaseMessage],
        stop: list[str] | None = None,
        run_manager=None,
        **kwargs,
    ) -> ChatResult:
        if self.cursor >= len(self.responses):
            raise RuntimeError(f"ScriptedToolChatModel exhausted after {self.cursor} calls")
        nxt = self.responses[self.cursor]
        self.cursor += 1
        if isinstance(nxt, Exception):
            raise nxt
        if callable(nxt):
            nxt = nxt(messages)
        if not isinstance(nxt, AIMessage):
            nxt = AIMessage(content=str(nxt))
        return ChatResult(generations=[ChatGeneration(message=nxt)])


@pytest.fixture()
def test_db_engine(tmp_path: Path):
    db_file = tmp_path / "test_hotel.db"
    engine = create_engine(
        f"sqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False},
        future=True,
    )
    Base.metadata.create_all(bind=engine)
    yield engine
    engine.dispose()


@pytest.fixture()
def session_factory(test_db_engine):
    factory = sessionmaker(autocommit=False, autoflush=False, bind=test_db_engine, future=True)
    db = factory()
    try:
        seed_database(db)
    finally:
        db.close()
    return factory


@pytest.fixture()
def db_session(session_factory) -> Generator[Session, None, None]:
    session = session_factory()
    try:
        yield session
    finally:
        session.close()
