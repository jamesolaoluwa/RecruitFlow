import { Pool, type PoolClient } from "pg";
import { GetDemoWorkspaceResponse, type Workspace } from "@workspace/api-zod";
import { createSandbox, type SandboxState } from "./engine";
import { FlowError } from "./errors";
import { IDLE_TTL_MS, MAX_AGE_MS, MAX_SESSIONS, newDemoToken, prepareState, tokenHash, type DemoStore, type SessionResult } from "./storage-policy";

const unavailable = () => new FlowError(503, "Reviewed fictional-only Neon storage is unavailable. No private or production database fallback was attempted.");
const pruneSql = "DELETE FROM recruitflow_demo.sessions WHERE last_seen <= clock_timestamp() - interval '24 hours' OR created_at <= clock_timestamp() - interval '7 days'";

export class NeonDemoStore implements DemoStore {
  private ready?: Promise<void>;
  constructor(private readonly pool: Pool, private readonly reviewId: string) {
    // Pool errors must not dump connection configuration or crash the demo.
    this.pool.on("error", () => { this.ready = undefined; });
  }
  private async checked(): Promise<void> {
    this.ready ??= this.verify();
    try { await this.ready; } catch { this.ready = undefined; throw unavailable(); }
  }
  private async verify(): Promise<void> {
    const client = await this.pool.connect();
    try {
      const { rows } = await client.query(`SELECT g.review_id, g.schema_version, g.purpose,
        r.rolsuper, r.rolcreatedb, r.rolcreaterole, r.rolbypassrls, r.rolreplication, r.rolinherit,
        EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = r.oid) AS has_memberships,
        EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'recruitflow_demo' AND c.relowner = r.oid) AS owns_objects
        FROM recruitflow_demo.deployment_guard g JOIN pg_roles r ON r.rolname = current_user WHERE g.singleton = true`);
      const guard = rows[0];
      if (rows.length !== 1 || guard.review_id !== this.reviewId || guard.schema_version !== 1 || guard.purpose !== "fictional-only" ||
        guard.rolsuper || guard.rolcreatedb || guard.rolcreaterole || guard.rolbypassrls ||
        guard.rolreplication || guard.rolinherit || guard.has_memberships || guard.owns_objects) throw unavailable();
      // A read and isolated rollback probe precede the first persistent session.
      // No DDL/migration is ever run by the application.
      const probe = tokenHash(newDemoToken());
      await client.query("BEGIN");
      await client.query("INSERT INTO recruitflow_demo.sessions(token_hash, payload) VALUES ($1, $2::jsonb)", [probe, JSON.stringify(createSandbox(false))]);
      await client.query("ROLLBACK");
      const result = await client.query("SELECT token_hash FROM recruitflow_demo.sessions WHERE token_hash = $1", [probe]);
      if (result.rowCount !== 0) throw unavailable();
    } catch {
      await client.query("ROLLBACK").catch(() => {});
      throw unavailable();
    } finally { client.release(); }
  }
  private async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    await this.checked();
    const client = await this.pool.connect().catch(() => { throw unavailable(); });
    try {
      await client.query("BEGIN");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      // Never expose PostgreSQL errors, connection details, or credentials.
      if (error instanceof FlowError) throw error;
      throw unavailable();
    } finally { client.release(); }
  }
  async create(failureDemo: boolean): Promise<SessionResult> {
    return this.transaction(async client => {
      // Serialize capacity checks across all application instances.
      await client.query("SELECT singleton FROM recruitflow_demo.capacity WHERE singleton = true FOR UPDATE");
      await client.query(pruneSql);
      const count = await client.query("SELECT count(*)::int AS count FROM recruitflow_demo.sessions");
      if (count.rows[0].count >= MAX_SESSIONS) throw new FlowError(429, "Demo capacity reached. Inactive fictional sessions expire automatically.");
      const token = newDemoToken();
      const state = createSandbox(failureDemo);
      state.workspace.storage = "Persistent Neon · isolated fictional demo · expires after 24 hours inactive";
      state.workspace.integrations[0] = { name: "Neon demo runtime", status: "connected", detail: "Dedicated fictional-only storage passed its guard, read and rollback checks. Private production data is not connected." };
      const workspace = GetDemoWorkspaceResponse.parse(state.workspace);
      await client.query("INSERT INTO recruitflow_demo.sessions(token_hash, payload) VALUES ($1, $2::jsonb)", [tokenHash(token), JSON.stringify(state)]);
      return { token, workspace };
    });
  }
  async transact(token: string, mutate: (state: SandboxState) => void = () => {}): Promise<Workspace> {
    const hash = tokenHash(token);
    return this.transaction(async client => {
      const result = await client.query(`SELECT payload::text AS payload FROM recruitflow_demo.sessions
        WHERE token_hash = $1 AND last_seen > clock_timestamp() - ($2::bigint * interval '1 millisecond')
        AND created_at > clock_timestamp() - ($3::bigint * interval '1 millisecond') FOR UPDATE`, [hash, IDLE_TTL_MS, MAX_AGE_MS]);
      if (!result.rowCount) throw new FlowError(401, "This fictional demo expired or does not exist. Start a fresh demo.");
      const prepared = prepareState(result.rows[0].payload, mutate);
      if (prepared.changed) await client.query("UPDATE recruitflow_demo.sessions SET payload = $2::jsonb, last_seen = clock_timestamp() WHERE token_hash = $1", [hash, prepared.payload]);
      else await client.query("UPDATE recruitflow_demo.sessions SET last_seen = clock_timestamp() WHERE token_hash = $1 AND last_seen < clock_timestamp() - interval '1 minute'", [hash]);
      return prepared.workspace;
    });
  }
  async cleanup(): Promise<number> {
    return this.transaction(async client => (await client.query(pruneSql)).rowCount ?? 0);
  }
  async close(): Promise<void> { await this.pool.end(); }
}

export function configuredNeonDemoStore(): NeonDemoStore | undefined {
  const connectionString = process.env.RECRUITFLOW_DEMO_DATABASE_URL;
  if (!connectionString) return undefined;
  const reviewId = process.env.RECRUITFLOW_DEMO_REVIEW_ID ?? "";
  const host = process.env.RECRUITFLOW_DEMO_REVIEWED_HOST ?? "";
  let url: URL;
  try { url = new URL(connectionString); } catch { throw unavailable(); }
  if (process.env.RECRUITFLOW_DEMO_STORAGE_REVIEWED !== "true" ||
    (process.env.NODE_ENV === "production" && (!process.env.RECRUITFLOW_DEMO_CLEANUP_SECRET || process.env.RECRUITFLOW_DEMO_CLEANUP_REVIEWED !== "true")) ||
    !/^[0-9a-f-]{36}$/i.test(reviewId) || url.hostname !== host ||
    !/^[a-z0-9-]+-pooler\.[a-z0-9.-]+\.neon\.tech$/i.test(host) ||
    url.searchParams.get("sslmode") !== "verify-full") throw unavailable();
  // A configured but unreviewed/unreachable target fails closed even in development.
  return new NeonDemoStore(new Pool({ connectionString, max: 2, idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 5000, statement_timeout: 5000, lock_timeout: 3000,
    application_name: "recruitflow-fictional-demo" }), reviewId);
}
