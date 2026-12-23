import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Pool } from "pg";
import { NeonDemoStore, configuredNeonDemoStore } from "../src/recruitflow/neon-store";
import { advanceRun, retryRun, saveDraft, actOnDraft, type SandboxState } from "../src/recruitflow/engine";
import { applySampleAction } from "../src/recruitflow/sample-policy";
import { tokenHash, MAX_SESSIONS } from "../src/recruitflow/storage-policy";
import type { Workspace } from "@workspace/api-zod";

const reviewId = "00000000-0000-4000-8000-000000000001";
const port = Number(process.env.RECRUITFLOW_ISOLATED_TEST_PORT);
if (!Number.isInteger(port) || port <= 0 || !process.env.RECRUITFLOW_ISOLATED_CLUSTER) throw new Error("Use the disposable PostgreSQL test runner; no external database is accepted.");
const pool = (user = "recruitflow_demo_runtime") => new Pool({ host: "127.0.0.1", port, user, password: "fictional-test-only", database: "postgres", max: 2, connectionTimeoutMillis: 5000 });
const advance = (workspace: Workspace) => (s: SandboxState) => {
  const run = workspace.runs[0]; advanceRun(s, run.id, run.cursor, run.attempt);
};
async function settle(store: NeonDemoStore, token: string) {
  let workspace = await store.transact(token);
  for (let n = 0; n < 100 && workspace.runs[0].status === "running"; n++) workspace = await store.transact(token, advance(workspace));
  return workspace;
}

