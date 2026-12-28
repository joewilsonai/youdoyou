// The route contract is exercised without a provider, credential or database.
export const events = [];
export const fixture = {};
export async function readInput(req) {
  events.push("read");
  if (fixture.tooLarge) throw { status: 413 };
  return req.json();
}
export async function authorizeRun(req, body, operation) {
  events.push("authorize:" + operation);
  if (fixture.deny) throw { status: fixture.deny };
  return {
    owner: fixture.owner, userId: "applicant", apiKey: "approved-only",
    provider: fixture.provider, byok: true, model: "test-model",
    quota: { used: 1 },
  };
}
export async function localRun() {
  events.push("admission");
  if (fixture.deny) throw { status: fixture.deny };
  return { apiKey: "", model: "local-evidence", provider: "openrouter", quota: { used: 0 } };
}
export function routeError(error) {
  return Response.json({ error: "Unavailable" }, { status: error.status ?? 502 });
}
async function respond(options) {
  events.push(options.model === "local-evidence" ? "local" : "provider");
  fixture.options = options;
  if (fixture.providerError) throw new Error("raw provider detail");
  return { items: [], data: fixture.answer };
}
export const runCareerOpsEvaluationAndTailor = respond;
export const runIncrementalWorkspaceRefresh = respond;
export const buildMasterResumeWithAi = respond;
export const parseInboxWithAi = respond;
export const callStructuredJson = respond;
export const fallbackParseInboxLocally = () => [];
export async function findDirectApplyLinks(opts) {
  await respond(opts);
  return { candidates: [], bestMatch: null };
}
