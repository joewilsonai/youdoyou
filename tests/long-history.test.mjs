import assert from "node:assert/strict";
import { test } from "node:test";
import { buildMasterResumeWithAi } from "../src/lib/ai-engine.ts";
import { readMaster } from "../src/lib/path-master.ts";
import { importLines, importSource } from "../src/lib/resume-import.ts";

// Fictional headings. Some employers contain title words and some tenures
// have only a single recorded date or no dates at all.
const roles = [
  ["Keeper, Lunar Maps", "Cloud Atlas", "January 2024 - Present"],
  ["Card Sorter", "Paper Woods", "2021 - 2023"],
  ["Pearl Diver", "The Director Guild", "September 2020"],
  ["Restorer, Ink & Cloth", "Hearth Arts", ""],
  ["Chief Weaver", "Spindle Works", "March 2017 – June 2019"],
  ["Rigger", "Helix Yard", "2015–2017"],
  ["Learning & Development", "Hope Hill", "2014"],
  ["Harbor Pilot", "Shell Bay", ""],
  ["Ceramist", "Clay Arcade", "2011 - 2013"],
  ["Glassblower", "Prism House", "2008 - 2010"],
  ["Bindery Hand", "Paper Woods", "Oct 2007"],
  ["Clockmaker", "West Dial", ""],
].map(([role, company, dates], i) => ({
  id: "exp-" + (i + 1), role, company, dates,
  location: i % 2 ? "Fable, MN" : "Fable, MN (Remote)",
  bullets: ["Filed record " + i + ".", "Checked sample " + i + "."],
}));

const markdown = [
  "# Indigo Vale -- Keeper of Lunar Maps", "## Professional Experience",
  ...roles.flatMap(({ role, company, location, dates, bullets }, i) => [
    "### " + company + " -- " + location, ...(i % 3 ? [] : [""]),
    "**" + role + "**" + (dates ? (i % 3 ? "\n" : ", ") + dates : "") + (i === 0 || i === 1 ? " (part time)" : ""),
    ...(i % 2 ? [] : [""]), ...bullets.map(b => "- " + b),
  ]),
  "## Education", "Fable College | 2006",
].join("\n");
const hints = {
  experience: [
    { ...roles[0], dates: "1995–2000", bullets: ["A made-up task."] },
    { role: roles[2].role, company: roles[3].company },
    { role: roles[4].company, company: roles[4].role },
    { role: "Invented title", company: "Invented firm" },
  ],
};

test("twelve Markdown jobs retain each full title, source date and duty with or without layout hints", () => {
  for (const master of [readMaster(markdown), importSource(importLines(markdown), {}), importSource(importLines(markdown), hints)]) {
    assert.equal(master.experience.length, roles.length);
    assert.deepEqual(master.experience, roles);
    assert.equal(master.education[0].school, "Fable College");
    assert.equal(master.fullName, "Indigo Vale");
    assert.equal(master.headline, "Keeper of Lunar Maps");
  }
});

test("a partial provider response does not truncate the uploaded employment history", async t => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ choices: [{ message: { content: JSON.stringify(hints) } }] }));
  const { masterResume } = await buildMasterResumeWithAi({
    provider: "openrouter", apiKey: "placeholder", rawResumeText: markdown,
    interviewAnswers: { proudestWin: "", hardestProblem: "", targetRoles: "", nonNegotiables: "" },
  });
  assert.deepEqual(masterResume.experience, roles);
});

