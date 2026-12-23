import type { Workspace } from "@workspace/api-zod";

export function emptyEfficiency(): Workspace["efficiency"] {
  return {
    modelCalls: 0, enrichmentCalls: 0, modelCallsAvoided: 0,
    enrichmentCallsAvoided: 0, scriptedOperations: 0,
    explanation: "Avoided model calls count completed scripted workflow operations (one routing decision per stage or separate channel message). Avoided enrichment calls count duplicate, held, or unreachable records excluded before lookup. These are routing counts, not measured token or cost savings. Actual calls include attempts; this demo has no model/enrichment provider.",
  };
}

export function refreshEfficiency(workspace: Workspace): void {
  // Derive from immutable server events. A repeated cursor, GET, refresh, or
  // queue navigation cannot inflate counters or trigger a provider request.
  const completed = workspace.runs.flatMap(run => run.events).filter(event => event.status === "completed");
  workspace.efficiency.scriptedOperations = completed.length;
  workspace.efficiency.modelCallsAvoided = completed.length;
  workspace.efficiency.enrichmentCallsAvoided = workspace.runs.reduce((count, run) => count + run.duplicatesRemoved + run.held + run.unreachable, 0);
}
