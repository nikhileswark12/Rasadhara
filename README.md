# Rasadhara × Swiggy

> **har boond me ek kahani**  
> *Scheduled Campus Food Demand-Aggregation & Pooled Fulfilment Prototype — Built for **Swiggy Food for Thought 2.0** (Parul University Pilot: Limda, Waghodia — 12–18 km outside Vadodara)*

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Problem Statement](#2-problem-statement)
3. [Proposed Solution](#3-proposed-solution)
4. [How Rasadhara Works](#4-how-rasadhara-works)
5. [Implemented Key Features](#5-implemented-key-features)
6. [System Architecture](#6-system-architecture)
7. [Technology Stack](#7-technology-stack)
8. [Repository Structure](#8-repository-structure)
9. [Application Workflows (5 Screens)](#9-application-workflows-5-screens)
10. [Installation & Setup Instructions](#10-installation--setup-instructions)
11. [Environment Variable Configuration](#11-environment-variable-configuration)
12. [Running the Application Locally](#12-running-the-application-locally)
13. [API & WebSocket Reference](#13-api--websocket-reference)
14. [Database Schema & Seeding](#14-database-schema--seeding)
15. [Verification & Test Coverage](#15-verification--test-coverage)
16. [Development Guidelines](#16-development-guidelines)
17. [Security Considerations](#17-security-considerations)
18. [Known Limitations](#18-known-limitations)
19. [Future Enhancements](#19-future-enhancements)


---

## 1. Project Overview

**Rasadhara** (*"har boond me ek kahani"*) is a modular-monolith prototype demonstrating scheduled campus food demand aggregation for **Swiggy Food for Thought 2.0**, piloted for **Parul University (Limda, Waghodia)** located **12–18 km** outside central Vadodara.

Instead of dispatching individual 14+ km solo rider trips from Vadodara restaurants for single hostel orders, Rasadhara coordinates students within the same hostel cluster (**Campus Pods**) into fixed **City-Run** windows (`7:30 PM Dinner Run` and `10:30 PM Late-Night Run`), enforces deterministic PostgreSQL row-locked batch formation, compresses delivery fees via volume tiers, and issues segregated thermal-crate pickup tokens verified by QR code or 4-digit PIN at the hostel pod drop point.

---

## 2. Problem Statement

Students living in peri-urban university campuses like Parul University face structural friction when ordering from city restaurants in Vadodara (Alkapuri, Sayajigunj, Fatehgunj, Ajwa Ring Road):

- **Prohibitive Solo Delivery Fees:** A 12–18 km solo order incurs ~₹85 in distance/surge delivery charges on a ₹130–₹160 student meal—an unsustainable 50%+ fee overhead.
- **Fleet Inefficiency:** Sending 15–20 separate motorcycles along the Ajwa–Waghodia corridor at dinner peak wastes rider capacity and degrades delivery unit economics.
- **Unorganized Hostel Handovers:** Ad-hoc gate drops mix vegetarian, Jain, Halal, and non-vegetarian bags and create last-mile congestion at hostel gates.
- **Group Coordination Overhead:** Roommates and hostel neighbors struggle to discover who else is ordering from the same restaurant, split bills cleanly, or handle batches that fail to reach minimum order volume.

---

## 3. Proposed Solution

Rasadhara solves city-to-campus delivery economics with a strict two-layer separation:

1. **Swiggy Food MCP Layer (`SWIGGY_MCP`):** Handles restaurant discovery, menu retrieval, base cart creation, and kitchen order tracking via the `CommerceProvider` protocol (`LiveSwiggyMCPProvider` with automatic fallback to `VadodaraSeedProvider` when `USE_LIVE_MCP=false` or unauthenticated).
2. **Rasadhara Orchestration Layer (`RASADHARA_ENGINE`):** Owns scheduled City-Run windows, Parul University hostel drop pods, PostgreSQL `FOR UPDATE` row-locked batch joins, dynamic delivery fee tiering (`₹85` solo → `₹20` pooled `<20` orders → `₹15` at `20+` orders), simulated per-student UPI splits, under-fill batch fallbacks (`EXTEND_10M`, `MERGE_POD`, `CANCEL_REFUND`), segregated thermal-crate QR/PIN tokens, and an Ops unit-economics simulator.

---

## 4. How Rasadhara Works

1. **Pod & Slot Selection:** A student selects their hostel drop cluster (e.g., *Boys' Cluster: Tagore & Shastri Bhawan*) and browses active `7:30 PM Dinner Run` or `10:30 PM Late-Night Run` batches.
2. **AI or Catalog Discovery:** Using natural language (*"Find high-protein non-veg bowls or biryani under ₹180 for 3 roommates"*), the AI Coordinator extracts structured filters (`dietary_tags`, `max_budget_per_person_inr`, `group_size`, `cuisine_keywords`) via Gemini structured output (or a zero-key deterministic parser), queries `SWIGGY_MCP` menus, and calculates every rupee split and eligibility flag strictly in Python.
3. **Row-Locked Batch Join:** Joining a batch locks the `city_run_batches` row (`SELECT ... FOR UPDATE`), creates a base Swiggy cart via `SWIGGY_MCP`, increments `current_orders`, drops `pooled_fee_inr` from `₹20` to `₹15` when `current_orders >= 20` (retroactively updating existing orders in that batch), generates a unique `PickupToken` (`#PU-TAG-08`, QR hash, 4-digit PIN, segregated crate label), and broadcasts the update over WebSockets (`/ws/batches/{batch_id}`).
4. **Under-Fill Protection:** If a batch stays under `min_orders` (`12`) near cut-off, Rasadhara or Ops executes `EXTEND_10M`, `MERGE_POD`, or `CANCEL_REFUND`.
5. **Corridor Dispatch & QR/PIN Handover:** Ops advances batch lifecycle (`PREPARING → DISPATCHED → AT_POD → COMPLETED`) and verifies student pickup at the hostel pod via token code, QR hash, or 4-digit PIN, persisting `collected_at` in PostgreSQL.

---

## 5. Implemented Key Features

All features listed below are implemented and verified in the current repository:

- **4 Parul University Campus Pods:**
  - `TAGORE_SHASTRI` — *Boys' Cluster: Tagore & Shastri Bhawan*
  - `TERESA_SAROJINI` — *Girls' Cluster: Teresa & Sarojini Bhawan*
  - `RATAN_DHYAN` — *Medical & Intl Cluster: Ratan Tata & Dhyan Bhawan*
  - `WAGHODIA_PG` — *Waghodia PG Gate Pod*
- **5 Curated Vadodara / Waghodia Restaurants:** *Kareem's Biryani House* (Alkapuri, 14.5 km), *Rajasthani Thali & Jain Kitchen* (Sayajigunj, 15.2 km), *Himalayan Momo & Thukpa Hub* (Fatehgunj, 13.8 km), *CaféFit Protein Bowls* (Ajwa Ring Road, 11.4 km), and *Pizza Da Dhaba* (Waghodia Road, 7.6 km).
- **Concurrency-Safe Row Locking:** PostgreSQL `SELECT ... FOR UPDATE` with `populate_existing=True` prevents lost updates during concurrent batch joins and `+ Simulate Neighbor Order` bursts.
- **Dynamic Pooled Fee Compression:** Live progress tracking from `₹85` solo benchmark → `₹20` pooled fee → `₹15` ultra-saver tier at `20+` orders, pushed to connected clients via `/ws/batches/{batch_id}`.
- **AI Meal Coordinator with Trace Drawer:** Gemini REST JSON-schema parsing with deterministic zero-key regex fallback, Python-computed per-person splits, and a collapsible trace drawer visually distinguishing `SWIGGY_MCP` (Swiggy Orange) from `RASADHARA_ENGINE` (Emerald) calls.
- **Simulated UPI Split & Under-Fill Fallbacks:** Per-student itemized Pod Cart (`PENDING` → `UPI_SENT` → `PAID` / `REFUNDED`) plus interactive `EXTEND_10M`, `MERGE_POD`, and `CANCEL_REFUND` fallback triggers.
- **Segregated Thermal Crate Pickup QR & PIN Verifier:** Scannable QR codes (`qrcode.react`), dietary crate segregation (`Crate A • Pure Veg & Jain`, `Crate B • Non-Veg (Halal)`, `Crate C • North-East Thermal Insulated`), and an Ops handover verifier accepting token code, QR hash, or 4-digit PIN.
- **Ops Unit Economics Simulator:** Interactive Recharts visualization modeling Solo vs. Pooled contribution margins and exact `N_break-even` across `Orders/Batch (10–30)`, `Basket Size (₹120–₹250)`, and `Pooled Fee (₹15–₹25)`.

---

## 6. System Architecture

Rasadhara is built as a **modular monolith** (no microservices, Kubernetes, Redis, or MongoDB) with an explicit architectural boundary between Swiggy commerce primitives and Rasadhara orchestration:

```mermaid
flowchart TD
    UI["React 18 + Vite Frontend<br/>(5 Swiggy-Themed Screens)"] -->|REST /api/* & WS /ws/batches/*| API["FastAPI Modular Monolith<br/>(backend/app/main.py)"]

    subgraph RASADHARA_ENGINE ["RASADHARA_ENGINE (Custom Campus Orchestration)"]
        BE["batch_engine<br/>Row-Locked Joins (FOR UPDATE)<br/>Fallbacks & WS Broadcast"]
        PC["pod_cart<br/>Simulated UPI Split States"]
        PK["pickup<br/>QR / PIN Handover Verification"]
        AI["ai_coordinator<br/>Intent Parser + Python Split Math"]
        OP["ops<br/>KPIs & Dispatch Transitions"]
    end

    subgraph SWIGGY_MCP ["SWIGGY_MCP Layer (modules/mcp_client)"]
        CP["CommerceProvider Protocol"]
        LIVE["LiveSwiggyMCPProvider<br/>(SWIGGY_MCP_URL)"]
        SEED["VadodaraSeedProvider<br/>(Deterministic Fallback)"]
        CP --> LIVE
        LIVE -->|HTTP 401 / Unavailable Fallback| SEED
    end

    API --> BE & PC & PK & AI & OP
    BE --> CP
    AI --> CP
    PK --> CP
    BE & PC & PK & OP --> PG[("PostgreSQL 16<br/>6 Async Tables + Audit Log")]
```

### Row-Locked Join Sequence

```mermaid
sequenceDiagram
    participant Student as Student UI
    participant Engine as batch_engine (RASADHARA_ENGINE)
    participant DB as PostgreSQL 16
    participant MCP as CommerceProvider (SWIGGY_MCP)
    participant WS as BatchWebSocketManager

    Student->>Engine: POST /api/batches/{id}/join
    Engine->>DB: SELECT ... FROM city_run_batches WHERE id=:id FOR UPDATE
    Engine->>MCP: get_menu(restaurant_id) & create_base_cart(...)
    MCP-->>Engine: Base cart ref + SWIGGY_MCP trace_entry
    Engine->>DB: Increment current_orders, recalc pooled_fee_inr (20->15 at 20+)
    Engine->>DB: Insert PodOrder, OrderItems, PickupToken, BatchAuditLog
    Engine->>DB: COMMIT
    Engine->>WS: broadcast_batch_update(batch_id)
    WS-->>Student: Live progress & tier update
```

---

## 7. Technology Stack

| Layer | Technologies & Libraries |
| :--- | :--- |
| **Backend** | Python 3.11+, FastAPI `0.115.6`, Uvicorn `0.34.0`, SQLAlchemy `2.0.36` (async), `asyncpg` `0.30.0`, Alembic `1.14.0`, Pydantic `2.10.4` / `pydantic-settings` `2.7.1`, `httpx` `0.28.1`, FastAPI WebSockets |
| **Database** | PostgreSQL 16 (`postgresql-x64-16` local service or `postgres:16-alpine` via Docker Compose) |
| **Frontend** | React `18.3.1`, TypeScript `5.7.2`, Vite `6.0.5`, Tailwind CSS `3.4.17`, TanStack Query `5.62.7`, React Router `6.28.0`, Framer Motion `11.15.0`, Recharts `2.14.1`, `lucide-react` `0.468.0`, `qrcode.react` `4.1.0` |
| **Testing** | `pytest` `8.3.4`, `pytest-asyncio` `0.25.0`, `httpx` `ASGITransport` |

---

## 8. Repository Structure

```text
rasadhara/
├── .env.example                                 # Environment template (tracked)
├── .gitignore                                   # Tailored ignore rules for Python/Node/env/IDE
├── docker-compose.yml                           # PostgreSQL 16 service definition
├── backend/
│   ├── alembic.ini                              # Alembic configuration
│   ├── pyproject.toml                           # Pytest & asyncio configuration
│   ├── requirements.txt                         # Pinned Python dependencies
│   ├── alembic/
│   │   ├── env.py                               # Async Alembic migration runner
│   │   ├── script.py.mako
│   │   └── versions/
│   │       └── f868b256180a_initial_schema.py   # 6-table PostgreSQL schema migration
│   ├── app/
│   │   ├── main.py                              # FastAPI app, CORS, router wiring, lifespan seed
│   │   ├── seed.py                              # Idempotent Parul University & Vadodara seed data
│   │   ├── core/
│   │   │   ├── config.py                        # Pydantic BaseSettings (.env loader)
│   │   │   ├── database.py                      # Async SQLAlchemy engine & session factory
│   │   │   └── ws_manager.py                    # Per-batch WebSocket connection manager
│   │   ├── models/
│   │   │   └── domain.py                        # 6 SQLAlchemy ORM models & enums
│   │   ├── schemas/
│   │   │   └── common.py                        # Pydantic v2 request/response schemas
│   │   └── modules/
│   │       ├── ai_coordinator/                  # Gemini / deterministic parser + Python split math
│   │       ├── batch_engine/                    # Row-locked joins, fallbacks & /ws/batches/{id}
│   │       ├── mcp_client/                      # CommerceProvider, LiveSwiggyMCPProvider, VadodaraSeedProvider
│   │       ├── ops/                             # Ops overview KPIs & status transitions
│   │       ├── pickup/                          # Corridor timeline & QR/PIN handover verifier
│   │       └── pod_cart/                        # Simulated UPI split & Mark Paid endpoints
│   └── tests/
│       ├── conftest.py                          # Async engine pool cleanup fixture
│       └── test_rasadhara_api.py                # API, MCP fallback, concurrency & PIN tests
└── frontend/
    ├── index.html                               # Loads Plus Jakarta Sans font
    ├── package.json                             # Frontend scripts & dependencies
    ├── postcss.config.js
    ├── tailwind.config.js                       # Swiggy Orange/Emerald/Slate palette tokens
    ├── tsconfig.json
    ├── vite.config.ts                           # Dev server & /api, /ws proxy to :8000
    └── src/
        ├── App.tsx                              # React Router & TanStack Query provider
        ├── index.css                            # Tailwind base & tabular-nums defaults
        ├── main.tsx
        ├── api/
        │   ├── client.ts                        # Typed fetch wrapper for all backend routes
        │   └── types.ts                         # TypeScript domain & trace interfaces
        ├── components/
        │   ├── DietaryBadge.tsx                 # Indian FSSAI Veg / Non-Veg / Jain / Halal / NE marks
        │   └── TopShell.tsx                     # Rasadhara × Swiggy header, Pod switcher & Mode toggle
        ├── hooks/
        │   └── useBatchWebSocket.ts             # Live WebSocket invalidation hook
        └── features/
            ├── ai-coordinator/AICoordinatorScreen.tsx
            ├── city-runs/CityRunsScreen.tsx
            ├── ops-dashboard/OpsDashboardScreen.tsx
            ├── pickup-qr/PickupQRScreen.tsx
            └── pod-cart/PodCartScreen.tsx
```

---

## 9. Application Workflows (5 Screens)

| Route | Screen | Key Capabilities |
| :--- | :--- | :--- |
| `/` | **City-Runs** | Live countdowns (`7:30 PM Dinner Run`, `10:30 PM Late-Night Run`), Campus Pod pills, WebSocket-synced `current_orders / 20` progress bar (`₹85 → ₹20 → ₹15`), `+ Simulate Neighbor Order`, and menu ordering modal. |
| `/ai-coordinator` | **AI Coordinator** | Natural-language search + quick-prompt chips, dietary preference filters, budget slider (`₹120–₹300`), Python-verified combo split cards, and collapsible `SWIGGY_MCP` vs. `RASADHARA_ENGINE` JSON trace drawer. |
| `/pod-cart` | **Pod Cart & UPI Split** | Neighbor avatar strip, per-student itemized breakdown, Solo vs. Pooled savings badge, `"Send Simulated UPI Split"` + `"Mark Paid"` actions, and `"Under-Fill Batch Fallback"` simulator (`EXTEND_10M`, `MERGE_POD`, `CANCEL_REFUND`). |
| `/pickup` | **Tracking & Pod Pickup QR** | 4-stage Ajwa–Waghodia corridor timeline, scannable QR (`QRCodeSVG`), token selector (`#PU-TAG-08`, etc.), 4-digit handover PIN, and segregated thermal crate label. |
| `/ops` | **Swiggy Ops & Unit Economics** | Live KPI cards, interactive **Recharts** simulator (`Orders/Batch 10–30`, `Basket ₹120–₹250`, `Pooled Fee ₹15–₹25`, `N_break-even`), batch dispatch status table, audit log feed, and working QR Token / PIN Handover Verifier. |

---

## 10. Installation & Setup Instructions

### Prerequisites

- **Python** `3.11+`
- **Node.js** `18+` (verified on `v24.12.0` / `npm 11.7.0`)
- **PostgreSQL 16** (either local PostgreSQL 16 service or Docker with `docker-compose.yml`)

### 1. Database Setup

**Option A — Using Docker Compose:**

```bash
docker compose up -d
```

**Option B — Using Local PostgreSQL 16:**

Ensure the PostgreSQL 16 service is running and create the `rasadhara` database:

```bash
psql -U postgres -c "CREATE DATABASE rasadhara;"
```

### 2. Backend Setup

```bash
cd backend
python -m venv .venv
```

Activate the virtual environment:

- **Windows (PowerShell):** `.\.venv\Scripts\Activate.ps1`
- **macOS / Linux:** `source .venv/bin/activate`

Install dependencies and run Alembic migrations:

```bash
pip install -r requirements.txt
alembic upgrade head
```

*(Optional)* Seed the database manually before starting the API (FastAPI also runs idempotent seeding automatically on startup via `lifespan`):

```bash
python -c "import asyncio; from app.core.database import AsyncSessionLocal; from app.seed import seed_database
async def main():
    async with AsyncSessionLocal() as s:
        print(await seed_database(s))
asyncio.run(main())"
```

### 3. Frontend Setup

```bash
cd frontend
npm install
```

---

## 11. Environment Variable Configuration

Copy `.env.example` to `.env` at the repository root and configure values as needed (never commit `.env`):

| Variable | Default | Description |
| :--- | :--- | :--- |
| `DATABASE_URL` | `postgresql+asyncpg://postgres:postgres@localhost:5432/rasadhara` | Async PostgreSQL connection string used by SQLAlchemy and Alembic. |
| `USE_LIVE_MCP` | `false` | When `false`, uses `VadodaraSeedProvider`. When `true`, `LiveSwiggyMCPProvider` calls `SWIGGY_MCP_URL` and falls back to `VadodaraSeedProvider` on auth/network failure. |
| `SWIGGY_MCP_URL` | `https://mcp.swiggy.com/food` | Swiggy Food MCP JSON-RPC endpoint. |
| `SWIGGY_MCP_TOKEN` | *(empty)* | Optional Bearer token for authenticated Swiggy Builders Club MCP calls. |
| `GEMINI_API_KEY` | *(empty)* | Optional Google Gemini API key for structured prompt parsing in `/api/ai/discover`. When empty, falls back to the deterministic Python parser. |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Comma-separated allowed frontend origins for FastAPI CORS middleware. |

---

## 12. Running the Application Locally

Start the backend and frontend in separate terminals:

**Terminal 1 — FastAPI Backend (`http://127.0.0.1:8000`):**

```bash
cd backend
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

**Terminal 2 — React + Vite Frontend (`http://127.0.0.1:5173`):**

```bash
cd frontend
npm run dev -- --host 127.0.0.1 --port 5173
```

Vite proxies `/api/*`, `/ws/*`, and `/health` directly to `http://127.0.0.1:8000` (configured in [frontend/vite.config.ts](frontend/vite.config.ts)).

- **Frontend App:** `http://127.0.0.1:5173/`
- **FastAPI Interactive Docs:** `http://127.0.0.1:8000/docs`

**Production Frontend Type-Check & Build:**

```bash
cd frontend
npm run build
```

---

## 13. API & WebSocket Reference

| Method & Path | Module | Purpose |
| :--- | :--- | :--- |
| `GET /health` | `main` | Health check returning service name & tagline (`har boond me ek kahani`). |
| `GET /api/pods` | `batch_engine` | List all 4 Parul University campus drop clusters. |
| `GET /api/batches` | `batch_engine` | List City-Run batches (optional `?pod_code=` filter). |
| `GET /api/batches/{batch_id}` | `batch_engine` | Fetch batch summary, student orders, pickup tokens, and audit logs. |
| `GET /api/restaurants/{restaurant_id}/menu` | `batch_engine` | Retrieve restaurant menu via `CommerceProvider` (`SWIGGY_MCP`). |
| `POST /api/batches/{batch_id}/join` | `batch_engine` | Row-locked (`FOR UPDATE`) student join, MCP base cart creation, fee recalc, and WS broadcast. |
| `POST /api/batches/{batch_id}/simulate-neighbor` | `batch_engine` | Simulate a hostel neighbor joining the batch through the locked join pipeline. |
| `POST /api/batches/{batch_id}/fallback` | `batch_engine` | Execute under-fill strategy: `EXTEND_10M`, `MERGE_POD`, or `CANCEL_REFUND`. |
| `WS /ws/batches/{batch_id}` | `batch_engine` | Real-time WebSocket stream for batch fills, fee drops, fallbacks, and pickups. |
| `POST /api/orders/{order_id}/upi-split` | `pod_cart` | Transition order payment state to `UPI_SENT` and generate a simulated `upi_ref`. |
| `POST /api/orders/{order_id}/mark-paid` | `pod_cart` | Transition order payment state to `PAID`. |
| `POST /api/ai/discover` | `ai_coordinator` | Parse natural language prompt, query MCP catalogs, and compute Python-only split combos. |
| `GET /api/pickup/{batch_id}` | `pickup` | Retrieve 4-stage corridor timeline, pickup tokens, and MCP tracking status. |
| `POST /api/pickup/verify` | `pickup` | Verify handover by `token_code`, `qr_hash`, or 4-digit `handover_pin` and persist `collected_at`. |
| `GET /api/ops/overview` | `ops` | Aggregate unit-economics KPIs, all batches, pickup tokens, and audit logs. |
| `POST /api/ops/batches/{batch_id}/status` | `ops` | Advance batch status (`PREPARING`, `DISPATCHED`, `AT_POD`, `COMPLETED`, etc.) with WS broadcast. |

---

## 14. Database Schema & Seeding

Defined in [backend/app/models/domain.py](backend/app/models/domain.py) and migrated via [backend/alembic/versions/f868b256180a_initial_schema.py](backend/alembic/versions/f868b256180a_initial_schema.py):

1. **`campus_pods`** — Parul University drop clusters (`code`, `name`, `short_name`, `zone`, `drop_landmark`, `hostels_summary`).
2. **`city_run_batches`** — Single-restaurant scheduled runs (`run_slot`, `cutoff_at`, `eta_at`, `min_orders=12`, `target_orders=20`, `max_capacity=25`, `current_orders`, `solo_fee_inr=85`, `pooled_fee_inr`, `status` enum, `merged_into_batch_id`).
3. **`pod_orders`** — Individual student ownership (`student_name`, `bhawan_room`, `food_subtotal_inr`, `delivery_share_inr`, `payment_status`, `upi_ref`, `mcp_order_ref`).
4. **`order_items`** — Line items tagged with `DietaryTag` (`PURE_VEG`, `JAIN`, `NON_VEG`, `HALAL`, `NORTH_EAST`).
5. **`pickup_tokens`** — Unique handover passes (`token_code` e.g. `#PU-TAG-08`, `qr_hash`, 4-digit `handover_pin`, segregated `crate_label`, `collected_at`).
6. **`batch_audit_logs`** — Append-only event log separating `SWIGGY_MCP` and `RASADHARA_ENGINE` actions.

### Seeded Baseline ([backend/app/seed.py](backend/app/seed.py))

- **6 batches** across all 4 pods (including Tagore & Shastri's `7:30 PM Dinner Run` for *Kareem's Biryani House* pre-seeded at `14 / 20` orders with roommates **Aarav, Rohan, Sneha, Dev** and pickup token `#PU-TAG-08`, PIN `4829`).
- Under-filled `10:30 PM Late-Night Run` batches (`9 / 20` and `8 / 20` orders) ready for testing fallback strategies.

---

## 15. Verification & Test Coverage

Run the backend test suite (requires PostgreSQL running with `rasadhara` migrated):

```bash
cd backend
pytest -v
```

Implemented tests in [backend/tests/test_rasadhara_api.py](backend/tests/test_rasadhara_api.py) cover:

- Health check, 4 Campus Pods, and Tagore Bhawan seeded batch (`14 / 20` orders, roommates, `#PU-TAG-08`).
- `LiveSwiggyMCPProvider` probe against `https://mcp.swiggy.com/food` and graceful fallback on `HTTP 401` when unauthenticated.
- `/api/ai/discover` Python-only split math and `SWIGGY_MCP` + `RASADHARA_ENGINE` trace emission.
- 6 concurrent `simulate-neighbor` calls via `asyncio.gather` verifying PostgreSQL `FOR UPDATE` row-locking (`14 → 20`) and automatic `₹20 → ₹15` fee compression, all 3 fallback strategies (`EXTEND_10M`, `MERGE_POD`, `CANCEL_REFUND`), and 4-digit PIN (`4829`) handover verification.

---

## 16. Development Guidelines

- **Maintain the MCP Boundary:** Keep Swiggy catalog, menu, base cart, and tracking primitives inside `backend/app/modules/mcp_client/`. Never emit `SWIGGY_MCP` traces for custom Rasadhara logic.
- **Keep Financial Math Deterministic:** All rupee totals, delivery fee splits, savings, and batch eligibility checks must execute in Python—never trust LLM output for pricing or capacity checks.
- **Row-Lock Before Mutating Capacity:** Always acquire `SELECT ... FOR UPDATE` with `.execution_options(populate_existing=True)` before modifying `city_run_batches.current_orders` or status.
- **Modular Monolith Discipline:** Add new domain capabilities as isolated modules under `backend/app/modules/` and feature folders under `frontend/src/features/`.

---

## 17. Security Considerations

- **Secret Hygiene:** `.env` is ignored by `.gitignore`; only `.env.example` with blank token/key fields should be committed. Never log or expose `SWIGGY_MCP_TOKEN`, `GEMINI_API_KEY`, or `DATABASE_URL` credentials in API responses or frontend bundles.
- **Prompt Input Validation:** `AIDiscoverRequest` validates prompt length and numeric ranges via Pydantic v2, and Gemini responses are validated against `DietaryTag` enums and bounded ranges before filtering.
- **CORS Scope:** Restrict `CORS_ORIGINS` in production to deployed frontend origins rather than wildcards.

---

## 18. Known Limitations

- **Unauthenticated Live Swiggy MCP:** Probing `https://mcp.swiggy.com/food` without a Swiggy Builders Club OAuth token returns `HTTP 401 (Authentication required)`. Without live credentials (`SWIGGY_MCP_TOKEN`), `LiveSwiggyMCPProvider` automatically falls back to `VadodaraSeedProvider`, and live sandbox checkout/COD behavior cannot be exercised.
- **Simulated UPI Payments:** `"Send Simulated UPI Split"` and `"Mark Paid"` update `PodOrder.payment_status` in PostgreSQL without integrating a live UPI payment gateway or NPCI collect API.
- **Prototype Auth Model:** Student and Ops modes are toggled in the UI without user authentication/RBAC enforcement on backend endpoints.

---

## 19. Future Enhancements

*(Proposed roadmap items — not currently implemented in this codebase)*

- **Authenticated Swiggy Builders Club MCP Integration:** OAuth token lifecycle management for live Vadodara restaurant availability, dynamic prep times, and sandbox checkout.
- **Live UPI Deep-Linking & Webhook Settlement:** Razorpay/UPI collect intents with automated webhook reconciliation replacing simulated split state transitions.
- **Campus Authentication & Student Profiles:** University SSO / phone OTP login with saved Bhawan/room defaults and dietary preferences.
- **Automated Cut-Off Scheduler:** Background scheduler (e.g., APScheduler / pg_cron) automatically triggering `EXTEND_10M` or `MERGE_POD` at batch `cutoff_at` without manual Ops action.
