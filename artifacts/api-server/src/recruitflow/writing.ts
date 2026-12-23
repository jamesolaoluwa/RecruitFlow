import { randomUUID } from "node:crypto";
import type { DraftInput } from "@workspace/api-zod";
import { validDraft, type SandboxState } from "./engine";
import { FlowError, requireItem } from "./errors";

export interface WritingTicket {
  id: string; key: string; draftId: string; draftVersion: number;
  storyId: string; storyVersion: number; profileVersion: number;
  recipientSnapshot: string; status: "pending" | "applied" | "discarded";
}
const recipientSnapshot = (person: { name: string; company: string; team: string; title: string; email: string | null; linkedinUrl: string | null; identityStatus: string }) =>
  JSON.stringify([person.name, person.company, person.team, person.title, person.email, person.linkedinUrl, person.identityStatus]);

export function prepareWriting(s: SandboxState, draftId: string, version: number, key: string, purpose: "writing" | "language_judgment" = "writing") {
  if (!["writing", "language_judgment"].includes(purpose)) throw new FlowError(400, "Routine work must use scripts, not a model.");
  const draft = validDraft(s, draftId, version);
  const person = requireItem(s.workspace.people.find(p => p.id === draft.personId), "Person");
  if (person.identityStatus !== "verified") throw new FlowError(409, "Resolve conflicting identity evidence first.");
  const existing = Object.values(s.writingTickets).find(ticket => ticket.key === key);
  if (existing && (existing.draftId !== draftId || existing.draftVersion !== version)) throw new FlowError(409, "Writing request key already belongs to another version.");
  const pending = existing ?? Object.values(s.writingTickets).find(ticket =>
    ticket.draftId === draftId && ticket.draftVersion === version && ticket.status === "pending");
  const ticket: WritingTicket = pending ?? {
    id: randomUUID(), key, draftId, draftVersion: version, storyId: draft.storyId,
    storyVersion: draft.storyVersion, profileVersion: s.workspace.profile.version,
    recipientSnapshot: recipientSnapshot(person), status: "pending",
  };
  const channels = [
    ...(person.linkedinUrl && s.workspace.profile.channels !== "email" ? ["linkedin"] : []),
    ...(person.email && s.workspace.profile.channels !== "linkedin" ? ["email"] : []),
  ];
  if (!channels.length) throw new FlowError(409, "No reachable channel remains. Do not request writing.");
  s.writingTickets[ticket.id] = ticket;
  // Return minimal, approved context only; NEVER persist prompt facts or a raw
  // provider response in a job, log, retry queue, history, or usage counter.
  return { ticket, shouldDispatch: !pending, request: pending ? null : {
    purpose, channels, approvedFacts: [{ storyId: draft.storyId, version: draft.storyVersion, text: draft.selectedFact }],
    recipient: { firstName: person.name.split(" ")[0], company: person.company, team: person.team, title: person.title },
    instruction: "Use one true approved experience and a specific question. No invented familiarity, praise, impact, or referral pressure. Return both available channels together.",
  } };
}

export function completeWriting(s: SandboxState, ticketId: string, result: Pick<DraftInput, "body" | "emailSubject" | "emailBody">): "applied" | "discarded" {
  const ticket = requireItem(s.writingTickets[ticketId], "Writing ticket");
  if (ticket.status !== "pending") return ticket.status;
  const draft = s.workspace.drafts.find(d => d.id === ticket.draftId);
  const source = s.workspace.stories.find(story => story.id === ticket.storyId);
  const person = s.workspace.people.find(p => p.id === draft?.personId);
  if (!draft || draft.version !== ticket.draftVersion || draft.status !== "ready" ||
    draft.storyId !== ticket.storyId || source?.permission !== "mentionable" ||
    source.version !== ticket.storyVersion || s.workspace.profile.version !== ticket.profileVersion ||
    !person || person.identityStatus !== "verified" || recipientSnapshot(person) !== ticket.recipientSnapshot) {
    ticket.status = "discarded";
    return "discarded";
  }
  if (!result.body.trim() || result.body.length > 2000 || !result.emailSubject.trim() ||
    result.emailSubject.length > 200 || !result.emailBody.trim() || result.emailBody.length > 5000) {
    throw new FlowError(400, "Writing result exceeds draft limits.");
  }
  Object.assign(draft, result, { version: draft.version + 1, updatedAt: new Date().toISOString() });
  ticket.status = "applied";
  return "applied";
}
