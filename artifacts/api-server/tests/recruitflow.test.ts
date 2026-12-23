import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createSandbox, advanceRun, retryRun, startRun, saveStory, deleteStory,
  saveProfile, refreshUsage, actOnDraft, saveDraft, resolvePerson,
  saveApplication, deleteApplication, saveInterest, deleteInterest, localDate,
  type SandboxState,
} from "../src/recruitflow/engine";
import { SandboxStore } from "../src/recruitflow/store";
import "./recruitflow-safety.test";
import "./demo-policy.test";
import "./recommendations.test";

function settle(s: SandboxState): void {
  for (let n = 0; n < 100 && s.workspace.runs[0].status === "running"; n++) {
    const run = s.workspace.runs[0];
    advanceRun(s, run.id, run.cursor, run.attempt);
  }
}

test("six eligible people produce nine separate channel messages and real events", () => {
  const s = createSandbox();
  settle(s);
  assert.equal(s.workspace.runs[0].status, "completed");
  assert.equal(s.workspace.drafts.length, 9);
  assert.equal(new Set(s.workspace.drafts.map(d => d.channel === "email" ? d.emailBody : d.body)).size, 9);
  assert.equal(new Set(s.workspace.drafts.map(d => d.personId)).size, 6);
  assert.equal(s.workspace.runs[0].personIds.filter(id => s.workspace.drafts.filter(d => d.personId === id).length === 2).length, 3);
  assert.equal(s.workspace.drafts.filter(d => d.channel === "email").length, 5);
  assert.equal(s.workspace.drafts.filter(d => d.channel === "linkedin").length, 4);
  assert.equal(new Set(s.workspace.runs[0].events.map(e => e.step)).size, 7);
  assert.ok(s.workspace.runs[0].events.every(e => e.durationMs >= 0));
  for (const draft of s.workspace.drafts) {
    assert.equal(s.workspace.stories.find(story => story.id === draft.storyId)?.permission, "mentionable");
    assert.ok(draft.body.includes(draft.selectedFact));
    assert.ok(!draft.body.includes("personal reflection"));
  }
});

test("one-time timeout persists seven; retry only missing two on same run", () => {
  const s = createSandbox(true);
  settle(s);
  const run = s.workspace.runs[0];
  assert.equal(run.status, "interrupted");
  assert.equal(run.target, 9);
  assert.equal(run.saved, 7);
  const saved = JSON.stringify(s.workspace.drafts);
  const runId = run.id;
  retryRun(s, runId);
  retryRun(s, runId);
  assert.equal(run.attempt, 2);
  settle(s);
  assert.equal(run.id, runId);
  assert.equal(run.status, "completed");
  assert.equal(run.saved, 9);
  assert.equal(JSON.stringify(s.workspace.drafts.slice(0, 7)), saved);
  assert.deepEqual(run.attempts.map(a => [a.savedBefore, a.savedAfter]), [[0, 7], [7, 9]]);
  assert.equal(new Set(s.workspace.drafts.map(d => d.id)).size, 9);
});

test("duplicate cursor and stale attempts cannot repeat a draft or step", () => {
  const s = createSandbox();
  const run = s.workspace.runs[0];
  advanceRun(s, run.id, 0, 1);
  advanceRun(s, run.id, 0, 1);
  advanceRun(s, run.id, 1, 2);
  assert.equal(run.cursor, 1);
  assert.equal(run.events.length, 1);
  settle(s);
  const count = s.workspace.drafts.length;
  advanceRun(s, run.id, run.cursor, run.attempt);
  assert.equal(s.workspace.drafts.length, count);
});

test("shared local daily maximum applies across runs; existing people never repeat", () => {
  const s = createSandbox();
  settle(s);
  assert.equal(s.workspace.daily.count, 6);
  s.candidates.push(...s.candidates.filter(p => p.identityStatus === "verified" && p.email && p.linkedinUrl).slice(0, 2).flatMap((p, i) =>
    [0, 1, 2].map(j => ({ ...p, id: `additional-${i}-${j}`, name: `Fictional Extra ${i} ${j}`, email: `extra-${i}-${j}@sample.example`, linkedinUrl: `https://linkedin.example/in/extra-${i}-${j}` }))));
  startRun(s, "second-run-key");
  settle(s);
  assert.equal(s.workspace.runs[0].personIds.length, 4);
  assert.equal(s.workspace.daily.count, 10);
  startRun(s, "third-run-key");
  settle(s);
  assert.equal(s.workspace.runs[0].target, 0);
  assert.equal(s.workspace.drafts.length, 17);
  assert.equal(new Set(s.workspace.drafts.map(d => d.personId)).size, 10);
  const count = s.workspace.runs.length;
  startRun(s, "third-run-key");
  assert.equal(s.workspace.runs.length, count);
});

