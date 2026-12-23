import { randomUUID } from "node:crypto";
import type {
  ApplicationInput, Draft, DraftActionInput, DraftInput, InterestInput,
  Person, Profile, Run, Story, StoryInput, Workspace,
} from "@workspace/api-zod";
import { fixtureWorkspace } from "./fixtures";
import { FlowError, requireItem } from "./errors";
import { canonicalPerson, groupIdentities } from "./deduplication";
import { emptyEfficiency, refreshEfficiency } from "./efficiency";
import type { WritingTicket } from "./writing";

export interface SandboxState {
  workspace: Workspace;
  candidates: Person[];
  candidatesByRun: Record<string, Person[]>;
  queuedAt: Record<string, string>;
  runKeys: Record<string, string>;
  failureEnabled: boolean;
  writingTickets: Record<string, WritingTicket>;
}

const stepLabels = ["Load context", "Rank roles", "Find people", "Remove duplicates", "Check channels", "Draft messages", "Save queue"];
const stop = new Set(["a", "an", "the", "and", "to", "in", "of", "for", "with", "i", "my", "our", "we", "it", "is", "on", "more", "using", "that", "as"]);
const tokens = (text: string) => [...new Set(text.toLowerCase().match(/[a-z][a-z+#]+/g) ?? [])].filter(t => t.length > 2 && !stop.has(t));
const overlap = (a: string, b: string) => tokens(a).filter(t => tokens(b).includes(t));
const canonical = canonicalPerson;
const nowIso = () => new Date().toISOString();
const approved = (s: SandboxState) => s.workspace.stories.filter(story => story.permission === "mentionable");

export function localDate(at: string, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(at));
  return ["year", "month", "day"].map(name => parts.find(p => p.type === name)?.value).join("-");
}

export function refreshUsage(s: SandboxState, at = nowIso()): void {
  const date = localDate(at, s.workspace.profile.timezone);
  // Keep the lifetime reservation for deduplication, but do not charge an
  // uncontacted identity that has since been put on hold against today's cap.
  const held = new Set(s.workspace.people.filter(person => person.identityStatus === "held" &&
    !s.workspace.drafts.some(draft => draft.personId === person.id && (draft.contactState !== "none" || draft.emailState === "sent")))
    .map(canonical));
  const count = Object.entries(s.queuedAt).filter(([identity, time]) => !held.has(identity) && localDate(time, s.workspace.profile.timezone) === date).length;
  s.workspace.daily = { date, count, maximum: s.workspace.profile.dailyMax, remaining: Math.max(0, s.workspace.profile.dailyMax - count) };
  refreshEfficiency(s.workspace);
}

export function hydrateSandbox(s: SandboxState): void {
  s.workspace.inputPolicy ??= "sample_only";
  s.workspace.revision ??= 0;
  s.workspace.efficiency ??= emptyEfficiency();
  s.workspace.contactHistory ??= [];
  s.workspace.profile.version ??= 1;
  for (const item of [...s.workspace.applications, ...s.workspace.interests]) item.version ??= 1;
  s.writingTickets ??= {};
  for (const person of [...s.workspace.people, ...s.candidates]) person.emailStatus ??= person.email ? "available" : "missing";
  // Preserve earlier development records; never regenerate or overwrite saved text.
  for (const draft of [...s.workspace.drafts]) {
    if (draft.channel) continue;
    const person = s.workspace.people.find(person => person.id === draft.personId);
    draft.channel = person?.linkedinUrl ? "linkedin" : "email";
    if (person?.linkedinUrl && person.email) s.workspace.drafts.push({ ...draft, id: `${draft.id}-email`, channel: "email" });
  }
  for (const run of s.workspace.runs) {
    run.recordsFound ??= 0; run.alreadyQueued ??= 0; run.capSkipped ??= 0;
    if (!run.messagePlan) {
      run.messagePlan = run.personIds.flatMap(personId => {
        const person = s.workspace.people.find(person => person.id === personId);
        return person ? availableChannels(s, person).map(channel => ({ personId, channel })) : [];
      });
      run.target = run.messagePlan.length;
      run.saved = s.workspace.drafts.filter(draft => draft.runId === run.id).length;
    }
  }
}

export function createSandbox(failureEnabled = false): SandboxState {
  const { workspace, candidates } = fixtureWorkspace();
  const s: SandboxState = { workspace, candidates, candidatesByRun: {}, queuedAt: {}, runKeys: {}, failureEnabled, writingTickets: {} };
  rank(s);
  refreshUsage(s);
  startRun(s, "initial-run");
  return s;
}

function rank(s: SandboxState): void {
  const context = approved(s).map(story => story.body + " " + story.tags.join(" ")).join(" ");
  for (const app of s.workspace.applications) {
    const shared = overlap(app.description, context);
    app.score = Math.min(99, 50 + shared.length * 5);
    app.matchReason = shared.length ? `Your approved experience documents ${shared.slice(0, 3).join(", ")}; this role asks for ${shared.slice(0, 3).join(", ")}.` : "No documented skill overlap yet. Add or approve relevant experience before prioritizing.";
  }
  for (const p of [...s.candidates, ...s.workspace.people]) {
    const application = s.workspace.applications.find(a => a.company.toLowerCase() === p.company.toLowerCase() && ["applied", "interviewing", "offer"].includes(a.status));
    const interest = s.workspace.interests.find(i => i.company.toLowerCase() === p.company.toLowerCase());
    const skill = overlap(`${p.skill} ${p.team}`, context);
    p.score = (application ? 50 : interest ? 20 : 0) + skill.length * 7;
    p.matchReason = application
      ? `${application.status === "interviewing" ? "Interviewing" : "Active application"} · ${p.skill} connects your approved experience with the ${p.team} team.`
      : `Company of interest · your documented ${p.skill} experience may be relevant. No active application.`;
  }
}

export function startRun(s: SandboxState, key: string): void {
  if (s.runKeys[key]) return;
  if (s.workspace.runs.some(run => run.status === "running" || run.status === "interrupted")) return;
  if (s.workspace.runs.length >= 20) throw new FlowError(429, "This sample workspace is limited to twenty runs. Start a fresh fictional demo.");
  if (!approved(s).length) throw new FlowError(409, "Approve at least one mentionable story before running.");
  refreshUsage(s);
  const at = nowIso();
  const run: Run = {
    id: randomUUID(), status: "running", attempt: 1, cursor: 0, target: 0, saved: 0,
    localDate: s.workspace.daily.date, startedAt: at, personIds: [], events: [],
    attempts: [{ number: 1, status: "running", startedAt: at, savedBefore: 0, savedAfter: 0 }],
    injectedFailure: false, duplicatesRemoved: 0, held: 0, unreachable: 0,
    messagePlan: [], recordsFound: 0, alreadyQueued: 0, capSkipped: 0,
  };
  s.runKeys[key] = run.id;
  s.workspace.runs.unshift(run);
  s.candidatesByRun[run.id] = [];
}

function getRun(s: SandboxState, id: string): Run {
  return requireItem(s.workspace.runs.find(run => run.id === id), "Run");
}

function event(run: Run, step: number, result: string, started: number, status: "completed" | "interrupted" = "completed"): void {
  run.events.push({ id: randomUUID(), step, label: stepLabels[step], attempt: run.attempt, status, result, durationMs: Number((performance.now() - started).toFixed(3)), at: nowIso() });
}

function storyFor(s: SandboxState, person: Person, storyId?: string): Story {
  const stories = approved(s);
  if (storyId) return requireItem(stories.find(story => story.id === storyId), "Approved mentionable story");
  return requireItem(stories.sort((a, b) => overlap(b.body + " " + b.tags.join(" "), person.skill + " " + person.team).length - overlap(a.body + " " + a.tags.join(" "), person.skill + " " + person.team).length)[0], "Approved mentionable story");
}

export function availableChannels(s: SandboxState, person: Person): Draft["channel"][] {
  return [
    ...(person.linkedinUrl && s.workspace.profile.channels !== "email" ? ["linkedin" as const] : []),
    ...(person.email && person.emailStatus !== "bounced" && s.workspace.profile.channels !== "linkedin" ? ["email" as const] : []),
  ];
}

function makeDraft(s: SandboxState, run: Run, person: Person, channel: Draft["channel"], storyId?: string): Draft {
  const story = storyFor(s, person, storyId);
  // Verbatim first sentence: no generated achievements, impact figures, or invented familiarity.
  const fact = story.body.split(/(?<=[.!?])\s+/)[0].replace(/^#+\s*/, "").trim().slice(0, 320);
  const firstName = person.name.split(" ")[0];
  const asks = /recruiter/i.test(person.title)
    ? `What does your team look for in new-grad applicants working with ${person.skill}?`
    : /manager/i.test(person.title)
      ? `What should a new grad learn about ${person.skill} on your team?`
      : `How does your team approach ${person.skill} in day-to-day work?`;
  const body = `Hi ${firstName} — ${fact} I'm exploring ${person.team.toLowerCase()} at ${person.company}. ${asks}`;
  return {
    id: `draft-${run.id}-${person.id}-${channel}`, channel, personId: person.id, runId: run.id,
    storyId: story.id, storyVersion: story.version, selectedFact: fact,
    reason: `Uses “${story.title}” (version ${story.version}), explicitly approved for mention. ${person.matchReason}`,
    body, emailSubject: `A question about ${person.team.toLowerCase()} at ${person.company}`,
    emailBody: `Hi ${firstName},\n\n${fact}\n\nI'm exploring ${person.team.toLowerCase()} at ${person.company}. ${asks}\n\nThank you,\n${s.workspace.profile.name}`,
    version: 1, status: "ready", contactState: s.workspace.drafts.find(d => d.personId === person.id)?.contactState ?? "none", emailState: "not_sent",
    linkedinOpenedAt: null, linkedinSentAt: null, updatedAt: nowIso(),
  };
}

export function advanceRun(s: SandboxState, id: string, cursor: number, attempt: number): void {
  const run = getRun(s, id);
  // Cursor/attempt comparison makes a repeated or concurrent advance a no-op.
  if (run.status !== "running" || run.cursor !== cursor || run.attempt !== attempt) return;
  const started = performance.now();
  const candidates = s.candidatesByRun[id];
  if (cursor === 0) {
    event(run, 0, `Loaded ${s.workspace.profile.facts.length} editable facts and ${approved(s).length} mentionable stories. Private and tone-only stories excluded.`, started);
  } else if (cursor === 1) {
    rank(s);
    event(run, 1, `Ranked ${s.workspace.applications.length} applications using documented skill overlap. Interests remain eligible without an application.`, started);
  } else if (cursor === 2) {
    s.candidatesByRun[id] = s.candidates
      .filter(person => s.workspace.profile.roles.some(role => person.title.toLowerCase().includes(role.trim().toLowerCase())))
      .sort((a, b) => b.score - a.score);
    run.recordsFound = s.candidatesByRun[id].length;
    event(run, 2, `${s.candidatesByRun[id].length} fictional discovery records matched selected titles. Apollo was not called.`, started);
  } else if (cursor === 3) {
    const requestedIds = new Set(candidates.map(person => person.id));
    // Keep conflicting evidence even if its title did not match the role filter.
    const previousContacts = s.workspace.people.filter(person => !!s.queuedAt[canonical(person)]);
    const groups = groupIdentities([...s.candidates, ...previousContacts], new Set(s.workspace.people.map(person => person.id)))
      .filter(group => group.memberIds.some(id => requestedIds.has(id)));
    const unique = groups.map(group => group.person).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
    for (const group of groups) {
      const known = s.workspace.people.filter(person => group.memberIds.includes(person.id));
      if (!known.length) s.workspace.people.push(group.person);
      for (const person of known) {
        person.identityStatus = group.person.identityStatus;
        person.sources = group.person.sources;
        if (!group.conflicted) { person.email = group.person.email; person.emailStatus = group.person.emailStatus; person.linkedinUrl = group.person.linkedinUrl; }
      }
      if (group.conflicted) invalidate(s, draft => group.memberIds.includes(draft.personId));
    }
    run.duplicatesRemoved = candidates.length - unique.length;
    s.candidatesByRun[id] = unique;
    event(run, 3, `Removed ${run.duplicatesRemoved} duplicate record(s) before any enrichment. No paid lookups.`, started);
  } else if (cursor === 4) {
    refreshUsage(s);
    run.held = candidates.filter(p => p.identityStatus === "held").length;
    run.unreachable = candidates.filter(p => p.identityStatus !== "held" && !availableChannels(s, p).length).length;
    const reachable = candidates.filter(p => p.identityStatus === "verified" && availableChannels(s, p).length);
    run.alreadyQueued = reachable.filter(p => !!s.queuedAt[canonical(p)]).length;
    const eligible = reachable.filter(p => !s.queuedAt[canonical(p)]);
    const selected = eligible.slice(0, Math.min(6, s.workspace.daily.remaining));
    run.capSkipped = eligible.length - selected.length;
    run.personIds = selected.map(p => p.id);
    run.messagePlan = selected.flatMap(person => availableChannels(s, person).map(channel => ({ personId: person.id, channel })));
    run.target = run.messagePlan.length;
    const at = nowIso();
    for (const person of selected) s.queuedAt[canonical(person)] = at;
    refreshUsage(s, at);
    event(run, 4, `${selected.length} eligible people reserved for ${run.target} separate channel messages; ${run.held} held identities; ${run.unreachable} unreachable identities. Sample channel checks only.`, started);
  } else if (run.saved < run.target) {
    // Controlled, explicitly labeled fault injection. The first seven commits survive.
    try {
      if (s.failureEnabled && !run.injectedFailure && run.saved === 7 && run.target === 9) {
        run.injectedFailure = true;
        throw new DOMException("Injected demo timeout after seven saved messages.", "TimeoutError");
      }
      const planned = requireItem(run.messagePlan[run.saved], "Planned channel message");
      const person = requireItem(s.workspace.people.find(p => p.id === planned.personId), "Person");
      if (person.identityStatus === "held" || !availableChannels(s, person).includes(planned.channel)) {
        run.messagePlan.splice(run.saved, 1); run.target--;
        event(run, 4, `Excluded newly unavailable ${planned.channel} message for ${person.name}; other reachable channels are preserved.`, started);
        return;
      }
      const existing = s.workspace.drafts.find(draft => draft.personId === person.id && draft.runId === id && draft.channel === planned.channel);
      if (!existing) s.workspace.drafts.push(makeDraft(s, run, person, planned.channel));
      run.saved = s.workspace.drafts.filter(d => d.runId === id).length;
      run.attempts[run.attempts.length - 1].savedAfter = run.saved;
      event(run, 5, `${run.saved} of ${run.target} messages saved for ${run.personIds.length} selected people. ${existing ? "Existing message reused" : `${planned.channel} message for ${person.name} created with approved provenance`}.`, started);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "TimeoutError")) throw error;
      run.status = "interrupted";
      run.attempts[run.attempts.length - 1].status = "interrupted";
      event(run, 5, `${error.message} ${run.saved} of ${run.target} messages saved; retry only ${run.target - run.saved} missing messages.`, started, "interrupted");
      return;
    }
  } else {
    const uniqueDrafts = new Set(s.workspace.drafts.filter(d => d.runId === id).map(d => `${d.personId}:${d.channel}`)).size;
    run.status = "completed";
    run.attempts[run.attempts.length - 1].status = "completed";
    event(run, 6, `${run.saved} channel messages persisted for ${run.personIds.length} people. ${run.saved - uniqueDrafts} duplicate messages. No messages sent.`, started);
  }
  run.cursor++;
}

export function retryRun(s: SandboxState, id: string): void {
  const run = getRun(s, id);
  if (run.status !== "interrupted") return;
  if (!approved(s).length) throw new FlowError(409, "Restore an approved story before retrying.");
  run.status = "running";
  run.attempt++;
  run.attempts.push({ number: run.attempt, status: "running", startedAt: nowIso(), savedBefore: run.saved, savedAfter: run.saved });
}

function invalidate(s: SandboxState, predicate: (draft: Draft) => boolean): void {
  for (const draft of s.workspace.drafts.filter(predicate)) {
    if (draft.status === "invalidated") continue;
    draft.status = "invalidated";
    draft.body = "Source changed or withdrawn. Choose an approved story and regenerate before using this draft.";
    draft.emailBody = draft.body;
    draft.emailSubject = "Draft needs review";
    draft.selectedFact = "";
    draft.reason = "The previously approved source is no longer valid. Copying and outreach actions are blocked.";
    draft.version++;
    draft.updatedAt = nowIso();
    for (const ticket of Object.values(s.writingTickets)) {
      if (ticket.draftId === draft.id && ticket.status === "pending") ticket.status = "discarded";
    }
  }
}

export function saveProfile(s: SandboxState, profile: Profile): void {
  try { new Intl.DateTimeFormat("en-US", { timeZone: profile.timezone }).format(); }
  catch { throw new FlowError(400, "Use a valid IANA timezone, such as America/Chicago."); }
  const previous = s.workspace.profile;
  if (profile.version !== previous.version) throw new FlowError(409, "Your profile changed elsewhere. Your unsaved edits were not applied. Reload and review.");
  if (profile.name !== previous.name || profile.headline !== previous.headline || JSON.stringify(profile.facts) !== JSON.stringify(previous.facts)) invalidate(s, () => true);
  s.workspace.profile = { ...profile, version: previous.version + 1 };
  rank(s);
  refreshUsage(s);
}

export function saveStory(s: SandboxState, input: StoryInput): void {
  if (input.id) {
    const existing = requireItem(s.workspace.stories.find(story => story.id === input.id), "Story");
    if (input.expectedVersion !== existing.version) throw new FlowError(409, "This story changed. Reload before saving.");
    invalidate(s, draft => draft.storyId === input.id);
    Object.assign(existing, { title: input.title, body: input.body, tags: input.tags, permission: input.permission, version: existing.version + 1 });
  } else {
    if (s.workspace.stories.length >= 100) throw new FlowError(409, "This sandbox supports up to 100 stories.");
    s.workspace.stories.push({ id: randomUUID(), title: input.title, body: input.body, tags: input.tags, permission: input.permission, version: 1 });
  }
  rank(s);
}

export function deleteStory(s: SandboxState, id: string): void {
  requireItem(s.workspace.stories.find(story => story.id === id), "Story");
  invalidate(s, draft => draft.storyId === id);
  s.workspace.stories = s.workspace.stories.filter(story => story.id !== id);
  rank(s);
}

export function saveApplication(s: SandboxState, input: ApplicationInput): void {
  const date = new Date(input.date + "T12:00:00Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== input.date) throw new FlowError(400, "Use a real calendar date in YYYY-MM-DD format.");
  if (input.url && !/^https?:\/\//.test(input.url)) throw new FlowError(400, "Application URL must start with https:// or http://.");
  if (input.id) {
    const existing = requireItem(s.workspace.applications.find(a => a.id === input.id), "Application");
    if (input.expectedVersion !== existing.version) throw new FlowError(409, "This application changed elsewhere. Review the latest version before saving.");
    Object.assign(existing, input, { version: existing.version + 1 });
  } else {
    if (s.workspace.applications.length >= 100) throw new FlowError(409, "This sandbox supports up to 100 applications.");
    s.workspace.applications.push({ ...input, id: randomUUID(), version: 1, matchReason: "", score: 0 });
  }
  rank(s);
}

export function deleteApplication(s: SandboxState, id: string): void {
  requireItem(s.workspace.applications.find(a => a.id === id), "Application");
  s.workspace.applications = s.workspace.applications.filter(a => a.id !== id);
  rank(s);
}

export function saveInterest(s: SandboxState, input: InterestInput): void {
  if (input.id) {
    const existing = requireItem(s.workspace.interests.find(i => i.id === input.id), "Interest");
    if (input.expectedVersion !== existing.version) throw new FlowError(409, "This interest changed elsewhere. Review the latest version before saving.");
    Object.assign(existing, input, { version: existing.version + 1 });
  }
  else {
    if (s.workspace.interests.length >= 100) throw new FlowError(409, "This sandbox supports up to 100 interests.");
    s.workspace.interests.push({ ...input, id: randomUUID(), version: 1 });
  }
  rank(s);
}

export function deleteInterest(s: SandboxState, id: string): void {
  requireItem(s.workspace.interests.find(i => i.id === id), "Interest");
  s.workspace.interests = s.workspace.interests.filter(i => i.id !== id);
  rank(s);
}

export function validDraft(s: SandboxState, id: string, version: number, allowInvalidated = false): Draft {
  const draft = requireItem(s.workspace.drafts.find(d => d.id === id), "Draft");
  if (draft.version !== version) throw new FlowError(409, "This draft changed. Reload the latest version.");
  if (draft.status !== "ready" && !allowInvalidated) throw new FlowError(409, "The source changed or was withdrawn. Regenerate before using this draft.");
  if (!allowInvalidated) {
    const source = s.workspace.stories.find(story => story.id === draft.storyId);
    if (source?.permission !== "mentionable" || source.version !== draft.storyVersion) throw new FlowError(409, "This source is no longer approved. Regenerate the draft.");
    const person = requireItem(s.workspace.people.find(person => person.id === draft.personId), "Person");
    if (!availableChannels(s, person).includes(draft.channel)) throw new FlowError(409, "This channel is unavailable or the email bounced. Other reachable channels remain available.");
  }
  return draft;
}

export function saveDraft(s: SandboxState, id: string, input: DraftInput): void {
  const draft = validDraft(s, id, input.version);
  Object.assign(draft, input, { version: draft.version + 1, updatedAt: nowIso() });
}

export function actOnDraft(s: SandboxState, id: string, input: DraftActionInput): void {
  const draft = validDraft(s, id, input.version, input.action === "regenerate");
  const person = requireItem(s.workspace.people.find(p => p.id === draft.personId), "Person");
  if (person.identityStatus === "held") throw new FlowError(409, "Resolve the held identity before using this draft.");
  if (input.action === "validate") return;
  if (input.action === "regenerate") {
    const old = { id: draft.id, contactState: draft.contactState, linkedinOpenedAt: draft.linkedinOpenedAt, linkedinSentAt: draft.linkedinSentAt, emailState: draft.emailState };
    const replacement = makeDraft(s, getRun(s, draft.runId), person, draft.channel, input.storyId);
    Object.assign(draft, replacement, old, { version: draft.version + 1 });
    return;
  }
  if (["open_linkedin", "undo_open", "confirm_sent"].includes(input.action) && !person.linkedinUrl) throw new FlowError(409, "No verified LinkedIn profile is available.");
  if (["open_linkedin", "undo_open", "confirm_sent"].includes(input.action) && draft.channel !== "linkedin") throw new FlowError(409, "Select the separate LinkedIn message first.");
  if (["independent_email", "coordinate_followup", "approve_email"].includes(input.action) && draft.channel !== "email") throw new FlowError(409, "Select the separate email message first.");
  switch (input.action) {
    case "open_linkedin":
      if (draft.linkedinOpenedAt) return;
      draft.linkedinOpenedAt = nowIso();
      if (draft.contactState !== "confirmed_sent") draft.contactState = "opened";
      break;
    case "undo_open":
      if (draft.contactState === "confirmed_sent") throw new FlowError(409, "Undo opened does not erase a separately confirmed send.");
      if (draft.contactState === "none") return;
      draft.contactState = "none";
      draft.linkedinOpenedAt = null;
      break;
    case "confirm_sent":
      if (draft.contactState === "confirmed_sent") return;
      if (!draft.linkedinOpenedAt) throw new FlowError(409, "Open the sample LinkedIn profile before confirming a note was sent.");
      draft.contactState = "confirmed_sent";
      draft.linkedinSentAt = nowIso();
      break;
    case "independent_email":
      if (!person.email) throw new FlowError(409, "No verified email is available.");
      draft.emailBody = `${draft.body}\n\nThank you,\n${s.workspace.profile.name}`;
      break;
    case "coordinate_followup":
      if (!person.email) throw new FlowError(409, "No verified email is available.");
      if (draft.contactState !== "confirmed_sent") throw new FlowError(409, "Confirm the LinkedIn note was sent, or keep the email independent.");
      draft.emailBody = `Hi ${person.name.split(" ")[0]},\n\nI sent a short LinkedIn note about ${person.skill}. ${draft.selectedFact} What would you suggest a new graduate learn about ${person.team.toLowerCase()} at ${person.company}?\n\nThank you,\n${s.workspace.profile.name}`;
      break;
    case "approve_email":
      if (!person.email || input.recipient !== person.email) throw new FlowError(409, "Recipient changed or is unavailable. Review the email again.");
      if (draft.emailState === "uncertain") throw new FlowError(409, "Delivery is uncertain. Reconcile with the provider before any retry.");
      throw new FlowError(403, "External sends are disabled in demo mode. No email account is connected; nothing was sent.");
  }
  draft.version++;
  draft.updatedAt = nowIso();
  if (input.action === "open_linkedin" || input.action === "undo_open" || input.action === "confirm_sent") {
    for (const sibling of s.workspace.drafts.filter(other => other.personId === person.id && other.id !== draft.id)) {
      Object.assign(sibling, { contactState: draft.contactState, linkedinOpenedAt: draft.linkedinOpenedAt, linkedinSentAt: draft.linkedinSentAt, version: sibling.version + 1, updatedAt: draft.updatedAt });
    }
    s.workspace.contactHistory.push({ id: randomUUID(), personId: person.id, draftId: draft.id, action: input.action, at: draft.updatedAt });
  }
}

export function bounceEmail(s: SandboxState, personId: string): void {
  const person = requireItem(s.workspace.people.find(person => person.id === personId), "Person");
  if (!person.email) throw new FlowError(409, "No sample email exists for this person.");
  for (const record of [...s.workspace.people, ...s.candidates]) if (canonical(record) === canonical(person)) record.emailStatus = "bounced";
  for (const draft of s.workspace.drafts.filter(draft => draft.personId === personId && draft.channel === "email")) {
    if (draft.emailState === "blocked") continue;
    draft.emailState = "blocked"; draft.version++; draft.updatedAt = nowIso();
  }
}
export function resolvePerson(s: SandboxState, id: string, confirmed: boolean): void {
  const person = requireItem(s.workspace.people.find(p => p.id === id), "Person");
  person.identityStatus = confirmed ? "verified" : "held";
  for (const candidate of s.candidates.filter(p => p.id === id)) candidate.identityStatus = person.identityStatus;
  if (!confirmed) invalidate(s, draft => draft.personId === id);
}
