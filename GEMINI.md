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
     - Search open roles, import an employer posting and score fit. Keep secondary details in “Show me why”.
     - The review screen compares each proposed line with the applicant’s own evidence. Saving new facts requires an explicit decision. Review again before exporting a Word document, PDF or application kit.
     - The private extension requires an approved résumé and separate approval in the Chrome side panel. The applicant navigates the form and submits it.
  3. **Tracker** (`TrackerTab.tsx`) keeps applications and their status together.
- Signed-in accounts start with an empty board. Guest samples are fictional. Voice is disabled for this preview.
- Account settings offer a JSON backup, career data removal and permanent account deletion. Test the account boundary with two synthetic people.

## 3. Runtime configuration

- Use the installed versions in `package.json`, the variables in `.env.example` and the installation order in `README.md`. Only initialize a dedicated, empty project. Keep credentials server-side.
- Route handlers enforce admission and use server-side RPCs for account data, revisions, daily reservations and feedback. Personal provider calls have a separate daily allowance.
- Before selecting models, check each provider’s current tier list, compatibility, price and availability with the requested privacy settings. Use fictional examples to compare fit scoring and evidence selection separately.
- Run the application and tests with isolated fixtures. Never use production credentials for tests.

## 4. Next.js 16 Guardrails (Already Solved — Do Not Regress)

- `next.config.ts` enables `cacheComponents: true`:
  - **Do NOT add** `export const runtime = "nodejs"` or `export const dynamic = "force-dynamic"` to API routes — both fail Next.js 16 Turbopack builds with `cacheComponents`. Node.js is already the default runtime; `export const maxDuration` is fine.
  - **Do NOT call** `new Date()` or `Math.random()` directly during Server/SSR render paths (e.g. `masterResumeToBoardCards()` uses a deterministic default timestamp parameter and `NebulaVoiceInterview` uses a deterministic LCG PRNG for initial particles).

## 5. Build, Verification & Auto-Deploy

- Run `npm test`, `npx tsc --noEmit`, `npx eslint .` and `npm run build` in a clean checkout. Run `sh tests/career-rls.sh` and `node scripts/test-preview-db.mjs` with PostgreSQL server utilities available.
- Use `npm run pack:extension -- --private` for a local package. Bump the manifest and its version copies together. The ordinary app build excludes the package.
- A push to `main` triggers the production deployment workflow.