test("local day uses configured timezone; lowering cap does not erase usage", () => {
  assert.equal(localDate("2026-12-22T05:59:00Z", "America/Chicago"), "2026-12-21");
  assert.equal(localDate("2026-12-22T06:01:00Z", "America/Chicago"), "2026-12-22");
  const s = createSandbox();
  settle(s);
  saveProfile(s, { ...s.workspace.profile, dailyMax: 3 });
  assert.equal(s.workspace.daily.count, 6);
  assert.equal(s.workspace.daily.remaining, 0);
  refreshUsage(s, "2099-01-01T18:00:00Z");
  assert.equal(s.workspace.daily.count, 0);
});

test("held and unreachable contacts are not counted or drafted", () => {
  const s = createSandbox();
  settle(s);
  const run = s.workspace.runs[0];
  assert.equal(run.held, 1);
  assert.equal(run.unreachable, 1);
  assert.equal(run.duplicatesRemoved, 1);
  assert.ok(!s.workspace.drafts.some(d => ["person-11", "person-12"].includes(d.personId)));
  resolvePerson(s, "person-11", false);
  assert.equal(s.workspace.daily.count, 6);
});

test("channel preferences skip unavailable people; email-only and LinkedIn-only stay distinct", () => {
  const s = createSandbox();
  saveProfile(s, { ...s.workspace.profile, channels: "email" });
  settle(s);
  assert.ok(s.workspace.drafts.every(d => !!s.workspace.people.find(p => p.id === d.personId)?.email));
  assert.ok(!s.workspace.drafts.some(d => d.personId === "person-5"));
  const emailOnly = s.workspace.drafts.find(d => d.personId === "person-6")!;
  assert.throws(() => actOnDraft(s, emailOnly.id, { action: "open_linkedin", version: emailOnly.version }), /No verified LinkedIn/);
});

test("withdrawing or deleting a story removes stale content and blocks use", () => {
  const s = createSandbox();
  settle(s);
  const draft = s.workspace.drafts[0];
  const story = s.workspace.stories.find(story => story.id === draft.storyId)!;
  const oldFact = draft.selectedFact;
  saveStory(s, { ...story, permission: "private", expectedVersion: story.version });
  assert.equal(draft.status, "invalidated");
  assert.equal(draft.selectedFact, "");
  assert.ok(!draft.body.includes(oldFact));
  assert.throws(() => actOnDraft(s, draft.id, { action: "open_linkedin", version: draft.version }), /source changed/i);
  assert.throws(() => actOnDraft(s, draft.id, { action: "regenerate", version: draft.version, storyId: story.id }), /Approved mentionable story/);
  const alternative = s.workspace.stories.find(story => story.permission === "mentionable")!;
  actOnDraft(s, draft.id, { action: "regenerate", version: draft.version, storyId: alternative.id });
  assert.equal(draft.status, "ready");
  assert.equal(draft.storyId, alternative.id);
  deleteStory(s, alternative.id);
  assert.equal(draft.status, "invalidated");
});

test("story edits use optimistic versions and private/tone-only facts never draft", () => {
  const s = createSandbox();
  settle(s);
  const story = s.workspace.stories[0];
  assert.throws(() => saveStory(s, { ...story, expectedVersion: 999 }), /changed/);
  const privateStory = s.workspace.stories.find(story => story.permission === "private")!;
  const tone = s.workspace.stories.find(story => story.permission === "tone_only")!;
  const draft = s.workspace.drafts[0];
  for (const excluded of [privateStory, tone]) {
    assert.throws(() => actOnDraft(s, draft.id, { action: "regenerate", version: draft.version, storyId: excluded.id }), /Approved mentionable/);
  }
});

test("opened is not sent; Undo and confirmed cross-channel references are separate", () => {
  const s = createSandbox();
  settle(s);
  const d = s.workspace.drafts.find(d => {
    const p = s.workspace.people.find(p => p.id === d.personId)!;
    return d.channel === "linkedin" && p.email && p.linkedinUrl;
  })!;
  const email = s.workspace.drafts.find(message => message.personId === d.personId && message.channel === "email")!;
  assert.throws(() => actOnDraft(s, email.id, { action: "coordinate_followup", version: email.version }), /Confirm/);
  actOnDraft(s, d.id, { action: "open_linkedin", version: d.version });
  assert.equal(d.contactState, "opened");
  assert.equal(d.linkedinSentAt, null);
  actOnDraft(s, d.id, { action: "undo_open", version: d.version });
  assert.equal(d.contactState, "none");
  actOnDraft(s, d.id, { action: "open_linkedin", version: d.version });
  actOnDraft(s, d.id, { action: "confirm_sent", version: d.version });
  actOnDraft(s, email.id, { action: "coordinate_followup", version: email.version });
  assert.match(email.emailBody, /I sent a short LinkedIn note/);
  assert.throws(() => actOnDraft(s, d.id, { action: "undo_open", version: d.version }), /separately confirmed/);
  actOnDraft(s, email.id, { action: "independent_email", version: email.version });
  assert.ok(!email.emailBody.includes("I sent a short LinkedIn"));
});

