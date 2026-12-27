# YouDoYou — LinkedIn Clipper & ATS Apply Sidekick

A private Chrome extension for saving LinkedIn jobs and reviewing application forms one page at a time.

## Private installation

Public preview builds leave the extension disconnected. A private Studio build requires `NEXT_PUBLIC_ENABLE_EXTENSION=true` and the signed-in account must match the configured owner.

1. Run `npm run pack:extension -- --private` and unzip `.next/private/youdoyou-linkedin-clipper.zip`.
2. Open `chrome://extensions` in Chrome 116 or newer.
3. Toggle **Developer mode** ON (top right).
4. Click **Load unpacked** and select the unzipped `youdoyou-linkedin-clipper` folder (if updating from v1.x, replace the folder and click the **↻ Reload** icon).
5. Sign in to the selected Studio site to connect. Switching sites or accounts clears the previous pairing and local data.

## Using the extension

### 1. LinkedIn Job Clipper + Inside-Connections & Hiring Team Capture
- **Save a job** with **+ Save Job** on LinkedIn. The clipper can also mirror LinkedIn’s own **Save** button. Choose **Evaluate →** to open the saved role in Studio, where you decide whether to score it.
- **Check progress.** **✓ Saved** on LinkedIn and **✓ Saved in Queue** in the popup mean the job is queued in Chrome. **✓ In YouDoYou** appears after the account confirms the save. If sync fails, reopen the popup to retry before you sign out.
- **Import visible jobs** from LinkedIn’s Saved Jobs tab with **Import N Saved Jobs → YouDoYou**. Repeat on each page. Open an individual posting to save the full description.
- **Contacts** can include hiring team cards, inside connections and alumni counts visible on the job page.

### 2. Application review

1. In the private Studio, review the resume for a specific Workday, Greenhouse, Lever or Ashby posting. Select **Share with side panel**.
2. Open that application, use the extension icon and choose **Review this application**. In the side panel, select **Preview this page**.
3. Check the employer, posting, fields and exact values. Replacements and resume attachments start unchecked. Attaching a file may upload it immediately. Choose **Fill selected fields** only for values you are ready to share with the site.
4. Check the results. On Workday, use the panel to request one missing row at a time where supported. Preview again after any change. Conflicting jobs or schools, uncertain dates, hidden controls, embedded forms and unsupported menus need manual review.
5. Handle sign-in, account creation, voluntary disclosures, consent, signatures, navigation and submission yourself. Preview each new page separately.

The panel flags visible cover letter uploads and text boxes for manual review. It shows **Required**, **Optional** or **Requirement unclear** based on the field’s own markings. For a shared or conflicting document label, check the employer’s instructions. Add the letter on the site yourself if needed.

On Workday, compare the account shown on the site with the résumé email in the panel. For split work dates, select the year before the month. When a role description contains paired quotation marks, the panel shows both the original and the proposed curved quotes. This change starts unchecked. Enter descriptions with ambiguous punctuation manually so that metrics and technical details keep their meaning.

The panel matches saved work answers to the same question. Save an answer in the panel to send it to your paired Studio for future use. Check Studio for confirmation. The extension keeps only the current approved resume and its answers in browser session memory. Studio can show one unfinished application the next day using the last reviewed page. A site may require sign-in again.

### 3. Opt-In LinkedIn Messaging & Notifications → Inbox Agent
- **LinkedIn Messaging** lets you save an open thread with **+ Capture DM**. To open it in Studio, use **Send to Inbox Agent →** in the widget or **Send to Inbox →** in the popup. Find it under **Tracker → Add messages → Saved messages**.
- **LinkedIn Notifications (`linkedin.com/notifications/*`):** Click **Capture Job Alerts → Inbox Agent** to capture only visible job, recruiter, interview, and application alerts.

## Strict Privacy & "You Press Submit" Guarantees

- **Saved jobs** sync to your signed-in account. **Export JSON** and **Clear** in the popup apply only to jobs still queued in Chrome. The extension keeps unsynced jobs, saved-job indicators and Inbox captures on this device. Signing out, deleting or wiping your account, or opening Studio with the extension disabled clears these local copies, including unsynced jobs.
- **Zero Background Scraping & Zero Credentials:** Never reads LinkedIn cookies, tokens, or credentials, and never makes background API calls to LinkedIn.
- **Inbox capture** previews the visible thread or alerts on the LinkedIn page while paired. Click a capture button to save a copy.
- **You press Submit.** The panel has no automatic next-page, submit or mass-apply operation.

## Offline checks

Run `node --test chrome-extension/tests/forms.test.mjs` from the project root. The DOM checks use synthetic HTML in an offline blank Chrome or Chromium page with a temporary profile. They skip explicitly if the browser is unavailable. They do not attempt a live application.
