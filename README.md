# WIN//ENGINE

**Universal Competitive Intelligence & Strategy Optimization Engine**

WIN//ENGINE turns competitive briefs, official rules, and live web sources into stress-tested, versioned master strategies. It combines grounded research, multi-perspective strategy drafting, adversarial red-team cross-examination, seeded Monte Carlo simulation, and an 8-gate quality audit inside a full-stack React + Express + TypeScript workbench.

---

## Core Features

### 7-Stage Autonomous Pipeline
Each run executes sequentially with live progress tracking and budget enforcement:

1. **Profiling & Gap Detection** — Builds the project profile and queues high-value research questions.
2. **Grounded Web Research** — Gathers web-grounded facts and rule citations via Gemini Search/URL grounding (respects budget ceilings and synthesis reserves).
3. **3-Perspective Strategy Generation** — Drafts three independent candidates under distinct lenses:
   - Low-risk / Minimax
   - Moderate-risk / Bayesian Expected Value
   - High-risk / Asymmetric upside
4. **Adversarial Red-Team Cross-Examination** — Runs Round 1 critiques (minimum **3 distinct critiques** per candidate across attack vectors) plus a **Round-2 independent disproof pass** specifically aimed at breaking the leading strategy.
5. **Compliance Gate Check** — Validates candidate tactics against documented competition rules and the project's integrity mode.
6. **Seeded Monte Carlo Simulation** — Runs deterministic trials (default `2,500`) with configurable opponent aggression, uncertainty spread, and reserve ratio, computing win rates, `P10 / P50 / P90`, max drawdown, and the Pareto frontier.
7. **Quality Gate & Arbitration** — Scores all candidates and synthesizes a versioned **Master Strategy** playbook with execution parameters, decision trees, contingencies, and recalculated timelines.

### Strategic Rigor Standards
- **Temporal Integrity** — Anchors every strategy to the current date, flags/rejects expired deadlines, and recalculates feasible milestone timelines.
- **Evidence Verification** — Tracks source URLs, publication dates, extracted claims, confidence, verification status, and automatically flags **unsupported numerical assumptions**. Supports single-URL ingestion and live citation checks.
- **Quantitative Justification** — Major recommendations include the calculation, explicit assumptions, rejected alternatives with expected values, and downside/base/upside sensitivity analysis.
- **Adversarial Pressure** — Enforces at least 3 distinct critiques per candidate (with automatic deficit retries) plus an independent Round-2 disproof pass on the leader.
- **Competitive Realism** — Models named competitors with structured **competitor profiles** (capabilities, incentives, threat levels, likely responses, evidence URLs) mapped into the opponent response matrix.

### 8-Gate Quality Report
Every Master Strategy is evaluated against:
1. Schema & Structural Completeness
2. Rule & Acceptable-Use Compliance
3. Temporal Integrity & Feasible Timeline
4. Evidence Provenance & Numeric Claims
5. Quantitative & Financial Justification
6. Adversarial Red-Team Pressure
7. Competitive Realism & Named Rivals
8. Contradiction & Freshness Check

### Multi-Provider Routing & Resilience
- Supports **Google Gemini**, **Groq**, **NVIDIA NIM**, **OpenAI**, **Anthropic**, **OpenRouter**, **Together AI**, **DeepSeek**, **Mistral**, **Fireworks AI**, **xAI**, **Cohere**, **Perplexity**, and **Custom OpenAI-compatible HTTPS endpoints**.
- All API keys stay strictly server-side (via environment variables or `.data/provider_vault.json`, both gitignored).
- Configure per-task primary/fallback chains and **Constant Backups** in **Settings** (dropdowns only show providers with active keys; unconfigured providers live under the Add Provider flow).
- **Hardened Circuit Breaker & Pacing**:
  - Separate circuit keys for grounded web-tool calls (`::tools`) vs. standard generation so search quotas don't block downstream strategy stages.
  - Permanent config errors (`HTTP 404` model-not-found, `401/403` auth errors) fail fast without retrying and emit actionable `model_config` alerts.
  - Transient `HTTP 429` rate limits back off and retry once honoring `Retry-After` / `"try again in Xs"` hints.
  - Strategy generation and Round-1 critiques execute sequentially with gentle pacing to avoid bursting provider TPM/RPM limits.
  - Half-open recovery probe tries the highest-ranked transiently paused backup before failing a route.
  - Updating a provider or routing rules clears affected circuits immediately; starting a fresh pipeline run resets stale transient cooldowns.

