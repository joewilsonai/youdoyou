// Reading pasted emails: what kind it is, which job it is about, and whether it is a scam.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEMO_MASTER_RESUME, DEMO_WORKSPACES } from "../src/lib/demo-data.ts";
import {
  buildApplyPacketFromWorkspace,
  detectRecruiterScamSignals,
  fallbackParseInboxLocally,
  matchWorkspaceCandidate,
  stripEmlHeadersAndExtractMeta,
} from "../src/lib/inbox-agent.ts";

const JOBS = [
  { id: "ws-1", company: "Beacon Hill, Inc.", title: "AI Trainer", trackerStatus: "applied" },
  { id: "ws-2", company: "Beacon Hill, Inc.", title: "Customer Success Lead", trackerStatus: "applied" },
  { id: "ws-3", company: "Linear", title: "Support Engineer", trackerStatus: "evaluated" },
];
const email = (subject, body, from = "Pat Lee <pat@beaconhill.com>") =>
  `From: ${from}\nTo: maya@example.com\nSubject: ${subject}\nDate: Thu, 24 Dec 2026 10:00:00 +0000\n\n${body}`;
const read = (...args) => fallbackParseInboxLocally(email(...args), JOBS)[0];

for (const [kind, status, body] of [
  ["interview_invite", "interviewing", "We would like to invite you to an interview for the AI Trainer role at Beacon Hill."],
  ["offer", "offer", "We are excited to offer you the AI Trainer role at Beacon Hill."],
  ["application_update", "applied", "Thank you for applying to Beacon Hill. We received your application."],
]) {
  test(`an email is read as ${kind}`, () => {
    const item = read("Beacon Hill update", body);
    assert.equal(item.kind, kind);
    assert.equal(item.suggestedStatus, status);
    assert.match(item.matchedWorkspaceId, /^ws-[12]$/);
    assert.equal(item.contact.email, "pat@beaconhill.com");
  });
}

test("a rejection is read as one, even when it thanks you for applying", () => {
  const item = read("Your application to Beacon Hill", "Thank you for applying. We have decided to move forward with other candidates.");
  assert.equal(item.kind, "rejection");
  assert.ok(item.suggestedStatus);
});

test("an email is matched to the right job", () => {
  const match = (company, title) => matchWorkspaceCandidate(company, title, JOBS)?.id;
  assert.equal(match("Beacon Hill", "Sr. Customer Success Lead"), "ws-2");
  assert.equal(match("BeaconHill", "AI Trainer"), "ws-1");
  assert.equal(match("LINEAR", undefined), "ws-3");
  assert.equal(match("Acme", "AI Trainer"), undefined);
  assert.equal(match("", "AI Trainer"), undefined);
});

test("scams are caught", () => {
  for (const text of [
    "Kindly pay the $50 training fee before onboarding.",
    "Contact our hiring manager on WhatsApp for the interview.",
    "Send your bank account number and SSN.",
    "No interview required, instant job offer!",
  ])
    assert.ok(detectRecruiterScamSignals(text).length > 0, text);
  assert.ok(detectRecruiterScamSignals("I am a recruiter at Google with a job offer", "google.hr@gmail.com").length > 0);
  assert.equal(read("Job", "Kindly pay the $50 training fee before onboarding.").kind, "scam_warning");
});

test("an ordinary recruiter email is not called a scam", () =>
  assert.deepEqual(
    detectRecruiterScamSignals("Hi Maya, I am a recruiter at Beacon Hill. Are you free for a call on Tuesday?", "pat@beaconhill.com"),
    []
  ));

test("a raw email is decoded", () => {
  const meta = stripEmlHeadersAndExtractMeta(
    [
      "From: =?UTF-8?B?Sm9zw6k=?= <jose@acme.com>",
      "Subject: =?UTF-8?Q?Caf=C3=A9_role?=",
      'Content-Type: multipart/alternative; boundary="b0undary1234"',
      "",
      "--b0undary1234",
      "Content-Type: text/plain; charset=utf-8",
      "Content-Transfer-Encoding: quoted-printable",
      "",
      "Let=E2=80=99s talk about the r=",
      "ole.",
      "--b0undary1234--",
    ].join("\r\n")
  );
  assert.equal(meta.fromName, "José");
  assert.equal(meta.fromEmail, "jose@acme.com");
  assert.equal(meta.subject, "Café role");
  assert.equal(meta.body, "Let’s talk about the role.");
});

test("plain text with a colon is not mistaken for an email", () =>
  assert.equal(stripEmlHeadersAndExtractMeta("Note: call Pat\n\nabout the role").body, "Note: call Pat\n\nabout the role"));

test("the form filler gets the direct link and a split name", () => {
  const ws = { ...DEMO_WORKSPACES[0], job: { ...DEMO_WORKSPACES[0].job, directApplyUrl: "https://acme.com/apply" } };
  const packet = (fullName) => buildApplyPacketFromWorkspace({ ...DEMO_MASTER_RESUME, fullName }, ws, "cv.pdf");
  assert.equal(packet("Maya Chen").directApplyUrl, "https://acme.com/apply");
  for (const [name, first, last] of [["Maya L. Chen", "Maya", "Chen"], ["Ana de la Cruz", "Ana", "de la Cruz"], ["Cher", "Cher", ""]])
    assert.deepEqual([packet(name).firstName, packet(name).lastName], [first, last]);
});
