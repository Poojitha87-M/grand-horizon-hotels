import json

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.agent.graph import ReceptionistAgentRunner
from app.core.config import get_settings
from app.db.session import get_db
from app.schemas.agent import AgentStatusOut, ChatRequest, ChatResponse, ConversationMessageOut
from app.services import service_request_service
from app.tools.hotel_tools import TOOL_NAMES

router = APIRouter()


@router.get("/status", response_model=AgentStatusOut, summary="Inspect AI agent configuration and tools")
def agent_status():
    settings = get_settings()
    if settings.provider_configured:
        message = f"{settings.receptionist_name} is ready using {settings.llm_provider} ({settings.active_model_name})."
    else:
        message = (
            f"LLM provider '{settings.llm_provider}' has no API key configured yet. "
            f"Add {settings.llm_provider.upper()}_API_KEY in backend/.env and restart the backend to enable live AI responses."
        )
    return AgentStatusOut(
        receptionist_name=settings.receptionist_name,
        hotel_name=settings.hotel_name,
        llm_provider=settings.llm_provider,
        llm_model=settings.active_model_name,
        provider_configured=settings.provider_configured,
        is_demo_data=settings.is_demo_data,
        available_tools=TOOL_NAMES,
        graph_nodes=ReceptionistAgentRunner.GRAPH_NODES,
        message=message,
    )


@router.post("", response_model=ChatResponse, summary="Send a guest message or voice transcript to Alex")
def send_message(
    payload: ChatRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    runner: ReceptionistAgentRunner = request.app.state.agent_runner

    # Persist guest message first
    service_request_service.log_conversation_message(
        db,
        conversation_id=payload.conversation_id,
        role="guest",
        content=payload.message.strip(),
        input_mode=payload.input_mode,
    )

    result = runner.invoke_turn(
        conversation_id=payload.conversation_id,
        message=payload.message.strip(),
        input_mode=payload.input_mode,
    )

    # Persist assistant turn + trace metadata for auditability
    service_request_service.log_conversation_message(
        db,
        conversation_id=payload.conversation_id,
        role="assistant",
        content=result["reply"],
        input_mode=payload.input_mode,
        metadata={
            "route": result["route"],
            "status": result["status"],
            "provider": result["provider"],
            "model": result["model"],
            "tool_calls": result["tool_calls"],
            "nodes_visited": result["nodes_visited"],
        },
    )

    return ChatResponse(**result)


@router.get(
    "/{conversation_id}/history",
    response_model=list[ConversationMessageOut],
    summary="Fetch persisted conversation transcript and agent trace metadata",
)
def conversation_history(conversation_id: str, db: Session = Depends(get_db)):
    rows = service_request_service.get_conversation_history(db, conversation_id)
    out: list[ConversationMessageOut] = []
    for row in rows:
        try:
            meta = json.loads(row.metadata_json)
        except json.JSONDecodeError:
            meta = {}
        out.append(
            ConversationMessageOut(
                id=row.id,
                conversation_id=row.conversation_id,
                role=row.role,
                content=row.content,
                input_mode=row.input_mode,
                metadata=meta,
                created_at=row.created_at,
            )
        )
    return out
