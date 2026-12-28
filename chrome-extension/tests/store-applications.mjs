// Deliberately synthetic forms. No third-party employer assets or real applicants.
export const urls = {
  Workday: "https://example.wd5.myworkdayjobs.com/en-US/Jobs/job/Chicago/Engineer_R42/apply",
  Greenhouse: "https://job-boards.greenhouse.io/example/jobs/42",
  Lever: "https://jobs.lever.co/example/sample/apply",
  Ashby: "https://jobs.ashbyhq.com/example/sample/application",
};
const section = {
  Workday: 'data-automation-id="workExperience-1"',
  Greenhouse: 'data-section="work_experience[0]"',
  Lever: 'id="workHistory-1"',
  Ashby: 'name="employment_history[0]"',
};
const style = `
*{box-sizing:border-box}
body{margin:0;color:#163043;background:#f1f6f8;font:16px/1.45 system-ui,sans-serif}
header{background:white;border-bottom:1px solid #d7e2e5;padding:18px 8%;display:flex;align-items:center;gap:12px}
header b{font-size:19px;letter-spacing:-.03em}
header i{font:700 18px system-ui;background:#0c7169;color:white;border-radius:10px;padding:9px 11px}
header small{margin-left:auto}@media (min-width:1000px){main{margin-left:5% !important}}
small{font-size:14px;color:#506970}
main{max-width:840px;margin:30px auto;padding:0 30px}
h1,h2,p{margin:0}
h1{font-size:32px;line-height:1.1;letter-spacing:-.04em;margin:5px 0}
p{color:#4d6470}
section{padding:26px 30px;margin:20px 0;background:white;border:1px solid #dbe4e7;border-radius:16px;display:grid;grid-template-columns:1fr 1fr;gap:16px 22px}
h2{font-size:21px;letter-spacing:-.03em}
h2,p,.wide,.check{grid-column:1/-1}
label{font-size:15px;font-weight:600;display:block}
input,textarea{display:block;width:100%;border:1px solid #afc2ce;border-radius:8px;background:#fcfdfe;color:#163043;padding:9px 12px;font:16px/1.4 system-ui;margin:6px 0 0}
input[type=checkbox]{display:inline;width:18px;height:18px;vertical-align:middle;margin:0 6px 0 0}
textarea{height:252px}
button{padding:12px 20px;border:0;background:#135d5c;color:white;border-radius:10px;font:600 16px system-ui}
`;

export function application(board, person) {
  const contact = (id, label, type = "text") => {
    const control = `<input id="${id}" name="${id}" type="${type}" data-check="${id}" required>`;
    if (board === "Lever") return `<div class="application-question"><div class="application-label">${label}</div>${control}</div>`;
    return `<div class="${board === "Ashby" ? "ashby-application-form-field-entry" : "field"}"><label for="${id}">${label}</label>${control}</div>`;
  };
  return `<!DOCTYPE html><html lang="en"><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action 'none'">
  <title>Example application</title><style>${style}</style>
  <header><i>F</i><b>Fieldstone Works</b><small>Example application</small></header>
  <main>
  <small>OPEN POSITION</small>
  <h1>${person.job.title}</h1><p>${person.city} &nbsp; · &nbsp; Full time</p>
  <form>
  <section id="contacts">
    <h2>Contact details</h2>
    ${["Greenhouse", "Workday"].includes(board) ? contact("firstName","First Name") + contact("lastName","Last Name") :
      contact("fullName","Full name") + contact("location","Current location")}
    ${contact("email","Email","email")} ${contact("phone","Phone","tel")}
  </section>
  <section ${section[board]} data-block="work">
    <h2>Work experience</h2>
    <label>Job title<input data-check="title"></label>
    <label>Company<input data-check="employer"></label>
    ${board === "Workday" ? `<div data-automation-id="formField-startDate">From
      <div style="display:flex;gap:8px">
        <input data-check="month" data-automation-id="dateSectionMonth-input" role="spinbutton" aria-label="Month" placeholder="MM" maxlength="2">
        <input data-check="year" data-automation-id="dateSectionYear-input" role="spinbutton" aria-label="Year" placeholder="YYYY" maxlength="4">
      </div></div>` : '<label>Start date<input data-check="start" type="month"></label>'}
    <label>End date<input data-check="end" type="month"></label>
    <label class="check"><input data-check="current" type="checkbox">I currently work here</label>
    <label class="wide">Role description<textarea data-check="bullets"></textarea></label>
  </section>
  <section data-block="documents">
    <h2>Documents</h2>
    <label class="wide">Résumé<input type="file" accept=".docx" id="resume"></label>
    <label class="wide">Cover letter (optional)<input type="file" id="letter"></label>
  </section>
  <section id="declaration">
    <h2>Signature and consent</h2>
    <label class="check"><input type="checkbox" id="consent">I confirm my answers are accurate.</label>
    <label class="wide">Signature<input id="signature" aria-label="Full name"></label>
    <button type="submit">Submit application</button>
  </section>
  </form></main></html>`;
}