test("ordinary job headings work for unfamiliar titles, even after another job", () => {
  const raw = [
    "Indigo Vale", "Employment History",
    "Clockmaker | West Dial | 2019–2022", "- Filed record 1.",
    "Glassblower", "Prism House", "Jan 2018 - Feb 2019", "- Filed record 2.",
    "Ceramist at Clay Arcade", "- Filed record 3.",
    "Harbor Pilot", "Shell Bay", "- Filed record 4.",
    "Rigger | Helix Yard | July 2016", "- Filed record 5.",
    "Fletcher", "Arrow Works | 2014 - 2015", "- Filed record 6.",
    "2012 - 2013", "Fiddler", "Bell Club", "- Filed record 7.",
  ].join("\n");
  for (const cv of [readMaster(raw), importSource(importLines(raw), {})]) {
    assert.deepEqual(cv.experience.map(e => [e.role, e.company, e.dates, ...e.bullets]), [
      ["Clockmaker", "West Dial", "2019–2022", "Filed record 1."],
      ["Glassblower", "Prism House", "Jan 2018 - Feb 2019", "Filed record 2."],
      ["Ceramist", "Clay Arcade", "", "Filed record 3."],
      ["Harbor Pilot", "Shell Bay", "", "Filed record 4."],
      ["Rigger", "Helix Yard", "July 2016", "Filed record 5."],
      ["Fletcher", "Arrow Works", "2014 - 2015", "Filed record 6."],
      ["Fiddler", "Bell Club", "2012 - 2013", "Filed record 7."],
    ]);
  }
});

test("only a complete local hint can resolve an ambiguous plain company-first pair", () => {
  const raw = [
    "Experience", "West Dial", "Clockmaker", "2019 - 2022", "- Filed record 1.",
    "Glassblower", "Prism House", "2016 - 2018", "- Filed record 2.",
  ].join("\n");
  const { experience } = importSource(importLines(raw), { experience: [
    { company: "West Dial", role: "Glassblower" },
    { company: "West Dial", role: "Clockmaker" },
    { company: "Glass", role: "Prism" },
    { company: "Prism House", role: "Invented title" },
  ] });
  assert.deepEqual(experience.map(e => [e.role, e.company, ...e.bullets]), [
    ["Clockmaker", "West Dial", "Filed record 1."],
    ["Glassblower", "Prism House", "Filed record 2."],
  ]);
});

test("a standalone date belongs to its marked title even when the employer and title have a blank line between them", () => {
  const raw = [
    "# Indigo Vale -- Keeper of Lunar Maps", "## Professional Experience",
    "### Cloud Atlas -- Fable, MN (Remote)", "", "**Keeper, Lunar Maps**", "January 2024 - Present (part time)",
    "", "- Filed record 0.", "- Checked sample 0.",
    "### Paper Woods -- Fable, MN", "", "**Card Sorter**", "2021 - 2023",
    "- Filed record 1.", "- Checked sample 1.",
  ].join("\n");
  for (const cv of [readMaster(raw), importSource(importLines(raw), hints)]) {
    assert.deepEqual(cv.experience, roles.slice(0, 2));
  }
});

test("a table can have a single date or no date without changing who owns a duty", () => {
  const raw = [
    "Indigo Vale", "Experience", "Company|Position|Dates|Duties",
    "West Dial|Clockmaker||Filed record 1.", "Prism House|Glassblower|April 2022|Filed record 2.",
  ].join("\n");
  assert.deepEqual(readMaster(raw).experience.map(e => [e.role, e.company, e.dates, ...e.bullets]), [
    ["Clockmaker", "West Dial", "", "Filed record 1."],
    ["Glassblower", "Prism House", "April 2022", "Filed record 2."],
  ]);
});

test("a wrapped duty containing at cannot split an employer in two", () => {
  const raw = [
    "Experience", "Clockmaker | West Dial | 2019–2022",
    "- Inspected clocks", "at the factory.", "- Restored dials", "starting at dawn.", "- Filed record 1.",
  ].join("\n");
  for (const cv of [readMaster(raw), importSource(importLines(raw), {})]) {
    assert.equal(cv.experience.length, 1);
    assert.deepEqual(cv.experience[0].bullets, ["Inspected clocks at the factory.", "Restored dials starting at dawn.", "Filed record 1."]);
  }
});
