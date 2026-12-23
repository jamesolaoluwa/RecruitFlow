import { createHash, randomBytes } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { GetDemoWorkspaceResponse, type Workspace } from "@workspace/api-zod";
import { hydrateSandbox, refreshUsage, type SandboxState } from "./engine";
import { FlowError } from "./errors";

export const IDLE_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_AGE_MS = 7 * IDLE_TTL_MS;
export const MAX_SESSIONS = 200;
export const MAX_PAYLOAD_BYTES = 262144;
export type SessionResult = { token: string; workspace: Workspace };
export interface DemoStore {
  create(failureDemo: boolean): SessionResult | Promise<SessionResult>;
  transact(token: string, mutate?: (state: SandboxState) => void): Workspace | Promise<Workspace>;
  cleanup(): number | Promise<number>;
}
export function tokenHash(token: string): string {
  if (!/^[a-f0-9]{64}$/.test(token)) throw new FlowError(401, "Start an isolated demo session first.");
  return createHash("sha256").update(token).digest("hex");
}
export const newDemoToken = () => randomBytes(32).toString("hex");
export function prepareState(payload: string, mutate: (state: SandboxState) => void): { payload: string; workspace: Workspace; changed: boolean } {
  const state = JSON.parse(payload) as SandboxState;
  const before = structuredClone(state);
  hydrateSandbox(state);
  mutate(state);
  refreshUsage(state);
  const changed = !isDeepStrictEqual(state, before);
  if (changed) state.workspace.revision++;
  const workspace = GetDemoWorkspaceResponse.parse(state.workspace);
  if (workspace.mode !== "demo" || !workspace.sampleData || workspace.inputPolicy !== "sample_only") throw new FlowError(503, "Only isolated fictional demo state is permitted in this store.");
  const serialized = JSON.stringify(state);
  if (Buffer.byteLength(serialized) > MAX_PAYLOAD_BYTES) throw new FlowError(429, "Demo workspace capacity reached. Keep this session or start another fictional demo.");
  return { payload: serialized, workspace, changed };
}