### Editable Analysis Prompts
Inspect, customize, and reset every system prompt and strategy lens used by the pipeline directly in **Settings → Prompts**.

### Workspace UX & Exports
- Two strategic focus themes: **Executive Slate & Bone** (light) and **Obsidian Strategy Room** (dark), built with hairline dividers, surface stepping, and `tabular-nums` ledger alignment.
- Full command palette (`Cmd/Ctrl + K`), live pipeline run log, outcome logging with Brier calibration / drift detection, and **Markdown / JSON export** (plus JSON project import).
- Built-in deterministic benchmark suite (`gb-suite-v2.1`, 12 checks) under **System Intelligence**.

---
<img width="2720" height="2960" alt="win_engine_architecture" src="https://github.com/user-attachments/assets/b730269d-3872-468a-94ea-f33e0d5821a2" />


## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide icons
- **Backend:** Express 4, TypeScript (`tsx` in dev, `node server.ts` in production), `@google/genai` (server-side)
- **Storage:** Local JSON persistence in `.data/` (gitignored):
  - `win_engine_store.json` — projects, evidence, contradictions, candidates, simulations, strategies, outcomes, alerts, attempts
  - `provider_vault.json` — server-side provider keys, routing chains, and test results (`0600` permissions)
  - Custom prompt overrides

---

## Getting Started

### Prerequisites
- Node.js 22+ (recommended) or compatible runtime with `npm`
- At least one API key (e.g., `GEMINI_API_KEY` for built-in web grounding, or any supported provider)

### Installation

```bash
npm install
cp .env.example .env
```

Add your API key(s) to `.env` (or configure them later in the **Settings** UI):

```env
GEMINI_API_KEY="your_gemini_api_key"
APP_URL="http://localhost:3000"
```

### Run Locally

```bash
npm run dev
```

The server starts on **http://localhost:3000** with Vite middleware mounted directly inside Express.

### Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Express + Vite dev server on port 3000 (`tsx server.ts`) |
| `npm run build` | Build the frontend bundle into `dist/` |
| `npm run start` | Run the production server (`node server.ts`) |
| `npm run lint` | Type-check the codebase (`tsc --noEmit`) |
| `npm run clean` | Remove build artifacts (`dist`, `server.js`) |

---

## Environment Variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | Recommended | Enables Gemini models and built-in Google Search / URL grounding |
| `APP_URL` | Optional | Public URL of the running instance |
| `GROQ_API_KEY` | Optional | Groq inference (default model: `openai/gpt-oss-120b`) |
| `NVIDIA_API_KEY` | Optional | NVIDIA NIM endpoint |
| `OPENAI_API_KEY` | Optional | OpenAI API |
| `ANTHROPIC_API_KEY` | Optional | Anthropic Claude API |
| `OPENROUTER_API_KEY` | Optional | OpenRouter multi-model pool |
| `PERPLEXITY_API_KEY` | Optional | Perplexity Sonar (supports live web citations) |
| `TOGETHER_API_KEY`, `DEEPSEEK_API_KEY`, `MISTRAL_API_KEY`, `FIREWORKS_API_KEY`, `XAI_API_KEY`, `COHERE_API_KEY` | Optional | Additional OpenAI-compatible providers |

Keys entered in the **Settings** tab override environment variables and remain strictly server-side (masked in all API responses).

---

## API Overview

