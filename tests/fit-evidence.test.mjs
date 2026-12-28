import test from "node:test";
import assert from "node:assert/strict";
import { assess, evidenceForJob } from "../src/lib/resume-tailor.ts";
import { jobFitLabel, hasFitScore } from "../src/lib/workspace-utils.ts";
import { runIncrementalWorkspaceRefresh } from "../src/lib/ai-engine.ts";

const requirements = ["Production deployment of autonomous agents", "Monitor system health", "Must run incident reviews"];
const job = { title: "Operations Engineer", company: "Crest", rawText: requirements.join("\n") };
const examples = ["Built support agents and took each one into production.", "Tracked service uptime and error trends.", "Assisted in post-incident reviews."];
const make = (bullets) => ({
  fullName: "Lark Doe", headline: "Operations Engineer", summary: "", coreCompetencies: [],
  certifications: [], education: [], projects: [], targetRoles: [],
  experience: [{ id: "a", company: "Oriole", role: "Engineer", dates: "2021–2025", location: "", bullets }],
});
const rate = (master, posting, rows, overallScore=4.5) => assess(evidenceForJob(master, [], posting),
  { evaluation: { overallScore, blockB_matches: rows } }, "", true).evaluation;
const linked = requirements.map((requirement, i) => ({
  requirement, evidenceId: "b0." + i, evidenceQuote: examples[i],
  severity: "high", status: i === 2 ? "partly" : "yes",
}));

test("three versions rank by cited meaning even at the same provider estimate", () => {
  const [weak, medium, strong] = [0,1,2].map(n => rate(make([...examples.slice(0,n), ...Array(2-n).fill("Packed orders."), examples[2]]), job, linked));
  assert.ok(weak.overallScore < medium.overallScore && medium.overallScore < strong.overallScore);
  assert.deepEqual(strong.blockB_matches.map(r=>r.status), ["verified","verified","partial"]);
  assert.equal(strong.applyThresholdMet,true);
  assert.ok(strong.overallScore<4.5);
  assert.match(strong.verdictSummary,/Direct matches for 2 of 3/);
});

test("an ungrounded, negated or stale citation cannot support a direct match", () => {
  const one = {...job, rawText: requirements[0]};
  for(const row of [{evidenceId:"b0.8"},{evidenceQuote:"Took it into production."},
    {status:"no"}, {evidenceQuote:"Never deployed the agents."}, {evidenceQuote:""}]) {
    const profile=make([row.evidenceQuote?.startsWith("Never") ? row.evidenceQuote : examples[0]]);
    const report=rate(profile,one,[{...linked[0],...row}]);
    assert.notEqual(report.blockB_matches[0].status,"verified");
  }
  const same=rate(make(examples),job,[{...linked[2],status:"yes"}]);
  assert.notEqual(same.blockB_matches[0].status,"verified");
});

test("résumé refresh preserves the correct employer and rechecks changed evidence without repeated discounts",async()=>{
  const master=make(examples);
  master.experience.push({...master.experience[0],id:"b",company:"Finch"});
  const initial=rate(master,job,[{...linked[0],evidenceId:"b1.0"},linked[1],linked[2]]);
  const refresh=async(existingEvaluation)=>(await runIncrementalWorkspaceRefresh({
    provider:"openrouter",scope:"resume_only",job,masterResume:master,existingEvaluation
  })).evaluation;
  const second=await refresh(initial);
  assert.equal(second.blockB_matches[0].sourceRole,"Engineer @ Finch");
  assert.equal(second.overallScore,initial.overallScore);
  assert.equal((await refresh(second)).overallScore,second.overallScore);
  master.experience.pop();
  const changed=await refresh(second);
  assert.equal(changed.blockB_matches[0].status,"missing");
  assert.ok(changed.overallScore<second.overallScore);
});

test("removing a real credential gap lifts the old limit, including a pre-upgrade score",async()=>{
  const job={title:"Nurse", company:"Loam", rawText:"Nursing license required"};
  const master=make([]);
  const initial=rate(master,job,[]);
  assert.equal(initial.applyThresholdMet,false);
  master.certifications=["Nursing license"];
  for(const existingEvaluation of [initial,{...initial,fitModel:undefined,overallScore:2.9}]) {
    const {evaluation}=await runIncrementalWorkspaceRefresh({job,masterResume:master,scope:"resume_only",provider:"openrouter",existingEvaluation});
    assert.equal(evaluation.blockB_matches[0].status,"verified");
    assert.ok(evaluation.applyThresholdMet);
  }
});

