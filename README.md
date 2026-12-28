# YouDoYou

**Filter harder. Tailor honestly. You press submit.**

YouDoYou is a free, open-source job search studio that runs in your browser. It tells you which jobs are worth your time, tailors your resume without making anything up, and keeps your applications in one place. It never applies for you.

The hosted workspace is private. Registration is closed.

## What it does

### Build one honest resume

- **Master Resume:** Upload PDF, DOCX, TXT or Markdown resumes (up to 4 MB each) and turn them into one `cv.md` that everything else draws from.
- **YouDoYouCanvas:** Pin wins, numbers, projects, links and dealbreakers to an open board as they happen, then fold them into your Master Resume.
- **Spill It:** Type what you remember about a role. Review proposed lines before adding them. Voice needs a separate service.

### Decide what's worth applying to

- **Job search:** Searches 62 company job boards on Greenhouse, Ashby and Lever, plus four remote job feeds (Himalayas, Jobicy, Remote OK and Remotive), and ranks what it finds against your skills.
- **Add any job:** Paste a link or the job description. Greenhouse and Lever links are read through their public APIs, and other public careers pages are read directly. Closed postings get flagged.
- **Job fit:** Compare the posting with evidence from your work history. Review missing qualifications and unknowns before deciding whether to apply.

### Apply, and keep track

- **Tailored resume:** See each change next to the line it came from in your Master Resume, run 8 ATS checks, then save a PDF from your browser's print window.
- **Interview prep:** STAR stories drawn from your real experience, likely pushback, and questions to ask.
- **Pipeline:** Track each job as Evaluated, Shortlisted, Applied, Interviewing, Offer, Rejected, No answer or Skipped, with contacts and a message log. Export it as `applications.md` or CSV.
- **Import an old tracker:** Bring in an `applications.md` table. You see every job before it's added, and jobs you already have are left alone.
- **Inbox Agent:** Paste a recruiter message or drop in an `.eml` or `.txt` file, and it matches the message to a job in your Pipeline.
- **Application kit:** Download a `.zip` for one job, laid out for the `career-ops` command-line tool.

## Chrome extension

The extension saves LinkedIn jobs to YouDoYou, fills in application forms on 13 hiring platforms (including Greenhouse, Lever, Ashby and Workday), and captures LinkedIn messages when you click to capture them. It never presses Submit.

The extension is optional and disabled by default. The app build does not publish a download. See the [extension notes](chrome-extension/README.md) for local development.

## Your data

- **Signed in:** Your resume, canvas, Pipeline, saved LinkedIn jobs and recent chat with Liz are stored in your account.
- **Demo mode:** Your work stays in your browser's local storage.
- **AI:** The text needed for a task is sent to the AI provider handling it.
- **Your own API key:** You can use an OpenRouter, Anthropic, OpenAI or Gemini key. It is saved in your browser and sent with each request that needs it. The server does not store it.
- **Leaving:** Export everything as JSON, wipe your career data, or delete your account from the account menu.

## Run it locally

You need Node.js 20.9 or newer. The automated checks use Node.js 26.

```bash
git clone https://github.com/joewilsonai/youdoyou.git
cd youdoyou
npm ci
npm test
npm run dev
```

Open [localhost:3000](http://localhost:3000). Without settings you will see a private workspace with sign-in unavailable. Use a clean checkout and fictional data for tests. Keep production credentials out of development.

### Private installation

1. Use a new, empty Supabase project for this installation. Run [preview.sql](sql/preview.sql), [vault.sql](sql/vault.sql), then [feedback.sql](sql/feedback.sql) in order. Run each once.
2. Configure the canonical site origin and disable new account registration. Provision a confirmed owner in Supabase Auth and record the account UUID. For private email codes, include `{{ .Token }}` in the Magic Link email template. For Google, configure the provider and allow the exact site callback at `/auth/callback`.
3. Copy [.env.example](.env.example) to an untracked local configuration file in the isolated checkout. Set all database credentials for the same dedicated project before enabling either database flag. Use deployment settings for a hosted build. Rebuild after changes to public variables.
4. Verify the owner can sign in, sign out and return to the saved workspace. Leave registration closed. AI starts paused with a zero daily budget. Set an approved budget in `ydy_preview.control` before enabling hosted runs.

| Setting | Purpose |
| --- | --- |
| `YDY_APP_ORIGIN` | Exact site origin without a trailing slash |
| `YDY_OWNER_ID` | Confirmed owner’s Auth UUID |
| `YDY_PREVIEW_OPEN` | Keep false for a private workspace |
| `YDY_OWNER_EMAIL_LOGIN` | Enable for private email codes, leave disabled for Google |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Project URL and client key |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only key from the same project |
| `YDY_DEDICATED_DB`, `NEXT_PUBLIC_YDY_DEDICATED_DB` | Enable server and browser access to the configured dedicated project |
| `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `OPENROUTER_FAST_MODEL` | Optional hosted AI credentials and model choices |

## Work on the code

YouDoYou is built with Next.js 16, React 19, TypeScript, Tailwind CSS 4 and Supabase.

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the app for development |
| `npm run lint` | Checks code style |
| `npm test` | Runs the tests |
| `npm run build` | Type checks and builds for production |
| `npm run pack:extension -- --private` | Produces a local package for review |

| Folder | What's in it |
| --- | --- |
| `src/app/api/` | Server routes |
| `src/components/` | The studio's screens |
| `src/lib/` | Scoring, tailoring, job fetching, exports and shared code |
| `chrome-extension/` | The Chrome extension |
| `tests/` | Tests |

If you change the extension, raise its version in `chrome-extension/manifest.json`, or the checks fail.

Every pull request runs lint, tests and a build. **Merging to `main` deploys to the live site** once those checks pass.

Read [GEMINI.md](GEMINI.md) before you change anything. It holds the product rules, including the two that matter most: never invent resume claims, and never submit an application for someone.

## Credits and license

YouDoYou is based on [`career-ops`](https://github.com/career-ops-hq/career-ops) (MIT) and [`Dumped2Hire`](https://github.com/joewilsonai/d2h2). It is an independent project, not affiliated with or endorsed by `career-ops`, and it follows the [`career-ops` trademark policy](https://github.com/career-ops-hq/career-ops/blob/main/TRADEMARK.md).

[MIT](LICENSE) © 2026 Joe Wilson
