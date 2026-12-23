import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { GetDemoWorkspaceResponse, type Workspace } from "@workspace/api-zod";
import { createSandbox, type SandboxState } from "./engine";
import { FlowError } from "./errors";
import { IDLE_TTL_MS, MAX_AGE_MS, MAX_SESSIONS, newDemoToken, prepareState, tokenHash, type DemoStore } from "./storage-policy";
import { configuredNeonDemoStore } from "./neon-store";

function workspaceRoot(): string {
  let current = process.cwd();
  while (!existsSync(join(current, "pnpm-workspace.yaml"))) {
    const parent = dirname(current);
    if (parent === current) throw new Error("Cannot find the workspace root for isolated demo storage.");
    current = parent;
  }
  return current;
}

// DEVELOPMENT SANDBOX ONLY. Never use the filesystem as production persistence.
export class SandboxStore {
  private readonly db: DatabaseSync;
  constructor(path?: string, private readonly clock: () => number = Date.now) {
    if (process.env.NODE_ENV === "production") throw new FlowError(503, "Sandbox storage is development-only. Reviewed Neon runtime storage is required before publishing.");
    const filename = path ?? resolve(workspaceRoot(), ".local/recruitflow-sandbox/demo.sqlite");
    if (filename !== ":memory:") mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(filename);
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS demo_sessions (token_hash TEXT PRIMARY KEY, payload TEXT NOT NULL, created_at TEXT NOT NULL)");
    const columns = this.db.prepare("PRAGMA table_info(demo_sessions)").all() as { name: string }[];
    if (!columns.some(column => column.name === "last_seen")) this.db.exec("ALTER TABLE demo_sessions ADD COLUMN last_seen INTEGER");
  }
  cleanup(): number {
    return Number(this.db.prepare("DELETE FROM demo_sessions WHERE COALESCE(last_seen, CAST(strftime('%s', created_at) AS INTEGER) * 1000) <= ? OR created_at <= ?")
      .run(this.clock() - IDLE_TTL_MS, new Date(this.clock() - MAX_AGE_MS).toISOString()).changes);
  }
  create(failureDemo: boolean): { token: string; workspace: Workspace } {
    this.cleanup();
    const count = this.db.prepare("SELECT COUNT(*) AS count FROM demo_sessions").get() as { count: number };
    if (count.count >= MAX_SESSIONS) throw new FlowError(429, "Sandbox session capacity reached. Inactive samples expire automatically.");
    const token = newDemoToken();
    const state = createSandbox(failureDemo);
    const workspace = GetDemoWorkspaceResponse.parse(state.workspace);
    this.db.prepare("INSERT INTO demo_sessions(token_hash, payload, created_at, last_seen) VALUES (?, ?, ?, ?)").run(tokenHash(token), JSON.stringify(state), new Date(this.clock()).toISOString(), this.clock());
    return { token, workspace };
  }
  transact(token: string, mutate: (s: SandboxState) => void = () => {}): Workspace {
    const hash = tokenHash(token);
    this.cleanup();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const row = this.db.prepare("SELECT payload FROM demo_sessions WHERE token_hash = ?").get(hash) as { payload: string } | undefined;
      if (!row) throw new FlowError(401, "This demo session does not exist. Start a fresh demo.");
      const { payload, workspace, changed } = prepareState(row.payload, mutate);
      if (changed) this.db.prepare("UPDATE demo_sessions SET payload = ?, last_seen = ? WHERE token_hash = ?").run(payload, this.clock(), hash);
      else this.db.prepare("UPDATE demo_sessions SET last_seen = ? WHERE token_hash = ? AND COALESCE(last_seen, 0) < ?").run(this.clock(), hash, this.clock() - 60000);
      this.db.exec("COMMIT");
      return workspace;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  close(): void { this.db.close(); }
}

let singleton: DemoStore | undefined;
export function sandboxStore(): DemoStore {
  // Never use a private/generic connection or silently fall back after a Neon error.
  return singleton ??= configuredNeonDemoStore() ?? new SandboxStore();
}