| Domain | Endpoints |
| --- | --- |
| **Projects** | `GET /api/projects`, `POST /api/projects`, `POST /api/projects/import`, `DELETE /api/projects/:id`, `GET /api/projects/:id/workspace` |
| **Pipeline & Budget** | `POST /api/projects/:id/run`, `POST /api/projects/:id/cancel`, `POST /api/projects/:id/budget`, `PUT /api/projects/:id/competitors` |
| **Research & Evidence** | `POST /api/projects/:id/research`, `POST /api/projects/:id/evidence`, `POST /api/projects/:id/evidence/fetch-url`, `POST /api/projects/:id/evidence/verify-all`, `POST /api/projects/:id/evidence/:evId/verify`, `PATCH /api/projects/:id/evidence/:evId`, `DELETE /api/projects/:id/evidence/:evId` |
| **Contradictions & Questions** | `POST /api/projects/:id/contradictions/:cid/resolve`, `POST /api/projects/:id/questions/:qid` |
| **Simulation, Overrides & Outcomes** | `POST /api/projects/:id/simulate`, `POST /api/projects/:id/strategies/:version/override`, `POST /api/projects/:id/outcomes` |
| **Exports & Utilities** | `GET /api/projects/:id/export/markdown`, `GET /api/projects/:id/export/json`, `POST /api/tools/sanitize` |
| **System Intelligence** | `GET /api/system/intelligence`, `POST /api/system/benchmarks/run`, `POST /api/system/circuits/:endpointId/reset`, `POST /api/system/alerts/:alertId/ack` |
| **Settings (Providers & Routing)** | `GET /api/settings/providers`, `PUT /api/settings/providers/:providerId`, `POST /api/settings/providers/:providerId/test`, `PUT /api/settings/routing` |
| **Settings (Prompts)** | `GET /api/settings/prompts`, `PUT /api/settings/prompts/:promptId`, `POST /api/settings/prompts/:promptId/reset`, `POST /api/settings/prompts/reset-all` |

---

## Project Structure

```text
.
├── server.ts                      # Express API server & Vite middleware entry point
├── src/
│   ├── App.tsx                    # App shell, navigation, themes, state sync
│   ├── types.ts                   # Shared TypeScript domain types
│   ├── components/
│   │   ├── OverviewView.tsx       # Portfolio summary & quick launch
│   │   ├── ResearchView.tsx       # Evidence verification, URL ingestion & competitor profiles
│   │   ├── StrategyLabView.tsx    # Candidates, red-team critiques & Monte Carlo simulation
│   │   ├── MasterStrategyView.tsx # Playbook, 8-gate audit, timelines, financials & export
│   │   ├── SystemIntelligenceView.tsx # Health metrics, circuits, alerts & benchmarks
│   │   ├── SettingsView.tsx       # API key vault, task routing & constant backups
│   │   ├── PromptsSettingsPanel.tsx # Editable analysis prompts & reset controls
│   │   ├── NewProjectModal.tsx    # Project creation wizard with competitor profiles
│   │   ├── CommandPalette.tsx     # Keyboard command palette
│   │   ├── ConfirmDialog.tsx      # In-app confirmation dialogs
│   │   └── ToastHost.tsx          # Notification toasts
│   └── server/
│       ├── orchestrator.ts        # 7-stage pipeline runner & live progress tracking
│       ├── router.ts              # Multi-provider router, retries, circuit breakers
│       ├── providers.ts           # Provider catalog, vault persistence & fallback chains
│       ├── prompts.ts             # Default prompt catalog & override persistence
│       ├── research.ts            # URL fetching, date extraction & numerical claim checks
│       ├── strategy.ts            # Generation, red-team disproof, gates & arbitration
│       ├── simulation.ts          # Seeded Monte Carlo engine & Pareto ranking
│       ├── benchmarks.ts          # Golden benchmark suite (gb-suite-v2.1)
│       └── store.ts               # Local JSON store & calibration calculations
├── .env.example                   # Environment variable template
└── package.json
```

---

## Security Notes

- Do **not** commit `.env` or `.data/` (both are ignored in `.gitignore`).
- Custom provider base URLs and URL-fetch research endpoints enforce strict public HTTPS validation (blocking localhost, loopback, private IP ranges, and link-local addresses to prevent SSRF).
- API keys entered via the UI are stored server-side only and never sent back to the browser unmasked.
