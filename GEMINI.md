# YouDoYou — Cloud Engineering & Product Context

> Loaded automatically by Antigravity Remote Agents so cloud sessions can continue building **YouDoYou** (`https://youdoyou.joewilson.ai`) seamlessly from desktop, web, or mobile.

## 1. Product Identity & Naming Rules

- **Product:** **YouDoYou** (`https://youdoyou.joewilson.ai`) — *"Filter harder. Tailor honestly. You press submit."*
- **Open-Source Lineage (MIT):** Independent hosted career studio based on [`career-ops-hq/career-ops`](https://github.com/career-ops-hq/career-ops) (MIT) and [`joewilsonai/d2h2`](https://github.com/joewilsonai/d2h2).
- **Trademark & Branding Rules (Strict):**
  - Never claim affiliation with `career-ops` and never name the product or domain with `career-ops`. Attribute lineage cleanly (*"based on career-ops"*).
  - Never use the brand name **"Milanote"** anywhere in UI copy or code. Our spatial career board is named **`YouDoYouCanvas`**.
  - Never fabricate resume claims, metrics, employers, or skills. Every tailored bullet must trace back to the user's verified Master Resume or `YouDoYouCanvas` evidence cards.
  - Never auto-submit job applications. Always preserve the explicit **"You Press Submit"** manual gate.

## 2. Core User Flows & UX Principles

- **Clean 3-Room Studio** (`src/components/YouDoYouStudio.tsx`):
  1. **`YouDoYouCanvas`** (`src/components/MasterResumeTab.tsx`, `src/components/BrainDumpCanvas.tsx`, `src/lib/board-sync.ts`): Full-width bidirectional workspace linking the user's living spatial career canvas with their single canonical `cv.md` Master Resume.
     - Cards must never overlap on creation or auto-layout (`findNonOverlappingSlot` / `layoutNonOverlappingBoard`, starting below lane headers at `y >= 52`).
     - Pasting a URL into a Proof/Link card calls `/api/fetch-proof` (`src/app/api/fetch-proof/route.ts`) to SSRF-safely fetch and AI-summarize the link (including native GitHub repo + README extraction) into crisp resume-ready evidence.
  2. **`Jobs`** (`ScorecardTab.tsx`, `TailorDiffTab.tsx`, `ApplyPrepTab.tsx`, `JobSearchModal.tsx`, `NewJobModal.tsx`):
     - **Live Job Search** (`/api/search-jobs`): Scans 66 live sources (31 Greenhouse, 25 Ashby and 6 Lever company boards + Himalayas, Jobicy, Remote OK and Remotive, listed in `src/lib/job-sources.ts`) and ranks openings against the user's Master Resume.
     - **Live JD Fetcher** (`/api/fetch-jd`, `src/lib/jd-fetcher.ts`): Fetches live job descriptions from Greenhouse, Lever, Ashby, and public careers pages with a liveness gate.
     - **3-Step Job Workspace:** `1. Fit Score` (honest 1.0–5.0 A–H scorecard including prompt-injection detection and explicit Skip verdicts) → `2. Honest Resume & PDF` (side-by-side zero-fabrication diff, 8-rule ATS lint, career-length-aware multi-page HTML/PDF renderer — **do not** force experienced careers into 1 page) → `3. Interview & Submit` (grounded STAR stories, hiring-manager questions, `career-ops` `.zip` kit export, manual submit gate).
     - **Saved LinkedIn jobs** (`chrome-extension/background.js`, `/api/linkedin-queue`, `src/lib/linkedin-queue.ts`): the extension sends every save to the signed-in account itself, also with the site closed, and drops its own copy only for the jobs the account confirmed. One row per job in `youdoyou_workspaces` with an id starting `__linkedin__:`; `/api/vault` must never return or delete those rows. Not signed in or offline, the jobs stay in the extension.
  3. **`Pipeline`** (`src/components/TrackerTab.tsx`): Local/cloud application board with `applications.md` import and export, and CSV export. Imported jobs carry an `imported` field and show `ImportedJobPanel.tsx` instead of a scorecard until their posting is scored; never show a made-up score for them.
- **Welcome Gate, Blank-Slate Signed-In Start vs. Demo Mode** (`src/components/WelcomeGate.tsx`, `src/components/OnboardingWizard.tsx`):
  - **Signed-In Google Users:** Start 100% blank (zero Maya Chen sample resume, zero sample jobs) and go straight into the 3-step **Onboarding Wizard** with multi-file in-memory PDF/DOCX/TXT/MD resume parsing (`/api/parse-resume`).
  - **Interactive Demo Mode:** Clearly separated demo sandbox preloaded with Maya Chen + 3 realistic sample jobs (`4.6 Strong Apply`, `3.6 Tailor`, `2.1 Skip` with prompt-injection catch).
- **Floating Screen-Aware Real-Talk Liz Voice Coach** (`src/components/NebulaVoiceInterview.tsx`, `src/app/api/live-session/route.ts`):
  - Uses Gemini Live `v1beta` Live Interactions API (`model: "gemini-live-1"`, `store: false`, `thinking_level: "minimal"`, `speech_config: [{ voice: "Fola", language: "en-US" }]`) with interaction-scoped ephemeral `auth_tokens/...` and browser `InteractionWebRTCTransport` (`@google/genai`).
  - Blunt, warm, fact-driven, anti-BS veteran-recruiter voice persona (original AI coach — never impersonates any real person). Floats non-blockingly at bottom-right (minimizable to a living orb) so the user's canvas/resume stays visible and editable while receiving live screen context (`activeScreenLabel` + `activeScreenContext`) and queued mid-call screen-switch updates.
  - **Persistent Rolling Memory:** Automatically saves the last 40 turns per user (`localStorage` + RLS-protected `__liz_memory__` row in `youdoyou_workspaces` via `/api/vault`), injects prior chat and `YouDoYouCanvas` notes separately from the resume slice so Liz picks up where you left off without repeating herself, and clears cleanly via the header reset button, Wipe Data, or Account Delete.
- **Strong Privacy & 1-Click Delete Center** (`src/components/AccountPrivacyModal.tsx`, `/api/vault`, `/api/account/delete`):
  - Export JSON backup, Wipe All Career Data (`DELETE /api/vault`), or Delete Account Permanently (`POST /api/account/delete`).
  - `/api/account/delete` purges all `youdoyou_*` rows first and only removes the underlying Supabase Auth user if no unrelated profile row exists in `public.profiles`.

## 3. Tech Stack & Supabase Tables

- **Stack:** Next.js `16.5.3` (App Router, Turbopack), React `19.3.1`, TypeScript, Tailwind CSS v4, `@google/genai`, `@supabase/ssr`, `@supabase/supabase-js`, `mammoth`, `unpdf`, `jszip`, `lucide-react`.
- **Supabase Tables (strict RLS `auth.uid() = user_id`, `ON DELETE CASCADE`):**
  - `public.youdoyou_vaults` (`user_id`, `onboarding_completed`, `master_resume`, `board_cards`, `created_at`, `updated_at`)
  - `public.youdoyou_workspaces` (`id`, `user_id`, `payload`, `updated_at`)
  - `public.youdoyou_usage` (`user_id`, `day`, `runs_used`)
- **Environment Variables** (see `.env.example`; never commit secrets):
  - `GEMINI_API_KEY`, `FREE_RUNS_PER_IP_DAY`, `FREE_RUNS_GLOBAL_DAY`
  - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`

## 4. Next.js 16 Guardrails (Already Solved — Do Not Regress)

- `next.config.ts` enables `cacheComponents: true`:
  - **Do NOT add** `export const runtime = "nodejs"` or `export const dynamic = "force-dynamic"` to API routes — both fail Next.js 16 Turbopack builds with `cacheComponents`. Node.js is already the default runtime; `export const maxDuration` is fine.
  - **Do NOT call** `new Date()` or `Math.random()` directly during Server/SSR render paths (e.g. `masterResumeToBoardCards()` uses a deterministic default timestamp parameter and `NebulaVoiceInterview` uses a deterministic LCG PRNG for initial particles).

## 5. Build, Verification & Auto-Deploy

- **Local/Cloud Check:** Run `npm run build` before pushing any changes.
- **Checks:** `.github/workflows/checks.yml` runs lint, tests (once there are any) and the build on every pull request, and again before every deploy. If it fails, nothing goes live.
- **Extension download:** `public/youdoyou-linkedin-clipper.zip` is not in git. `npm run dev` and `npm run build` pack it from `chrome-extension/`, so the site always serves the current code, and the site reads the version it shows from `chrome-extension/manifest.json`. A pull request that changes the extension must raise that version (and the copies `tests/extension-download.test.mjs` names), or its checks fail: the version is how people who already installed it hear about an update.
- **Automatic Production Deployment:** Every push to `main` triggers `.github/workflows/deploy.yml`, which pulls production settings from Vercel, builds, and deploys directly to **`https://youdoyou.joewilson.ai`**. No local Mac is required to ship changes.
