import type { SampleActionInput } from "@workspace/api-zod";
import { fixtureWorkspace, storyData } from "./fixtures";
import { FlowError, requireItem } from "./errors";
import { bounceEmail, saveApplication, saveDraft, saveInterest, saveProfile, saveStory, validDraft, type SandboxState } from "./engine";

const choiceError = () => new FlowError(400, "Choose one of the fictional options shown in this demo.");
export function assertSampleActionKeys(input: unknown): void {
  if (!input || typeof input !== "object" || Object.keys(input).some(key => !["action", "choice", "entityId", "expectedVersion"].includes(key))) throw choiceError();
}
export function rejectPublicFreeText(): never {
  throw new FlowError(403, "This public demo accepts server-owned fictional choices only. Free-text editing and uploads belong to the separate, disabled private experience.");
}

// Public input never becomes profile/story/application/message text. Editable
// private-workspace engine functions are deliberately not changed by this policy.
export function applySampleAction(s: SandboxState, input: SampleActionInput): void {
  const entityId = input.entityId ?? "";
  const checkVersion = (version: number) => {
    if (input.expectedVersion !== version) throw new FlowError(409, "This item changed elsewhere. Review the latest version before choosing again.");
  };
  switch (input.action) {
    case "story":
    case "permission": {
      const story = requireItem(s.workspace.stories.find(story => story.id === entityId), "Story");
      checkVersion(story.version);
      if (input.action === "permission") {
        if (!["private", "tone_only", "mentionable"].includes(input.choice)) throw choiceError();
        if (story.permission === input.choice) return;
        saveStory(s, { ...story, expectedVersion: story.version, permission: input.choice as typeof story.permission });
      } else {
        if (!["original", "alternate"].includes(input.choice)) throw choiceError();
        const base = storyData.find(sample => sample.title === story.title) ?? storyData[0];
        const body = input.choice === "original" ? base.body : `${base.body} This sample revision keeps the same experience and adds a reminder to review the work carefully.`;
        saveStory(s, { ...base, id: story.id, expectedVersion: story.version, body, permission: story.permission });
      }
      return;
    }
    case "add_story": {
      const index = ["campus", "api", "docs"].indexOf(input.choice);
      if (index < 0) throw choiceError();
      if (s.workspace.stories.length >= 12) throw new FlowError(429, "This demo is limited to twelve sample stories.");
      saveStory(s, { ...storyData[index], permission: "private" });
      return;
    }
    case "wording": {
      const draft = validDraft(s, entityId, input.expectedVersion ?? 0);
      if (!["original", "alternate"].includes(input.choice)) throw choiceError();
      const suffix = "\n\nThanks for your time.";
      const clean = (text: string) => text.endsWith(suffix) ? text.slice(0, -suffix.length) : text;
      saveDraft(s, draft.id, { version: draft.version,
        body: clean(draft.body) + (input.choice === "alternate" && draft.channel === "linkedin" ? suffix : ""),
        emailSubject: draft.emailSubject,
        emailBody: clean(draft.emailBody) + (input.choice === "alternate" && draft.channel === "email" ? suffix : "") });
      return;
    }
    case "application": {
      if (entityId) {
        const app = requireItem(s.workspace.applications.find(app => app.id === entityId), "Application");
        checkVersion(app.version);
        if (input.choice !== "withdraw") throw choiceError();
        saveApplication(s, { ...app, expectedVersion: app.version, status: "withdrawn" });
      } else {
        if (input.choice !== "add") throw choiceError();
        if (s.workspace.applications.some(app => app.company === "Paperplane Studio")) return;
        saveApplication(s, { company: "Paperplane Studio", role: "Software Engineer, New Grad", team: "Developer experience",
          product: "Collaboration tools", description: "Fictional role: TypeScript developer tools, documentation, and accessible React interfaces.",
          status: "applied", date: "2026-12-18", url: "" });
      }
      return;
    }
    case "interest":
      if (input.choice !== "add") throw choiceError();
      if (!s.workspace.interests.some(interest => interest.company === "Willow Research")) saveInterest(s, {
        company: "Willow Research", team: "Developer tools", product: "Sample research tools", notes: "Fictional company of interest; no active application.",
      });
      return;
    case "profile":
      if (!["morning", "later"].includes(input.choice)) throw choiceError();
      checkVersion(s.workspace.profile.version);
      saveProfile(s, { ...s.workspace.profile, runTime: input.choice === "morning" ? fixtureWorkspace().workspace.profile.runTime : "08:00" });
      return;
    case "bounce":
      if (input.choice !== "bounce") throw choiceError();
      bounceEmail(s, entityId);
      return;
    default: throw choiceError();
  }
}
