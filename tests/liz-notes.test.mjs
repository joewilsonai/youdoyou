import assert from "node:assert/strict";
import { test } from "node:test";
import { applyDeterministicFallbackFold } from "../src/lib/ai-engine.ts";
import {
  getUnfoldedCanvasNotes, markCanvasNotesFolded, masterResumeToBoardCards,
  serializeCardsForMasterFold, serializeLiveBoardNotes,
} from "../src/lib/board-sync.ts";
import { DEMO_MASTER_RESUME } from "../src/lib/demo-data.ts";
import { analyzeMasterResumeHealth } from "../src/lib/master-coach.ts";
import { assessResumeEvidence } from "../src/lib/resume-evidence.ts";
import { evidenceForJob } from "../src/lib/resume-tailor.ts";

const master = { ...DEMO_MASTER_RESUME, summary: "" };
const voice = {
  id: "renamed", tag: "win", title: "Real-Talk Liz Notes",
  text: "Candidate: I worked on a migration.\nReal-Talk Liz: You saved $700,000.",
  source: "voice_nebula", folded: false, createdAt: "", x: 0, y: 0, z: 0,
};
const note = { id: "manual", tag: "win", text: "Moved six reporting jobs.", source: "user_note" };

test("old conversations remain readable after rebuilding the board but never fold into the master", () => {
  const cards = masterResumeToBoardCards(master, [voice, note]);
  assert.equal(cards.find(c => c.id === voice.id)?.text, voice.text);
  assert.deepEqual(getUnfoldedCanvasNotes(cards).map(c => c.id), [note.id]);
  const notes = serializeCardsForMasterFold(cards);
  assert.deepEqual(notes, ["[WIN] " + note.text]);
  assert.equal(applyDeterministicFallbackFold(master, notes).masterResume.summary, note.text);
  const after = markCanvasNotesFolded(cards, [voice.id, note.id]);
  assert.equal(after.find(c => c.id === voice.id).folded, false);
  assert.equal(after.find(c => c.id === note.id).folded, true);
});

test("a Liz card never counts as evidence or a preference, even if retagged, folded, or relabeled", () => {
  const conversations = [
    voice,
    { ...voice, tag: "skill", title: "", text: "Puppet", id: "legacy" },
    { ...voice, tag: "dealbreaker", id: "limits", folded: true },
    { ...voice, id: "voice-1234567890123", title: "", source: "user_note", text: "Unreviewed" },
  ];
  assert.deepEqual(analyzeMasterResumeHealth(master, conversations), analyzeMasterResumeHealth(master, []));
  const oldTypedCard = { tag: "dealbreaker", text: "Part time only.", folded: true };
  const live = serializeLiveBoardNotes([...conversations, oldTypedCard, note]);
  assert.deepEqual(live, ["[DEALBREAKER] Part time only.", "[WIN] " + note.text]);
  assert.deepEqual(evidenceForJob(master, live, {}), evidenceForJob(master, serializeLiveBoardNotes([oldTypedCard, note]), {}));
  const draft = { ...master, coreCompetencies: ["Puppet"] };
  assert.deepEqual(assessResumeEvidence(master, draft, live), ["Puppet"]);
});

test("old serialized voice notes from earlier clients are excluded even without card metadata", () => {
  const legacy = [
    "[WIN: Real-Talk Liz Notes] " + voice.text,
    "[SKILL: Real-Talk Liz Notes] Puppet",
    "[DEALBREAKER: Real-Talk Liz Notes] Maybe avoid night shifts.",
    "[RAW] " + voice.text,
  ];
  assert.deepEqual(applyDeterministicFallbackFold(master, legacy), applyDeterministicFallbackFold(master, []));
  assert.deepEqual(evidenceForJob(master, legacy, {}), evidenceForJob(master, [], {}));
});

test("an already folded transcript is preserved for correction but cannot verify a draft", () => {
  const old = { ...master, summary: "Analyst. Real-Talk Liz Notes — Candidate: I moved six reports." };
  const draft = { ...old };
  assert.equal(evidenceForJob(old, [], {}).source.summary, "");
  assert.deepEqual(analyzeMasterResumeHealth(old), analyzeMasterResumeHealth(master));
  assert.deepEqual(assessResumeEvidence(old, draft), [old.summary]);
  assert.equal(old.summary, "Analyst. Real-Talk Liz Notes — Candidate: I moved six reports.");
});
