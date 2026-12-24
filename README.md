# YouDoYou

**Filter harder. Tailor honestly. You press submit.**

YouDoYou is an independent, MIT-licensed hosted career studio based on [`career-ops`](https://github.com/career-ops-hq/career-ops) (MIT) and [`Dumped2Hire`](https://github.com/joewilsonai/d2h2). It brings rigorous AI job filtering, zero-fabrication resume tailoring, ATS linting, a living `YouDoYouCanvas`, and **Real-Talk Liz** (a live screen-aware Gemini Live voice coach) directly to the browser—so everyday job seekers do not need to set up Node.js or a terminal CLI.

> **Not affiliated with or endorsed by `career-ops`.** YouDoYou is an independent open-source project that respects the [`career-ops` Trademark Policy](https://github.com/career-ops-hq/career-ops/blob/main/TRADEMARK.md) and exports 100% compatible `cv.md`, `profile.yml`, A–H reports, and `.zip` application kits.

## What It Does (Phase 1 + Phase 2)

- **Master Resume Studio + YouDoYouCanvas:** Drop career wins, metrics, shipped projects, and dealbreakers onto an open canvas as they happen, then fold them cleanly into one verified `cv.md` Master Resume.
- **Real-Talk Liz Live Voice Coach (Gemini Live `gemini-live-1` WebRTC):** Talk through your wins, knockouts, and interview prep with a blunt, warm, audio-reactive voice coach (via interaction-scoped ephemeral tokens so API keys stay server-side).
- **Honest A–H Fit Scorecard (1.0–5.0):** Evaluates live fetched URLs (Greenhouse, Lever, Ashby, public careers pages with Liveness Gate) or pasted JDs—including catching unicorn specs, missing comp, and prompt-injection payloads, and explicitly telling you when to **Skip This Role**.
- **Side-by-Side Zero-Fabrication Diff + ATS PDF:** Inspect every single resume change next to its verified Master Resume source, check 8 live ATS lint rules (single-column flow, ligatures disabled, static system fonts, standard headers), and print/export a clean ATS PDF.
- **Interview Prep, Tracker Board & `career-ops` CLI Kit Export:** Grounded STAR stories, sharp hiring-manager questions, local application pipeline board (`applications.md` / CSV export), one-click `.zip` kit export, and the **"You Press Submit"** manual gate.

## Run Locally

```bash
npm install
cp .env.example .env.local # optional: add OPENROUTER_API_KEY / GEMINI_API_KEY for hosted runs + Real-Talk Liz
npm run dev
```
