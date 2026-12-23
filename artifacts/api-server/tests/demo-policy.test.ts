import { test } from "node:test";
import assert from "node:assert/strict";
import { createSandbox, advanceRun, bounceEmail, actOnDraft, refreshUsage, type SandboxState } from "../src/recruitflow/engine";
import { applySampleAction, assertSampleActionKeys, rejectPublicFreeText } from "../src/recruitflow/sample-policy";
import { SandboxStore } from "../src/recruitflow/store";
import { IDLE_TTL_MS, MAX_AGE_MS, MAX_SESSIONS } from "../src/recruitflow/storage-policy";
import { groupIdentities } from "../src/recruitflow/deduplication";

function settle(s: SandboxState) {
  for (let n = 0; n < 100 && s.workspace.runs[0].status === "running"; n++) {
    const run = s.workspace.runs[0]; advanceRun(s, run.id, run.cursor, run.attempt);
  }
  refreshUsage(s);
}
test("complementary identity channels merge before reachability in both discovery orders", () => {
  for (const reverse of [false, true]) {
    const s = createSandbox();
    if (reverse) s.candidates.reverse();
    settle(s);
    const person = s.workspace.people.find(person => person.id === "person-1")!;
    assert.ok(person.email); assert.ok(person.linkedinUrl);
    assert.deepEqual(s.workspace.drafts.filter(d => d.personId === person.id).map(d => d.channel).sort(), ["email", "linkedin"]);
    assert.equal(s.workspace.runs[0].personIds.length, 6);
    assert.equal(s.workspace.runs[0].target, 9);
    assert.equal(s.workspace.runs[0].recordsFound, 9);
    assert.equal(s.workspace.runs[0].duplicatesRemoved, 1);
  }
});
test("a bounced email does not disable LinkedIn or turn a missing duplicate into a conflict", () => {
  const s = createSandbox(); settle(s);
  const linkedin = s.workspace.drafts.find(d => d.personId === "person-1" && d.channel === "linkedin")!;
  const email = s.workspace.drafts.find(d => d.personId === "person-1" && d.channel === "email")!;
  bounceEmail(s, "person-1");
  assert.equal(email.emailState, "blocked");
  assert.throws(() => actOnDraft(s, email.id, { action: "validate", version: email.version }), /bounced/);
  actOnDraft(s, linkedin.id, { action: "validate", version: linkedin.version });
  actOnDraft(s, linkedin.id, { action: "open_linkedin", version: linkedin.version });
  assert.equal(linkedin.contactState, "opened");
  const records = s.candidates.filter(p => p.name === "Maya Chen");
  const [group] = groupIdentities(records);
  assert.equal(group.person.identityStatus, "verified");
  assert.equal(group.person.emailStatus, "bounced");
  assert.ok(group.person.linkedinUrl);
  assert.deepEqual(groupIdentities([...records].reverse()), [group]);
});
test("public choices reject free text, unknown fields and stale versions; new stories are private", () => {
  const s = createSandbox(); settle(s);
  const before = JSON.stringify(s);
  assert.throws(rejectPublicFreeText, /fictional choices only/);
  assert.throws(() => assertSampleActionKeys({ action: "story", choice: "alternate", body: "Personal material" }), /fictional options/);
  assert.throws(() => applySampleAction(s, { action: "story", choice: "alternate", entityId: "story-1", expectedVersion: 999 }), /changed elsewhere/);
  assert.equal(JSON.stringify(s), before);
  applySampleAction(s, { action: "add_story", choice: "campus" });
  assert.equal(s.workspace.stories.at(-1)?.permission, "private");
  assert.ok(s.workspace.stories.at(-1)?.body.includes("campus"));
  const draft = s.workspace.drafts[0];
  applySampleAction(s, { action: "wording", choice: "alternate", entityId: draft.id, expectedVersion: draft.version });
  assert.match(draft.body, /Thanks for your time/);
  const story = s.workspace.stories.find(story => story.id === draft.storyId)!;
  applySampleAction(s, { action: "permission", choice: "tone_only", entityId: story.id, expectedVersion: story.version });
  assert.equal(draft.status, "invalidated");
  assert.equal(draft.selectedFact, "");
});
test("inactive sandbox data expires, capacity is bounded, and expired slots are reclaimed", () => {
  let now = Date.now();
  const store = new SandboxStore(":memory:", () => now);
  const first = store.create(false);
  now += IDLE_TTL_MS - 1000;
  store.transact(first.token);
  now += IDLE_TTL_MS - 1000;
  store.transact(first.token);
  now += IDLE_TTL_MS + 1;
  assert.throws(() => store.transact(first.token), /does not exist/);
  const tokens = Array.from({ length: MAX_SESSIONS }, () => store.create(false).token);
  assert.throws(() => store.create(false), /capacity/);
  now += IDLE_TTL_MS + 1;
  assert.equal(store.cleanup(), MAX_SESSIONS);
  assert.ok(store.create(false).workspace.sampleData);
  assert.throws(() => store.transact(tokens[0]), /does not exist/);
  store.close();
});
test("active sandbox sessions still expire at the seven-day absolute limit", () => {
  let now = Date.now();
  const start = now;
  const store = new SandboxStore(":memory:", () => now);
  const session = store.create(false);
  for (let n = 1; n < 14; n++) { now = start + n * IDLE_TTL_MS / 2; store.transact(session.token); }
  now = start + MAX_AGE_MS;
  assert.throws(() => store.transact(session.token), /does not exist/);
  store.close();
});
