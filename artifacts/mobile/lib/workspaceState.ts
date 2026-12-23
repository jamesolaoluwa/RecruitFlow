import type { Workspace } from '@workspace/api-client-react';

export type DraftEdit = {
  baseVersion: number;
  body: string;
  emailSubject: string;
  emailBody: string;
};

// Shared by query fetches and mutations: a slow request cannot roll back consent
// or newer edits. Revision scope is a single server-authorized workspace.
export function newestWorkspace(previous: unknown, next: Workspace): Workspace {
  const old = previous as Workspace | undefined;
  return old && old.revision >= next.revision ? old : next;
}

export function permittedDraftEdits(edits: Record<string, DraftEdit>, workspace: Workspace): Record<string, DraftEdit> {
  let changed = false;
  const kept: Record<string, DraftEdit> = {};
  for (const [id, edit] of Object.entries(edits)) {
    const draft = workspace.drafts.find(item => item.id === id);
    const story = workspace.stories.find(item => item.id === draft?.storyId);
    if (!draft || draft.status !== 'ready' || story?.permission !== 'mentionable' || story.version !== draft.storyVersion) {
      changed = true; // Privacy withdrawal removes even dirty local draft caches.
    } else kept[id] = edit; // Keep unrelated/overlapping manual edits, but flag stale base versions in the editor.
  }
  return changed ? kept : edits;
}
