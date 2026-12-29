# High-Level Design (HLD) — Aetheris AI SaaS Platform

> **Author / Architect:** Palash Tripathi (B.Tech CSE-AIML, Galgotias College of Engineering & Technology)
> **Live Deployment:** [https://aetheris-suite.vercel.app](https://aetheris-suite.vercel.app)
> **GitHub Repository:** [https://github.com/palasht251225/aetheris-ai-platform](https://github.com/palasht251225/aetheris-ai-platform)
> **Tech Stack:** Next.js 14 (App Router), React 18, TypeScript 5, Node.js Serverless Route Handlers, Google Gemini 1.5 Flash, Cloudinary Edge Media CDN, Tailwind CSS, Vercel

This document clearly separates the **Current Implemented Architecture (v1.0 MVP)** from the **Target Production-Scale Architecture (v2.0)** so you can speak with complete technical accuracy in system design and SDE interviews.

---

## 1. Requirements & Goals

### Functional Requirements
1. **Generative Text Studio:** Template-driven AI copywriting, SEO articles, social posts, product copy, and code review via LLM.
2. **Multi-Turn AI Copilot:** Persona-based conversational assistant retaining recent context (sliding window of the last 6 messages).
3. **Cloud Media Ingestion & Edge Transformation:** Upload local files or remote URLs to Cloudinary and dynamically generate transformed delivery URLs (`f_auto`, `q_auto`, `g_auto`, `g_face`, `ar_*`, filters, `e_background_removal`).
4. **Multimodal Vision Analysis:** Analyze images via Gemini Vision to generate captions, tags, and scene descriptions.
5. **Credit Metering & Plans:** Track usage credits per action and support plan tiers (Free, Pro, Enterprise) and credit top-ups.
6. **BYOK / Evaluation Resilience:** Allow custom API keys and provide a graceful simulation fallback when live keys are unavailable.

### Non-Functional Requirements
- **Low Media Latency:** Offload image transformations to CDN edge rather than serverless CPU.
- **Security Boundary:** Keep server secrets (`GEMINI_API_KEY`, `CLOUDINARY_API_SECRET`) strictly out of browser bundles.
- **High Availability for Demos:** 100% evaluation uptime via dual-mode adapter fallback.
- **Type Safety:** End-to-end TypeScript contracts across API boundaries and UI state.
- **Target Scale (v2.0):** Support 10k+ DAU, bursty LLM inference traffic, idempotent credit billing, and sub-500ms TTFT via streaming.

---

## 2. Current Implemented Architecture (v1.0 — MVP)

```mermaid
flowchart TD
    User(["End User / Browser"])

    subgraph Client["Presentation Layer (Next.js 14 + React 18)"]
        Landing["Landing & Creator Routes\n/, /creator"]
        Dashboard["Dashboard Shell\n/dashboard/*"]
        TextUI["Text Studio\n/dashboard/text-studio"]
        MediaUI["Media & Vision Studio\n/dashboard/media-studio"]
        ChatUI["AI Copilot Chat\n/dashboard/chat"]
        BillingUI["Billing & Settings\n/dashboard/billing, /settings"]
        Ctx["AppContext\n(React Context + localStorage)"]
        UrlBuilder["cloudinary-url.ts\n(Pure URL Builder)"]
    end

    subgraph BFF["Serverless BFF Layer (Node.js Route Handlers on Vercel)"]
        GenAPI["POST /api/generate\n(3+ credits)"]
        ChatAPI["POST /api/chat\n(1 credit, last 6 msgs)"]
        VisionAPI["POST /api/vision\n(3 credits)"]
        UploadAPI["POST /api/cloudinary/upload"]
        TransAPI["POST /api/cloudinary/transform"]
        CreditAPI["GET/POST /api/user/credits\n(Mocked)"]
    end

    subgraph Adapters["Domain Adapters (src/lib/)"]
        GeminiAdapter["gemini.ts\n(Live SDK + Simulator Fallback)"]
        CloudServer["cloudinary-server.ts\n(Node SDK - Server Only)"]
    end

    subgraph External["External Managed Services"]
        Gemini["Google Gemini 1.5 Flash\n(Text & Vision APIs)"]
        CloudCDN["Cloudinary Global Edge CDN\n(Storage + On-the-fly Transforms)"]
    end

    User --> Landing
    User --> Dashboard
    Dashboard --> TextUI & MediaUI & ChatUI & BillingUI
    TextUI & MediaUI & ChatUI & BillingUI --> Ctx

    TextUI --> GenAPI
    ChatUI --> ChatAPI
    MediaUI --> VisionAPI
    MediaUI --> UploadAPI
    MediaUI --> TransAPI
    MediaUI --> UrlBuilder
    BillingUI --> CreditAPI

    GenAPI & ChatAPI & VisionAPI --> GeminiAdapter
    UploadAPI --> CloudServer
    TransAPI --> UrlBuilder

    GeminiAdapter --> Gemini
    CloudServer --> CloudCDN
    UrlBuilder -.-> CloudCDN
```

### Key Characteristics of v1.0
- **Stateless Serverless Compute:** Deployed on Vercel with zero persistent database; user state (`subscription`, `history`, `assets`, `customApiKey`, `customCloudName`) is persisted client-side in `localStorage` via `src/context/AppContext.tsx`.
- **Single-Shot Inference:** `generateContent()` is called per request (no SSE streaming yet).
- **Simulated Billing:** `/api/user/credits` validates actions and returns mock responses; credit deduction is managed client-side in `AppContext`.

---

## 3. Core Data Flows

### A. Text Generation & Copilot Chat Flow

```mermaid
sequenceDiagram
    actor U as User
    participant UI as Next.js Client (Text Studio / Chat)
    participant Ctx as AppContext (localStorage)
    participant API as /api/generate or /api/chat
    participant G as gemini.ts Adapter
    participant LLM as Google Gemini 1.5 Flash

    U->>UI: Submit prompt / template fields
    UI->>Ctx: Check & deduct credits locally
    UI->>API: POST JSON payload (+ optional customApiKey)
    API->>API: Validate inputs & compose systemInstruction
    Note over API: For /api/chat, slice last 6 messages
    API->>G: generateAIText(prompt, systemInstruction)
    alt API Key Present & Healthy
        G->>LLM: model.generateContent(prompt)
        LLM-->>G: Generated text
        G-->>API: { text, simulated: false, model: "gemini-1.5-flash" }
    else Missing Key or API Error
        G-->>API: { text, simulated: true, model: "gemini-simulator-v1" }
    end
    API-->>UI: 200 OK JSON { text, creditsCost, simulated }
    UI->>Ctx: Save item to history
    UI-->>U: Render markdown output
```

### B. Media Ingestion, Edge Transformation & Vision AI Flow

```mermaid
sequenceDiagram
    actor U as User
    participant UI as Media Studio
    participant Up as POST /api/cloudinary/upload
    participant CS as cloudinary-server.ts
    participant CDN as Cloudinary Edge CDN
    participant Vis as POST /api/vision
    participant LLM as Gemini 1.5 Flash Vision

    U->>UI: Upload image file or paste URL
    UI->>Up: multipart/form-data or JSON { url }
    Up->>CS: upload_stream(buffer) [if configured]
    CS->>CDN: Store original asset (folder: aetheris-saas)
    CDN-->>CS: { asset_id, public_id, secure_url, width, height }
    CS-->>UI: Normalized CloudinaryAsset JSON

    Note over UI,CDN: Zero-Compute Edge Transforms
    U->>UI: Toggle aspect ratio, filter, g_face, or removeBackground
    UI->>UI: buildTransformedUrl(publicId, options)
    UI-->>CDN: Browser fetches transformed URL directly (f_auto,q_auto,...)
    CDN-->>U: Serves cached WebP/AVIF from nearest edge PoP

    Note over UI,LLM: Multimodal Analysis
    U->>UI: Click "Analyze with Vision AI"
    UI->>Vis: POST { imageUrl }
    Vis->>CDN: Fetch image bytes -> base64
    Vis->>LLM: generateContent([jsonPrompt, inlineData])
    LLM-->>Vis: { caption, tags, description }
    Vis-->>UI: Structured metadata
```

---

## 4. API Surface Contract (Current v1.0)

| Endpoint | Method | Responsibility | Request Body | Credits Cost | Backend Target |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `/api/generate` | `POST` | Template-based text & code generation | `{ templateId?, prompt?, fields?, customApiKey? }` | Template-defined (default `3`) | Gemini 1.5 Flash / Simulator |
| `/api/chat` | `POST` | Multi-turn persona chat (last 6 messages) | `{ messages[], role?, customApiKey? }` | `1` | Gemini 1.5 Flash / Simulator |
| `/api/vision` | `POST` | Multimodal image caption, tags, description | `{ imageUrl, prompt?, customApiKey? }` | `3` | Gemini 1.5 Flash Vision / Simulator |
| `/api/cloudinary/upload` | `POST` | Multipart file buffer or remote URL ingestion | `FormData(file)` or `{ url }` | `0` | Cloudinary Upload Stream / Demo Cloud |
| `/api/cloudinary/transform` | `POST` | Server-accessible transform URL builder | `{ publicId?, url?, options }` | `0` | Pure URL Builder (`cloudinary-url.ts`) |
| `/api/user/credits` | `GET` / `POST` | Fetch subscription or simulate refill/upgrade | `{ action: "refill" \| "upgrade", amount?, plan? }` | N/A | Mock Subscription Data |

---

## 5. Key Architectural Decisions & Trade-offs

| Decision | Problem Solved | Trade-off |
| :--- | :--- | :--- |
| **Zero-Compute Edge Offloading (Cloudinary)** | Image manipulation on serverless Node.js causes high RAM usage, slow cold starts, and timeouts. | Vendor dependency on Cloudinary URL syntax and paid add-ons (e.g., `e_background_removal`). |
| **Strict Server/Client Module Isolation** | Importing `cloudinary` Node SDK in `"use client"` components breaks Webpack (`Can't resolve 'fs'`). Split into `cloudinary-server.ts` and pure `cloudinary-url.ts`. | Slight code duplication in config helpers (`getCloudName` vs `getServerCloudName`), mitigated by clean boundaries. |
| **BFF via Next.js App Router** | Prevents leaking `GEMINI_API_KEY` and `CLOUDINARY_API_SECRET` to browsers while avoiding a separate Express service. | Serverless execution limits (timeout caps for long LLM calls; solved in v2.0 with streaming/queues). |
| **Dual-Engine Fallback Adapter** | Reviewers/users without API keys still experience a working product. | Must clearly badge `simulated: true` responses so users aren't misled about live vs demo inference. |
| **Sliding Window Context (`slice(-6)`)** | Bounds prompt token count, latency, and API cost during multi-turn chat. | Assistant forgets older turns beyond 6 messages (solved in v2.0 via rolling summarization or vector memory). |

---

## 6. Target Production-Scale Architecture (v2.0 — Interview Design)

If asked *"How would you evolve Aetheris to support 100k users in production?"*, present this evolved architecture:

```mermaid
flowchart TD
    Client(["Web / Mobile Clients"]) --> Edge["Global CDN / WAF / Vercel Edge"]
    Edge --> Auth["Auth Middleware\n(Clerk / Auth.js JWT)"]
    Auth --> RL["Rate Limiter\n(Upstash Redis Sliding Window)"]
    RL --> API["API Layer (Next.js Route Handlers)"]

    API --> Cache["Response & Asset Metadata Cache\n(Redis)"]
    API --> DB[("PostgreSQL / Supabase\nUsers, Credit Ledger, History, Assets")]
    API --> Queue["Async Job Queue\n(Inngest / BullMQ / SQS)"]

    API -->|"SSE Token Stream"| LLMGateway["LLM Gateway\n(Gemini + Fallback Models + Telemetry)"]
    Queue --> Worker["Background Workers\n(Heavy Vision, Batch Transforms, Webhooks)"]
    Worker --> LLMGateway
    Worker --> Cloud["Cloudinary CDN & Signed Uploads"]

    Pay["Stripe / Razorpay"] -->|"Signed Webhook\n(Idempotency Key)"| API
    API & Worker --> Obs["Observability\n(OpenTelemetry, Sentry, Token Cost Logs)"]
```

### Production Upgrades from v1.0 → v2.0
1. **Authentication & RBAC:** Add Clerk/Auth.js with HTTP-only session cookies and tenant isolation (`user_id` scoping on every DB query and Cloudinary folder).
2. **Server-Side Atomic Credit Ledger:** Replace `localStorage` deduction with a **PostgreSQL transaction + append-only `credit_ledger` table**:
   - Check balance with `SELECT ... FOR UPDATE` (or atomic conditional `UPDATE ... WHERE credits_balance >= :cost RETURNING ...`).
   - Reserve credits before calling LLM; refund/commit based on actual token usage (`prompt_tokens`, `completion_tokens`).
3. **True Token Streaming (SSE):** Switch from `generateContent()` to `generateContentStream()` and return a `ReadableStream` with `text/event-stream` to cut perceived TTFT from ~2-4s to <500ms.
4. **Signed Direct-to-Cloudinary Uploads:** Instead of buffering large files through Next.js API memory, issue short-lived **signed upload params** from `/api/cloudinary/sign` so browsers upload directly to Cloudinary (eliminating the 4.5MB serverless body limit on Vercel).
5. **Rate Limiting & Abuse Protection:** Per-user and per-IP sliding window limits in Upstash Redis (e.g., 20 req/min on Free, 120 req/min on Pro).
6. **Semantic / Prompt Caching:** Cache deterministic template generations (`SHA-256(templateId + normalizedFields)`) in Redis with TTL to save LLM spend.
7. **Idempotent Billing Webhooks:** Process Stripe/Razorpay `checkout.session.completed` webhooks with a unique `event_id` table constraint to prevent double credit grants.
8. **Security Hardening for BYOK & SSRF:**
   - Encrypt any stored user API keys at rest (AES-256-GCM / KMS) instead of keeping them in plain `localStorage`.
   - Validate remote URLs in `/api/cloudinary/upload` and `/api/vision` against an allowlist / block private IP ranges (`127.0.0.1`, `169.254.169.254`, `10.x.x.x`) to prevent **SSRF**.

---

## 7. Target Relational Database Schema (v2.0)

```mermaid
erDiagram
    USERS ||--|| SUBSCRIPTIONS : has
    USERS ||--o{ CREDIT_LEDGER : records
    USERS ||--o{ GENERATIONS : creates
    USERS ||--o{ MEDIA_ASSETS : owns
    USERS ||--o{ CHAT_SESSIONS : starts
    CHAT_SESSIONS ||--o{ CHAT_MESSAGES : contains

    USERS {
        uuid id PK
        string email UK
        string name
        string role
        timestamp created_at
    }
    SUBSCRIPTIONS {
        uuid id PK
        uuid user_id FK
        string plan "free|pro|enterprise"
        string status "active|past_due|canceled"
        int credits_balance
        string payment_customer_id
        timestamp renews_at
    }
    CREDIT_LEDGER {
        uuid id PK
        uuid user_id FK
        int delta "negative=spend, positive=refill"
        string reason "generation|chat|vision|refill|refund"
        string idempotency_key UK
        string reference_id
        timestamp created_at
    }
    GENERATIONS {
        uuid id PK
        uuid user_id FK
        string template_id
        text prompt
        text output
        string model
        int prompt_tokens
        int completion_tokens
        int credits_cost
        timestamp created_at
    }
    MEDIA_ASSETS {
        uuid id PK
        uuid user_id FK
        string public_id UK
        string secure_url
        string format
        int width
        int height
        int bytes
        jsonb ai_metadata
        timestamp created_at
    }
    CHAT_SESSIONS {
        uuid id PK
        uuid user_id FK
        string persona_role
        string title
        timestamp updated_at
    }
    CHAT_MESSAGES {
        uuid id PK
        uuid session_id FK
        string role "user|model|system"
        text content
        int token_count
        timestamp created_at
    }
```

---

## 8. Back-of-the-Envelope Capacity Estimation (v2.0 Target)

Assuming **10,000 DAU**:
- **Avg AI requests/user/day:** 5 → **50,000 LLM calls/day** (~0.6 RPS average; ~6–10 RPS peak with 10–15x burst factor).
- **Storage growth (text & chat metadata):** ~5 KB/generation × 50,000 = **250 MB/day** (~7.5 GB/month in PostgreSQL; easily handled by a single managed Postgres instance with read replicas later).
- **Media storage:** 2 images/user/day × 500 KB avg = **10 GB/day** → offloaded entirely to Cloudinary object storage & CDN (zero database blob storage).
- **Primary Bottleneck:** External LLM API latency & rate limits (TPM/RPM), **not** web servers. Mitigated via streaming, Redis prompt caching, token budgets, and multi-provider fallback routing.

---

## 9. Quick Interview Q&A Guide

1. **Q: Why didn't you build a separate Express backend?**
   > Next.js App Router Route Handlers act as a collocated BFF on Vercel serverless compute—giving us zero-config deployment, shared TypeScript types, and strict secret isolation without operating two separate services for an MVP.

2. **Q: What is the biggest gap in your current v1.0 implementation, and how would you fix it first?**
   > Client-side credit tracking (`localStorage`) can be manipulated via DevTools and isn't synced across devices. My first production milestone is moving auth to Clerk/Auth.js and enforcing atomic server-side deductions with a PostgreSQL `credit_ledger` table using idempotency keys.

3. **Q: Why did you split Cloudinary into `cloudinary-server.ts` and `cloudinary-url.ts`?**
   > The official Node SDK pulls in Node built-ins (`fs`, `http`, `stream`), which fail inside client bundles. Splitting upload operations (server-only) from deterministic URL building (isomorphic) kept both build health and preview latency optimal.

4. **Q: How would you handle a slow file upload over Vercel's request size limit?**
   > Replace server-proxied multipart uploads with **signed direct uploads**: the server signs upload parameters with `CLOUDINARY_API_SECRET`, the client uploads directly to Cloudinary, and a webhook or callback persists the asset metadata to Postgres.
