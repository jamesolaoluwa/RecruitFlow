import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createSandbox, advanceRun, refreshUsage, startRun, retryRun, saveDraft, saveStory,
  saveProfile, saveApplication, saveInterest, actOnDraft, type SandboxState,
} from "../src/recruitflow/engine";
import { groupIdentities } from "../src/recruitflow/deduplication";
import { prepareWriting, completeWriting } from "../src/recruitflow/writing";
import { SandboxStore } from "../src/recruitflow/store";
import { newestWorkspace, permittedDraftEdits } from "../../mobile/lib/workspaceState";

function settle(s: SandboxState) {
  for (let n = 0; n < 100 && s.workspace.runs[0].status === "running"; n++) {
    const run = s.workspace.runs[0];
    advanceRun(s, run.id, run.cursor, run.attempt);
  }
  refreshUsage(s);
}
const response = { body: "Delayed writing result.", emailSubject: "A question", emailBody: "Delayed two-channel result." };

test("conflicting duplicate identity groups are held in either order, including bridge records", () => {
  const s = createSandbox();
  const person = structuredClone(s.candidates[0]);
  const conflicting = { ...structuredClone(person), id: "conflict", company: "Different employer", title: "Unrequested title" };
  const bridge = { ...structuredClone(conflicting), id: "bridge", email: "other@sample.example", linkedinUrl: person.linkedinUrl };
  const forward = groupIdentities([person, conflicting, bridge]);
  const reverse = groupIdentities([bridge, conflicting, person]);
  assert.deepEqual(forward, reverse);
  assert.equal(forward.length, 1);
  assert.equal(forward[0].person.identityStatus, "held");
  for (const reversed of [false, true]) {
    const state = createSandbox();
    state.candidates.push(conflicting, bridge);
    if (reversed) state.candidates.reverse();
    settle(state);
    assert.equal(state.workspace.people.find(p => p.id === person.id)!.identityStatus, "held");
    assert.ok(!state.workspace.drafts.some(d => d.personId === person.id));
    assert.equal(state.workspace.daily.count, new Set(state.workspace.drafts.map(draft => draft.personId)).size);
  }
});

test("reopening a queue makes no model/enrichment calls, mutations or inflated savings counts", () => {
  const store = new SandboxStore(":memory:");
  const { token } = store.create(false);
  const before = store.transact(token, settle);
  for (let n = 0; n < 5; n++) assert.deepEqual(store.transact(token), before);
  assert.equal(before.efficiency.modelCalls, 0);
  assert.equal(before.efficiency.enrichmentCalls, 0);
  assert.equal(before.efficiency.scriptedOperations, 15);
  assert.equal(before.efficiency.modelCallsAvoided, 15);
  assert.equal(before.efficiency.enrichmentCallsAvoided, 3);
  store.close();
});

test("new conflicting evidence holds an already queued identity without duplicating its reservation", () => {
  const s = createSandbox(); settle(s);
  const person = s.workspace.people.find(person => person.id === "person-1")!;
  s.candidates.push({ ...structuredClone(person), id: "late-conflicting-alias", company: "A different fictional employer" });
  startRun(s, "later-discovery"); settle(s);
  assert.equal(person.identityStatus, "held");
  assert.equal(s.workspace.drafts.filter(draft => draft.personId === person.id).length, 2);
  assert.equal(s.workspace.drafts.find(draft => draft.personId === person.id)!.status, "invalidated");
  assert.equal(s.workspace.daily.count, 5); // The held identity no longer counts; no other person is rediscovered.
  assert.equal(Object.keys(s.queuedAt).length, 6); // Reservation retained; it cannot be discovered as a new contact again.
});

test("a delayed writing response cannot overwrite newer manual edits or duplicate its completion", async () => {
  const s = createSandbox(); settle(s);
  const draft = s.workspace.drafts[0];
  const prepared = prepareWriting(s, draft.id, draft.version, "delayed-write");
  assert.ok(prepared.request);
  assert.equal(prepared.shouldDispatch, true);
  const repeated = prepareWriting(s, draft.id, draft.version, "a-retried-request");
  assert.equal(repeated.ticket.id, prepared.ticket.id);
  assert.equal(repeated.shouldDispatch, false);
  assert.equal(repeated.request, null);
  assert.equal(prepared.request.channels.length, 2);
  assert.equal(prepared.request.approvedFacts.length, 1);
  const minimal = JSON.stringify(prepared.request);
  for (const story of s.workspace.stories.filter(story => story.permission !== "mentionable")) assert.ok(!minimal.includes(story.body));
  assert.ok(!minimal.includes(s.workspace.profile.headline));
  assert.ok(!JSON.stringify(s.writingTickets).includes(draft.selectedFact));
  let release!: (result: typeof response) => void;
  const delayed = new Promise<typeof response>(resolve => { release = resolve; });
  saveDraft(s, draft.id, { version: draft.version, body: "My newer manual edit.", emailSubject: draft.emailSubject, emailBody: draft.emailBody });
  const saved = JSON.stringify(draft);
  release(response);
  assert.equal(completeWriting(s, prepared.ticket.id, await delayed), "discarded");
  assert.equal(JSON.stringify(draft), saved);
  assert.equal(completeWriting(s, prepared.ticket.id, response), "discarded");
  assert.equal(s.workspace.efficiency.modelCalls, 0); // The test used a deferred fixture, not an AI provider.
});

