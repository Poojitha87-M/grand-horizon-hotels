# Grand Horizon Hotels & Resorts — AI Voice Receptionist

A production-style, recruiter-ready AI Hotel & Resort Voice Receptionist application featuring **Alex**, a LangGraph-powered front-desk concierge integrated with a FastAPI backend, SQLite database (PostgreSQL/Supabase-ready), genuine browser voice input/output (Web Speech STT/TTS + live `AudioContext` microphone level meter), and a JWT-protected Staff Admin Dashboard.

> **Demonstration Data Notice:** All rooms, rates, dining venues, guest reservations, service tickets, and staff accounts are realistic **seeded demonstration data** stored locally in SQLite for engineering evaluation.

---

## Architecture Overview

```mermaid
flowchart LR
    subgraph Frontend ["Frontend — React 18 + Vite + TypeScript + Tailwind"]
        Guest["Guest Receptionist UI\n(Voice Desk, Suites, Dining, Status)"]
        Trace["Agent Trace Drawer\n(Live Nodes, Tools, Latency)"]
        Admin["Admin Operations Dashboard\n(JWT Auth & CRUD)"]
        Voice["Real Voice Layer\n(Web Speech STT/TTS +\nAudioContext AnalyserNode)"]
    end

    subgraph Backend ["Backend — Python 3.12 + FastAPI"]
        API["REST API (/api/v1/*)\nOpenAPI docs at /docs"]
        Agent["LangGraph StateGraph\n(Confirmation Gate, Tool Loop,\nEscalation Routing, Memory)"]
        Tools["9 LangChain Structured Tools\n(Pydantic args_schema)"]
        Services["Shared Business Services\n(Availability, Pricing, Tickets)"]
        DB["SQLAlchemy 2.0 + SQLite\n(Swap DATABASE_URL for Postgres)"]
    end

    LLM["Configurable LLM Provider\n(Groq default · OpenAI · Gemini · Anthropic · Ollama)"]

    Guest <--> Voice
    Guest --> Trace
    Guest <-->|HTTP / JSON| API
    Admin <-->|Bearer JWT| API
    API --> Agent
    Agent <--> LLM
    Agent --> Tools
    Tools --> Services
    API --> Services
    Services --> DB
```

### Why LangGraph?
A single linear prompt-and-response call is fragile for real hotel workflows because guests change dates mid-conversation, ask for unconfirmed actions, or require human handoff. Using a compiled **LangGraph `StateGraph`** provides:

1. **Persistent multi-turn state** (`SqliteSaver` checkpointer keyed by `conversation_id`), preserving `pending_action` and message history across follow-ups.
2. **Conditional routing** via explicit graph edges:
   - `check_pending_confirmation` → detects explicit confirmation (`yes`), decline (`no`), or date/room modification (`change check-in date`) before touching the LLM.
   - `agent` → invokes the bound LangChain chat model with all 9 tools.
   - `execute_tools` → runs read/service tools against SQLite and loops back to `agent`.
   - `stage_reservation_confirmation` → **human-in-the-loop confirmation gate**. Intercepts `create_reservation_request`, validates live availability and quotes taxes, stores `pending_action`, and asks the guest to confirm **before** writing to the database.
   - `execute_confirmed_reservation` / `cancel_pending_reservation` → commits or discards the pending request cleanly.
   - `execute_escalation` → logs a real escalation ticket (`ESC-XXXX`) for human staff follow-up.
3. **Inspectable observability** — every turn returns `nodes_visited`, `route`, and per-tool `tool_calls` (arguments, duration in ms, result summary, status) to the frontend **Agent Trace** drawer.

---

## Key Features

### Genuine Voice Interaction (No Simulated Audio)
- Real speech-to-text via the browser **Web Speech API** (`SpeechRecognition` / `webkitSpeechRecognition`) with live interim transcripts.
- Real microphone level meter driven by `navigator.mediaDevices.getUserMedia` + `AudioContext` `AnalyserNode`.
- Real text-to-speech playback via `window.speechSynthesis` with selectable English voice and pace slider.
- **Interrupt / Barge-in**, mute toggle, **Stop & Send**, **End Call**, and automatic honest fallback to text chat if the browser lacks microphone support or permission is denied.

### 9 Database-Backed LangChain Tools
1. `check_room_availability()` — real date-range overlap check against active bookings and admin blocks.
2. `get_room_details()` — room specs, beds, views, sizes, and amenities.
3. `get_room_pricing()` — authoritative nightly rate and tax-included quote breakdown.
4. `get_hotel_facilities()` — pool, spa, fitness studio, boardroom, valet/transfers.
5. `get_restaurant_information()` — dining rooms, breakfast/lunch/dinner hours, dress codes, extensions.
6. `create_reservation_request()` — gated by the LangGraph confirmation node; creates `GH-YYYY-XXXX` in `pending_review`.
7. `get_reservation_status()` — looks up reservation state by confirmation code and optional email.
8. `create_guest_service_request()` — logs `SR-XXXX` tickets for room service, housekeeping, maintenance, amenities, or transport.
9. `request_human_assistance()` — escalates complex inquiries or explicit human requests as `ESC-XXXX` tickets.

