# YouDoYou

Compare a job with your experience, decide whether to apply, and prepare a résumé you can stand behind. You review each change and submit the application yourself.

## Try a sample

Choose a fictional clinic manager, sales professional or technical applicant. Compare their experience with the job, look at the strongest evidence and review the suggested résumé. The sample works without a database or an AI key.

## Using your own information

1. Sign in with Google and paste your résumé or upload a Word, PDF or text file. Check the imported details. Notes stay one click away.
2. Paste a job or search open positions. Read the recommendation or expand the full comparison. You can stop here.
3. Choose **Make my resume**. Review every change. Confirm missing facts individually to save them to your main résumé. Check the final copy yourself. The app compares text with your source material and cannot independently confirm your employment history.
4. Download Word or PDF, prepare a cover letter and LinkedIn profile, then open the employer’s application and submit it yourself. Use the tracker to record what happened.

The limited preview has 50 member places and a waiting list. Hosted AI includes up to three runs per member per day, subject to the shared daily allowance. Reservations count even if a request fails. The allowance resets at midnight in Chicago. Using a personal key bills that provider account. The preview excludes voice calls and the private browser extension.

## Development

Use Node.js 26 and a fresh checkout with no production configuration. Run `npm ci`, then `npm run dev` and open [localhost](http://localhost:3000). Leave optional integrations unset to explore samples.

For an isolated development installation, use a dedicated Supabase project. Configure Google sign-in and the local `/auth/callback` redirect. Apply `sql/preview.sql`, `sql/vault.sql` and `sql/feedback.sql` in that order to an empty project. These are initialization scripts for that installation. Keep service credentials server-side. Set up the variables in [.env.example](.env.example) locally and use a separate provider key with a hard limit. Set the owner to the verified account UUID. Access starts closed, the hosted allowance starts at zero and the AI switch starts off. Set the daily allowance in millionths of a dollar in `ydy_preview.control.budget_micros` when configuring a new installation. The owner can see aggregate activity, account IDs, reservations and feedback at `/owner`.

## Checks

YouDoYou is built with Next.js 16, React 19, TypeScript, Tailwind CSS 4 and Supabase.

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the app for development |
| `npm run lint` | Checks code style |
| `npm test` | Runs the tests |
| `npm run build` | Type checks and builds for production |
| `npm run pack:extension -- --private` | Packages a private development copy under `.next/private/` |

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
