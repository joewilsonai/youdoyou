# YouDoYou

**Filter harder. Tailor honestly. You press submit.**

YouDoYou is a free, open-source job search studio that runs in your browser. It tells you which jobs are worth your time, tailors your resume without making anything up, and keeps your applications in one place. It never applies for you.

**Try it: [youdoyou.joewilson.ai](https://youdoyou.joewilson.ai)**. Sign in with Google to start with your own resume, or pick **Explore Demo** to look around with sample data and no account.

## What it does

### Build one honest resume

- **Master Resume:** Upload PDF, DOCX, TXT or Markdown resumes (up to 10 MB each) and turn them into one `cv.md` that everything else draws from.
- **YouDoYouCanvas:** Pin wins, numbers, projects, links and dealbreakers to an open board as they happen, then fold them into your Master Resume.
- **Real-Talk Liz:** Talk it through with a blunt, warm AI voice coach who can see the screen you're on. She runs on Gemini Live.

### Decide what's worth applying to

- **Job search:** Searches 62 company job boards on Greenhouse, Ashby and Lever, plus four remote job feeds (Himalayas, Jobicy, Remote OK and Remotive), and ranks what it finds against your skills.
- **Add any job:** Paste a link or the job description. Greenhouse and Lever links are read through their public APIs, and other public careers pages are read directly. Closed postings get flagged.
- **Fit score:** Every job gets an A–H report and a score from 1.0 to 5.0. It calls out missing pay, impossible wish lists and hidden prompt injection, and tells you when to skip.

### Apply, and keep track

- **Tailored resume:** See each change next to the line it came from in your Master Resume, run 8 ATS checks, then save a PDF from your browser's print window.
- **Interview prep:** STAR stories drawn from your real experience, likely pushback, and questions to ask.
- **Pipeline:** Track each job as Evaluated, Shortlisted, Applied, Interviewing, Offer, Rejected, No answer or Skipped, with contacts and a message log. Export it as `applications.md` or CSV.
- **Import an old tracker:** Bring in an `applications.md` table. You see every job before it's added, and jobs you already have are left alone.
- **Inbox Agent:** Paste a recruiter message or drop in an `.eml` or `.txt` file, and it matches the message to a job in your Pipeline.
- **Application kit:** Download a `.zip` for one job, laid out for the `career-ops` command-line tool.

## Chrome extension

The extension saves LinkedIn jobs to YouDoYou, fills in application forms on 13 hiring platforms (including Greenhouse, Lever, Ashby and Workday), and captures LinkedIn messages when you click to capture them. It never presses Submit.

1. Download [youdoyou-linkedin-clipper.zip](https://youdoyou.joewilson.ai/youdoyou-linkedin-clipper.zip) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the unzipped `youdoyou-linkedin-clipper` folder.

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
npm install
cp .env.example .env.local
npm run dev
```

Open [localhost:3000](http://localhost:3000). The demo works with every setting left blank. Fill in `.env.local` to turn on the rest:

| Setting | What it turns on |
| --- | --- |
| `OPENROUTER_API_KEY` | Hosted AI for scoring, tailoring and summaries |
| `OPENROUTER_MODEL`, `OPENROUTER_FAST_MODEL` | Which OpenRouter models to use |
| `GEMINI_API_KEY` | Real-Talk Liz, and hosted AI when there is no OpenRouter key |
| `FREE_RUNS_PER_IP_DAY`, `FREE_RUNS_GLOBAL_DAY` | Daily limits on hosted AI runs |
| `UNLIMITED_QUOTA_EMAILS` | Accounts that skip those limits, separated by commas |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Google sign-in and saving to an account |
| `SUPABASE_SERVICE_ROLE_KEY` | Account deletion. Keep this one secret and on the server |

Sign-in also needs your own Supabase project with Google sign-in enabled and the `youdoyou_*` tables. This repository does not include a script to create those tables yet. [GEMINI.md](GEMINI.md#3-tech-stack--supabase-tables) lists their columns and the row-level security they need.

## Work on the code

YouDoYou is built with Next.js 16, React 19, TypeScript, Tailwind CSS 4 and Supabase.

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the app for development |
| `npm run lint` | Checks code style |
| `npm test` | Runs the tests |
| `npm run build` | Type checks and builds for production |
| `npm run pack:extension` | Packs the extension download from `chrome-extension/`. `dev` and `build` do this for you |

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