### Secure Admin Dashboard (`/admin`)
- Protected by **bcrypt password hashing** + **JWT Bearer tokens**.
- Manage **reservations** (confirm, decline, cancel).
- Manage **rooms, base nightly rates, total inventory**, and **date-specific availability blocks / seasonal rate overrides** (changes propagate immediately to public pages and Alex's quotes).
- Triage **guest-service requests** and **human escalations**.
- Update **hotel facility hours and locations**.
- Demo credentials (**LOCAL DEMO ONLY** — not intended for production; override via environment variables before deploying):
  - **Email:** `admin@grandhorizon-demo.com`
  - **Password:** `HorizonDesk2026!`

---

## Project Structure

```text
grand-horizon-hotels/
├── backend/
│   ├── pyproject.toml
│   ├── .env.example
│   ├── app/
│   │   ├── main.py                  # FastAPI app factory, CORS, logging, error handlers
│   │   ├── core/                    # Config (.env), logging, JWT/bcrypt, typed exceptions
│   │   ├── db/                      # SQLAlchemy models, session, idempotent demo seeder
│   │   ├── schemas/                 # Pydantic v2 contracts
│   │   ├── services/                # Shared business logic used by REST API & tools
│   │   ├── tools/                   # 9 LangChain structured tools
│   │   ├── agent/                   # Configurable LLM factory, prompts, state, LangGraph
│   │   └── api/v1/                  # Health, Auth, Chat, Rooms, Reservations, Services, Facilities, Admin
│   └── tests/
│       ├── conftest.py              # Isolated SQLite DB + ScriptedToolChatModel test double
│       ├── test_tools.py            # Direct SQLite tests for tools
│       ├── test_api.py              # Async HTTP lifecycle & JWT admin tests
│       └── test_agent_scenarios.py  # All 10 required LangGraph scenarios
└── frontend/
    ├── package.json
    ├── public/images/               # Generated hotel photography (lobby, suites, dining, pool, Alex)
    └── src/
        ├── lib/                     # API client, formatting, Web Speech helpers
        ├── hooks/                   # useVoiceReceptionist (real STT/TTS/AnalyserNode), useAuth
        ├── components/              # Layout, VoiceDesk, AgentTraceDrawer, RoomCard, Modals
        └── pages/                   # Reception, Rooms, Dining & Wellness, Status, Admin Login/Dashboard
```

---

## Local Setup

### 1. Backend (Python 3.11+ / `uv`)

```powershell
cd backend
copy .env.example .env
# Edit .env and add your GROQ_API_KEY (and change JWT_SECRET_KEY for production)
uv sync --python 3.12 --extra dev
uv run uvicorn app.main:app --reload --port 8000
```

Interactive OpenAPI documentation is available at:
- `http://127.0.0.1:8000/docs`
- `http://127.0.0.1:8000/api/v1/health`

### 2. Switching LLM Providers

Change `LLM_PROVIDER` in `backend/.env` without modifying agent code:
- `groq` (default, e.g. `openai/gpt-oss-120b`)
- `openai` (install optional `providers` extra)
- `google` (Gemini)
- `anthropic` (Claude)
- `ollama` (local Ollama server)

> **Honest Error Behavior:** If `GROQ_API_KEY` is missing or invalid, the backend returns HTTP `503` (`provider_not_configured`) and the UI displays an explicit configuration banner — it never fakes an AI response. Rate limits return HTTP `429` (`rate_limit_exceeded`).

### 3. Frontend (Node.js 20+)

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` (use Chrome, Edge, or Safari for microphone Web Speech API support).

---

## Running Tests

```powershell
cd backend
uv run pytest -v
```

The test suite verifies **20 automated tests**:
- **5 tool tests** (`test_tools.py`): availability, pricing quotes, room details, facilities, dining, reservation creation/lookup, service tickets, human escalations, past-date rejection.
- **5 API tests** (`test_api.py`): health/catalog, reservation lifecycle + admin confirmation, JWT auth enforcement + live pricing update propagation, service/escalation workflow, honest `503` when LLM key is unconfigured.
- **10 LangGraph scenario tests** (`test_agent_scenarios.py`):
  1. Guest asks about available rooms
  2. Guest asks for room pricing
  3. Guest requests a reservation (confirmation gate → DB commit on `"Yes"`)
  4. Guest changes check-in date (clears stale pending booking, re-checks updated dates)
  5. Guest asks about restaurant timings
  6. Guest requests additional room service
  7. Guest asks an unsupported question
  8. Guest requests a human receptionist (escalation ticket created)
  9. Backend / LLM provider rate-limit (`429`) and outage (`503`) errors
  10. Guest declines to confirm a reservation (nothing written to DB)

---

## Production Verification Notes

- Verified locally: backend SQLAlchemy schema & idempotent demo seeding, 20/20 `pytest` tests passing, TypeScript + Vite production build, and live UI smoke checks across guest and admin views.
- Live Groq API calls require adding a valid `GROQ_API_KEY` in `backend/.env`.