test("email requires exact version/recipient; disabled sends never change delivery state", () => {
  const s = createSandbox();
  settle(s);
  const d = s.workspace.drafts.find(d => d.channel === "email")!;
  const person = s.workspace.people.find(p => p.id === d.personId)!;
  assert.throws(() => actOnDraft(s, d.id, { action: "approve_email", version: 999, recipient: person.email! }), /changed/);
  assert.throws(() => actOnDraft(s, d.id, { action: "approve_email", version: d.version, recipient: "wrong@example.com" }), /Recipient/);
  assert.throws(() => actOnDraft(s, d.id, { action: "approve_email", version: d.version, recipient: person.email! }), /External sends are disabled/);
  assert.equal(d.emailState, "not_sent");
  d.emailState = "uncertain";
  assert.throws(() => actOnDraft(s, d.id, { action: "approve_email", version: d.version, recipient: person.email! }), /Reconcile/);
});

test("draft edit versions reject stale overwrites and profile facts invalidate", () => {
  const s = createSandbox();
  settle(s);
  const d = s.workspace.drafts[0];
  const version = d.version;
  saveDraft(s, d.id, { version, body: "An edited sample message.", emailSubject: d.emailSubject, emailBody: d.emailBody });
  assert.equal(d.version, version + 1);
  assert.throws(() => saveDraft(s, d.id, { version, body: "Stale", emailSubject: "Stale", emailBody: "Stale" }), /changed/);
  saveProfile(s, { ...s.workspace.profile, facts: ["A corrected fictional fact."] });
  assert.ok(s.workspace.drafts.every(d => d.status === "invalidated"));
});

test("applications and interests support correction and deletion without inventing application status", () => {
  const s = createSandbox();
  saveApplication(s, { company: "Example Co", description: "React TypeScript", role: "Engineer", team: "", product: "", date: "2026-12-21", status: "applied", url: "" });
  const app = s.workspace.applications.at(-1)!;
  saveApplication(s, { ...app, expectedVersion: app.version, status: "withdrawn" });
  assert.equal(app.status, "withdrawn");
  assert.throws(() => saveApplication(s, { ...app, date: "2026-02-31" }), /real calendar date/);
  assert.throws(() => saveApplication(s, { ...app, url: "javascript:alert(1)" }), /must start/);
  deleteApplication(s, app.id);
  saveInterest(s, { company: "Sample Interest", team: "Tools", product: "Docs", notes: "Not an application." });
  const interest = s.workspace.interests.at(-1)!;
  assert.ok(!s.workspace.applications.some(a => a.company === interest.company));
  deleteInterest(s, interest.id);
});

test("sandbox server storage survives closing/reopening and enforces session ownership", () => {
  const folder = mkdtempSync(join(tmpdir(), "recruitflow-test-"));
  try {
    const file = join(folder, "test.sqlite");
    const first = new SandboxStore(file);
    const a = first.create(true);
    const b = first.create(false);
    first.transact(a.token, s => settle(s));
    const before = first.transact(a.token);
    const foreignDraft = before.drafts[0];
    assert.throws(() => first.transact(b.token, s => saveDraft(s, foreignDraft.id, { ...foreignDraft, version: foreignDraft.version })), /not found in this workspace/);
    first.close();
    const second = new SandboxStore(file);
    assert.deepEqual(second.transact(a.token), before);
    assert.equal(second.transact(b.token).drafts.length, 0);
    assert.throws(() => second.transact("invalid-token"), /Start an isolated/);
    second.close();
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test("a failed transaction cannot partially save data; production sandbox never starts", () => {
  const store = new SandboxStore(":memory:");
  const { token, workspace } = store.create(false);
  assert.throws(() => store.transact(token, s => { s.workspace.profile.name = "Partial change"; throw new Error("rollback"); }), /rollback/);
  assert.equal(store.transact(token).profile.name, workspace.profile.name);
  store.close();
  const previous = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "production";
    assert.throws(() => new SandboxStore(":memory:"), /development-only/);
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
});