test("only validated, weighted clauses can support a recommendation or automatic skip", async () => {
  const master = make(examples);
  for (const rows of [[], [{ ...linked[0], requirement: "Deploy autonomous agents to production" }],
    [{ ...linked[0], severity: "low" }]]) {
    for (const estimate of [1, 5]) {
      const evaluation = rate(master, job, rows, estimate);
      assert.equal(evaluation.verdict, "review");
      assert.equal(evaluation.overallScore, 3);
      assert.equal(evaluation.applyThresholdMet, false);
      assert.equal(evaluation.verdictHeadline, "Review the fit");
      assert.doesNotMatch(evaluation.verdictSummary, /strong fit|direct matches|apply now/i);
      assert.equal(jobFitLabel({ job, evaluation }), "Review the fit");
      assert.equal(hasFitScore({ job, evaluation }), false);
      const previous = { ...evaluation, verdict: "strong_apply", overallScore: 5, applyThresholdMet: true };
      assert.equal(jobFitLabel({ job, evaluation: previous }), "Review the fit");
      assert.equal(hasFitScore({ job, evaluation: previous }), false);
      const refreshed = await runIncrementalWorkspaceRefresh({
        provider:"openrouter", scope:"resume_only", job, masterResume:master, existingEvaluation: previous,
      });
      assert.equal(refreshed.evaluation.verdict, "review");
      assert.equal(refreshed.evaluation.applyThresholdMet, false);
    }
  }
  const missing = rate(master, job, [{ requirement: requirements[0], status: "missing" }], 5);
  assert.equal(missing.verdict, "skip", "a checked requirement with no proof is different from having no requirement");
});

test("a real but unrelated quote cannot earn credit or lead the résumé, even after refresh", async () => {
  for (const [requirement, evidenceQuote] of [
    ["Kubernetes administration", "Answered phones."],
    ["React development", "Answered phones."],
    ["Build React interfaces", "Answered phones."],
    ["Vue development", "Restocked shelves."],
    ["Build Quasarix interfaces", "Restocked shelves."],
    ["Front-end programming", "Fielded incoming calls."],
    ["React development", "Developed dashboards in Vue."],
    ["Experience with SpruceForge", "Answered phones."],
    ["Quasarix administration", "Fielded incoming calls."],
    ["Build checkout pages using unfamiliar software", "Answered 40 phone calls daily."],
    ["SpruceForge development", "Restocked shelves."],
    ["Kubernetes administration", "Handled office administration."],
    ["Maintain Terraform deployments", "Maintained production deployments in Azure."],
    ["Optimize SQL queries", "Optimized NoSQL queries."],
    ["Build services in Java", "Built services in JavaScript."],
    ["Process payroll", "Restocked shelves."],
  ]) {
    const posting = { ...job, rawText: requirement };
    const master = make([evidenceQuote]);
    for (const status of ["verified", "partial"]) {
      const evaluation = rate(master, posting, [{ requirement, evidenceId: "b0.0", evidenceQuote, status }], 5);
      assert.equal(evaluation.blockB_matches[0].status, "missing", requirement);
      assert.equal(evaluation.applyThresholdMet, false);
      assert.deepEqual(evaluation.blockE_tailorPlan.proof, []);
    }
    const older = rate(master, posting, [{ requirement }], 5);
    const sourceRole = "Engineer @ Oriole";
    Object.assign(older.blockB_matches[0], { status: "verified", evidenceQuote, sourceRole, roleId: "a" });
    older.blockE_tailorPlan.proof = [{ requirement, quote: evidenceQuote, roleId: "a", sourceRole }];
    const { evaluation } = await runIncrementalWorkspaceRefresh({
      provider: "openrouter", scope: "resume_only", job: posting, masterResume: master, existingEvaluation: older,
    });
    assert.equal(evaluation.applyThresholdMet, false);
    assert.deepEqual(evaluation.blockE_tailorPlan.proof, []);
  }
});

test("named tool aliases, alternatives and genuine paraphrases can still support a match", () => {
  for (const [requirement, evidenceQuote] of [
    ["Kubernetes administration", "Operated K8s clusters at three sites."],
    ["Kubernetes administration", "Administré clústeres de Kubernetes en producción."],
    ["Proficiency in Python or SQL", "Built SQL checks for quarterly billing."],
    ["Maintain cloud services on AWS", "Ran production workloads on Amazon Web Services."],
    ["Own a revenue goal", "Carried a sales quota."],
    ["Monitor system health", "Tracked service uptime and error trends."],
    ["Handle incoming calls", "Answered phones."],
    ["Front desk reception", "Fielded inbound telephone calls."],
    ["Reception", "Answered phones."],
    ["Communication", "Answered phones."],
    ["Teamwork", "Answered phones."],
    ["Business development", "Generated new leads."],
    ["Business development", "Closed sales."],
    ["Curriculum development", "Designed classroom lessons."],
    ["Build React interfaces", "Desarrollé componentes en React."],
    ["Vue development", "Créé des interfaces Vue."],
    ["Build web interfaces", "Diseñé pantallas accesibles."],
    ["Customer service", "Answered 40 phone calls daily."],
    ["React development", "Construí aplicaciones con React.js."],
    ["React development", "Built interfaces with ReactJS."],
    ["React quickly to service outages", "Restored connectivity within minutes."],
    ["Quasarix development", "Développé des intégrations Quasarix."],
  ]) {
    const evaluation = rate(make([evidenceQuote]), { ...job, rawText: requirement },
      [{ requirement, evidenceId: "b0.0", evidenceQuote, status: "verified" }], 5);
    assert.equal(evaluation.blockB_matches[0].status, "verified", requirement);
    assert.equal(evaluation.applyThresholdMet, true);
  }
});