test("consent withdrawal scrubs dirty client draft caches and discards pending language work", () => {
  const s = createSandbox(); settle(s);
  const draft = s.workspace.drafts[0];
  const other = s.workspace.drafts.find(d => d.storyId !== draft.storyId)!;
  const originalFact = draft.selectedFact;
  const prepared = prepareWriting(s, draft.id, draft.version, "withdraw");
  const edits = {
    [draft.id]: { baseVersion: draft.version, body: originalFact, emailBody: originalFact, emailSubject: "Local" },
    [other.id]: { baseVersion: other.version, body: "Unrelated manual edit", emailBody: "Keep me", emailSubject: "Local" },
  };
  const story = s.workspace.stories.find(story => story.id === draft.storyId)!;
  const oldVersion = draft.version;
  saveStory(s, { ...story, expectedVersion: story.version, permission: "private" });
  const kept = permittedDraftEdits(edits, s.workspace);
  assert.ok(!kept[draft.id]);
  assert.equal(kept[other.id], edits[other.id]);
  assert.equal(draft.selectedFact, "");
  assert.ok(!draft.body.includes(originalFact));
  assert.ok(!draft.emailBody.includes(originalFact));
  assert.equal(completeWriting(s, prepared.ticket.id, response), "discarded");
  assert.throws(() => actOnDraft(s, draft.id, { action: "validate", version: oldVersion }), /changed|version|invalid|review/i);
});

test("editing a story on one client blocks an older draft, while unrelated manual edits survive", () => {
  const s = createSandbox(); settle(s);
  const first = s.workspace.drafts[0];
  const other = s.workspace.drafts.find(d => d.storyId !== first.storyId)!;
  saveDraft(s, other.id, { ...other, body: "Manual text on a different story." });
  const untouched = JSON.stringify(other);
  const stale = structuredClone(first);
  const story = s.workspace.stories.find(story => story.id === first.storyId)!;
  saveStory(s, { ...story, expectedVersion: story.version, body: story.body + "\nA corrected fictional detail." });
  assert.equal(JSON.stringify(other), untouched);
  assert.throws(() => saveDraft(s, stale.id, stale), /changed|version/i);
  assert.throws(() => actOnDraft(s, stale.id, { action: "open_linkedin", version: stale.version }), /changed|version/i);
});

test("late workspace responses cannot regress newer state, and entity edits reject stale bases", () => {
  const store = new SandboxStore(":memory:");
  const { token } = store.create(false);
  const old = store.transact(token);
  const current = store.transact(token, s => saveProfile(s, { ...s.workspace.profile, runTime: "08:00" }));
  assert.ok(current.revision > old.revision);
  assert.equal(newestWorkspace(current, old), current);
  assert.equal(newestWorkspace(old, current), current);
  assert.throws(() => store.transact(token, s => saveProfile(s, old.profile)), /changed elsewhere/i);
  assert.equal(store.transact(token).profile.runTime, "08:00");
  store.transact(token, s => {
    const application = structuredClone(s.workspace.applications[0]);
    saveApplication(s, { ...application, expectedVersion: application.version, role: "Corrected role" });
    assert.throws(() => saveApplication(s, { ...application, expectedVersion: application.version, role: "Stale overwrite" }), /changed elsewhere/i);
    const interest = structuredClone(s.workspace.interests[0]);
    saveInterest(s, { ...interest, expectedVersion: interest.version, notes: "Newer interest" });
    assert.throws(() => saveInterest(s, { ...interest, expectedVersion: interest.version, notes: "Stale interest" }), /changed elsewhere/i);
  });
  store.close();
});

test("contact retries are idempotent and recovery preserves edits, history, and seven saved drafts", () => {
  const s = createSandbox(true); settle(s);
  const run = s.workspace.runs[0];
  assert.equal(run.saved, 7);
  const draft = s.workspace.drafts[0];
  saveDraft(s, draft.id, { ...draft, body: "Manual edit retained through recovery." });
  actOnDraft(s, draft.id, { action: "open_linkedin", version: draft.version });
  actOnDraft(s, draft.id, { action: "open_linkedin", version: draft.version });
  actOnDraft(s, draft.id, { action: "confirm_sent", version: draft.version });
  actOnDraft(s, draft.id, { action: "confirm_sent", version: draft.version });
  assert.equal(s.workspace.contactHistory.length, 2);
  const seven = JSON.stringify(s.workspace.drafts);
  retryRun(s, run.id); retryRun(s, run.id); settle(s);
  assert.equal(run.id, s.workspace.runs[0].id);
  assert.equal(run.attempt, 2);
  assert.equal(run.saved, 9);
  assert.equal(JSON.stringify(s.workspace.drafts.slice(0, 7)), seven);
  assert.equal(new Set(s.workspace.drafts.map(d => d.id)).size, 9);
  assert.equal(s.workspace.contactHistory.length, 2);
  assert.equal(s.workspace.efficiency.modelCallsAvoided, 15);
  startRun(s, "next-day-same-people"); settle(s);
  assert.equal(s.workspace.daily.count, 6);
  assert.equal(new Set(s.workspace.drafts.map(d => d.personId)).size, 6);
});

test("a valid writing completion is atomic and subsequent completions cannot change it", () => {
  const s = createSandbox(); settle(s);
  const draft = s.workspace.drafts[0];
  const prepared = prepareWriting(s, draft.id, draft.version, "valid");
  assert.equal(prepareWriting(s, draft.id, draft.version, "valid").ticket.id, prepared.ticket.id);
  assert.equal(completeWriting(s, prepared.ticket.id, response), "applied");
  const completed = JSON.stringify(draft);
  assert.equal(completeWriting(s, prepared.ticket.id, { ...response, body: "Duplicate completion" }), "applied");
  assert.equal(JSON.stringify(draft), completed);
});