test("fictional PostgreSQL adapter: migration guards, persistence, restart, concurrent recovery, isolation and retention", async t => {
  let owner = pool("recruitflow_test_owner");
  let a: NeonDemoStore | undefined;
  let b: NeonDemoStore | undefined;
  try {
    await owner.query("CREATE ROLE recruitflow_demo_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT");
    await owner.query("CREATE TABLE public.unrelated_fictional_fixture(value text); INSERT INTO public.unrelated_fictional_fixture VALUES ('preserve sample sentinel')");
    const migration = readFileSync(join(process.env.RECRUITFLOW_TEST_ROOT!, "docs/migrations/0001_demo_storage.PROPOSED.sql"), "utf8")
      .replaceAll(":'demo_review_id'", `'${reviewId}'`).replaceAll(':"demo_runtime_role"', '"recruitflow_demo_runtime"');
    await owner.query(migration);
    await t.test("additive migration preserves unrelated tables and refuses conflicting objects", async () => {
      assert.equal((await owner.query("SELECT value FROM public.unrelated_fictional_fixture")).rows[0].value, "preserve sample sentinel");
      await assert.rejects(owner.query(migration), /already exists/);
      await owner.query("ROLLBACK");
      assert.equal((await owner.query("SELECT count(*)::int AS count FROM recruitflow_demo.deployment_guard")).rows[0].count, 1);
    });
    await t.test("wrong guard and privileged owner roles fail before any persistent write", async () => {
      const wrong = new NeonDemoStore(pool(), "00000000-0000-4000-8000-000000000002");
      const privileged = new NeonDemoStore(pool("recruitflow_test_owner"), reviewId);
      await assert.rejects(wrong.create(true), /Reviewed fictional-only/);
      await assert.rejects(privileged.create(true), /Reviewed fictional-only/);
      await wrong.close(); await privileged.close();
      assert.equal((await owner.query("SELECT count(*)::int AS count FROM recruitflow_demo.sessions")).rows[0].count, 0);
    });
    a = new NeonDemoStore(pool(), reviewId);
    b = new NeonDemoStore(pool(), reviewId);
    const one = await a.create(true);
    const two = await b.create(false);
    const storeA = a, storeB = b;
    let interrupted = await settle(a, one.token);
    await t.test("read/rollback probe leaves no extra session; exactly seven of nine messages survive", async () => {
      assert.equal((await owner.query("SELECT count(*)::int AS count FROM recruitflow_demo.sessions")).rows[0].count, 2);
      assert.equal(interrupted.runs[0].status, "interrupted");
      assert.equal(interrupted.runs[0].saved, 7);
      assert.equal(interrupted.runs[0].target, 9);
      assert.equal(interrupted.runs[0].personIds.length, 6);
      assert.equal(interrupted.daily.count, 6);
    });
    await t.test("visitor tokens scope all records, including direct foreign draft IDs", async () => {
      const foreign = interrupted.drafts[0];
      await assert.rejects(storeB.transact(two.token, s => saveDraft(s, foreign.id, foreign)), /not found in this workspace/);
      assert.equal((await storeB.transact(two.token)).drafts.length, 0);
      await assert.rejects(storeA.transact("bad-token"), /Start an isolated/);
    });
    interrupted = await a.transact(one.token, s => {
      const draft = s.workspace.drafts[0]; saveDraft(s, draft.id, { ...draft, body: "Fictional manual edit retained across restart and recovery." });
    });
    const seven = structuredClone(interrupted.drafts);
    const runId = interrupted.runs[0].id;
    await a.close(); await b.close(); await owner.end();
    a = undefined; b = undefined;
    execFileSync("pg_ctl", ["-D", process.env.RECRUITFLOW_ISOLATED_CLUSTER!, "-l", join(process.env.RECRUITFLOW_ISOLATED_CLUSTER!, "..", "server.log"), "-m", "fast", "-w", "restart"], { stdio: "pipe" });
    owner = pool("recruitflow_test_owner");
    a = new NeonDemoStore(pool(), reviewId);
    b = new NeonDemoStore(pool(), reviewId);
    const replicaA = a, replicaB = b;
    await t.test("database/server-client restart reloads the same interrupted run and seven edited messages", async () => {
      const restored = await replicaA.transact(one.token);
      assert.equal(restored.runs[0].id, runId);
      assert.deepEqual(restored.drafts, seven);
      assert.equal(restored.runs[0].saved, 7);
      const unchanged = await replicaA.transact(one.token);
      assert.deepEqual(unchanged, restored); // JSONB key ordering is not a revision change.
    });
    let recovered: Workspace;
    await t.test("concurrent retry/advance calls across two stores create only two missing channel keys", async () => {
      await Promise.all([replicaA.transact(one.token, s => retryRun(s, runId)), replicaB.transact(one.token, s => retryRun(s, runId))]);
      let current = await replicaA.transact(one.token);
      assert.equal(current.runs[0].attempt, 2);
      for (let n = 0; n < 10 && current.runs[0].status === "running"; n++) {
        await Promise.all(Array.from({ length: 8 }, (_, i) => (i % 2 ? replicaA : replicaB).transact(one.token, advance(current))));
        current = await replicaA.transact(one.token);
      }
      recovered = current;
      assert.equal(current.runs[0].status, "completed");
      assert.equal(current.runs[0].saved, 9);
      assert.deepEqual(current.drafts.slice(0, 7), seven);
      assert.equal(new Set(current.drafts.map(d => `${d.runId}:${d.personId}:${d.channel}`)).size, 9);
      assert.deepEqual(current.runs[0].attempts.map(a => [a.savedBefore, a.savedAfter]), [[0, 7], [7, 9]]);
      assert.equal(current.efficiency.modelCalls, 0); assert.equal(current.efficiency.enrichmentCalls, 0);
    });
    await t.test("source edit/withdrawal is authoritative across clients; stale actions and overwrites fail", async () => {
      const stale = recovered!.drafts[0];
      const story = recovered!.stories.find(story => story.id === stale.storyId)!;
      const changed = await replicaB.transact(one.token, s => applySampleAction(s, { action: "story", choice: "alternate", entityId: story.id, expectedVersion: story.version }));
      assert.equal(changed.drafts.find(d => d.id === stale.id)?.status, "invalidated");
      await assert.rejects(replicaA.transact(one.token, s => actOnDraft(s, stale.id, { action: "validate", version: stale.version })), /changed/);
      await assert.rejects(replicaA.transact(one.token, s => saveDraft(s, stale.id, stale)), /changed/);
      const editedStory = changed.stories.find(item => item.id === story.id)!;
      const withdrawn = await replicaB.transact(one.token, s => applySampleAction(s, { action: "permission", choice: "private", entityId: story.id, expectedVersion: editedStory.version }));
      assert.ok(withdrawn.drafts.filter(d => d.storyId === story.id).every(d => !d.selectedFact && d.status === "invalidated"));
      assert.equal((await replicaA.transact(one.token)).revision, withdrawn.revision);
      assert.equal((await replicaA.transact(two.token)).stories[0].version, 1);
    });
    await t.test("inactive and absolute expiry block reads and cleanup physically removes rows", async () => {
      await owner.query("UPDATE recruitflow_demo.sessions SET last_seen = clock_timestamp() - interval '25 hours' WHERE token_hash = $1", [tokenHash(one.token)]);
      await assert.rejects(replicaA.transact(one.token), /expired/);
      assert.equal(await replicaA.cleanup(), 1);
      await owner.query("UPDATE recruitflow_demo.sessions SET created_at = clock_timestamp() - interval '8 days' WHERE token_hash = $1", [tokenHash(two.token)]);
      await assert.rejects(replicaB.transact(two.token), /expired/);
      assert.equal(await replicaB.cleanup(), 1);
    });
    await t.test("cross-instance session capacity is atomic, bounded and reclaims expired slots", async () => {
      const sessions = await Promise.all(Array.from({ length: MAX_SESSIONS }, (_, i) => (i % 2 ? replicaA : replicaB).create(false)));
      await assert.rejects(replicaA.create(false), /capacity/);
      await owner.query("UPDATE recruitflow_demo.sessions SET last_seen = clock_timestamp() - interval '25 hours' WHERE token_hash = $1", [tokenHash(sessions[0].token)]);
      await replicaB.create(false);
      assert.equal((await owner.query("SELECT count(*)::int AS count FROM recruitflow_demo.sessions")).rows[0].count, MAX_SESSIONS);
    });
    await t.test("runtime configuration refuses unreviewed, nonpooled and mismatched targets without connecting", async () => {
      assert.equal(configuredNeonDemoStore(), undefined);
      process.env.RECRUITFLOW_DEMO_DATABASE_URL = "postgresql://sample:sample@not-a-neon-target.invalid/demo?sslmode=verify-full";
      assert.throws(configuredNeonDemoStore, /Reviewed fictional-only/);
      delete process.env.RECRUITFLOW_DEMO_DATABASE_URL;
    });
  } finally { await a?.close(); await b?.close(); await owner.end(); }
});
