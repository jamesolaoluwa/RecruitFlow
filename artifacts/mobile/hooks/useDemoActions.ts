import { useCallback, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetDemoWorkspaceQueryKey,
  useActOnDemoDraft,
  useApplyDemoSampleAction,
  useDeleteDemoApplication,
  useDeleteDemoInterest,
  useDeleteDemoStory,
  useResolveDemoPerson,
  useSaveDemoApplication,
  useSaveDemoDraft,
  useSaveDemoInterest,
  useSaveDemoProfile,
  useSaveDemoStory,
  type ApplicationInput,
  type DraftActionInput,
  type DraftInput,
  type IdentityInput,
  type InterestInput,
  type Profile,
  type StoryInput,
  type Workspace,
  type SampleActionInput,
} from '@workspace/api-client-react';
import { useDemoWorkspace } from '@/providers/DemoProvider';
import { newestWorkspace } from '@/lib/workspaceState';

export function useDemoActions() {
  const { token } = useDemoWorkspace();
  const queryClient = useQueryClient();
  const request = useMemo(
    () => ({ headers: token ? { 'X-Recruitflow-Demo': token } : undefined }),
    [token],
  );
  const key = useMemo(
    () => [...getGetDemoWorkspaceQueryKey(), token ?? 'idle'],
    [token],
  );
  const mutation = { onError: async () => { await queryClient.invalidateQueries({ queryKey: key }); } };
  const saveProfileMutation = useSaveDemoProfile({ request, mutation });
  const saveStoryMutation = useSaveDemoStory({ request, mutation });
  const deleteStoryMutation = useDeleteDemoStory({ request, mutation });
  const saveApplicationMutation = useSaveDemoApplication({ request, mutation });
  const deleteApplicationMutation = useDeleteDemoApplication({ request, mutation });
  const saveInterestMutation = useSaveDemoInterest({ request, mutation });
  const deleteInterestMutation = useDeleteDemoInterest({ request, mutation });
  const saveDraftMutation = useSaveDemoDraft({ request, mutation });
  const actOnDraftMutation = useActOnDemoDraft({ request, mutation });
  const sampleMutation = useApplyDemoSampleAction({ request, mutation });
  const resolvePersonMutation = useResolveDemoPerson({ request, mutation });

  const cacheWorkspace = useCallback(
    (workspace: Workspace) => queryClient.setQueryData<Workspace>(key, previous => newestWorkspace(previous, workspace)),
    [queryClient, key],
  );

  const saveProfile = useCallback(async (data: Profile) => {
    cacheWorkspace(await saveProfileMutation.mutateAsync({ data }));
  }, [cacheWorkspace, saveProfileMutation.mutateAsync]);
  const saveStory = useCallback(async (data: StoryInput) => {
    cacheWorkspace(await saveStoryMutation.mutateAsync({ data }));
  }, [cacheWorkspace, saveStoryMutation.mutateAsync]);
  const deleteStory = useCallback(async (id: string) => {
    cacheWorkspace(await deleteStoryMutation.mutateAsync({ id }));
  }, [cacheWorkspace, deleteStoryMutation.mutateAsync]);
  const saveApplication = useCallback(async (data: ApplicationInput) => {
    cacheWorkspace(await saveApplicationMutation.mutateAsync({ data }));
  }, [cacheWorkspace, saveApplicationMutation.mutateAsync]);
  const deleteApplication = useCallback(async (id: string) => {
    cacheWorkspace(await deleteApplicationMutation.mutateAsync({ id }));
  }, [cacheWorkspace, deleteApplicationMutation.mutateAsync]);
  const saveInterest = useCallback(async (data: InterestInput) => {
    cacheWorkspace(await saveInterestMutation.mutateAsync({ data }));
  }, [cacheWorkspace, saveInterestMutation.mutateAsync]);
  const deleteInterest = useCallback(async (id: string) => {
    cacheWorkspace(await deleteInterestMutation.mutateAsync({ id }));
  }, [cacheWorkspace, deleteInterestMutation.mutateAsync]);
  const saveDraft = useCallback(async (id: string, data: DraftInput) => {
    cacheWorkspace(await saveDraftMutation.mutateAsync({ id, data }));
  }, [cacheWorkspace, saveDraftMutation.mutateAsync]);
  const actOnDraft = useCallback(async (id: string, data: DraftActionInput) => {
    cacheWorkspace(await actOnDraftMutation.mutateAsync({ id, data }));
  }, [cacheWorkspace, actOnDraftMutation.mutateAsync]);
  const resolvePerson = useCallback(async (id: string, data: IdentityInput) => {
    cacheWorkspace(await resolvePersonMutation.mutateAsync({ id, data }));
  }, [cacheWorkspace, resolvePersonMutation.mutateAsync]);

  const validateDraft = useCallback(async (id: string, version: number) => {
    const next = await actOnDraftMutation.mutateAsync({ id, data: { action: 'validate', version } });
    const latest = cacheWorkspace(next);
    const draft = latest?.drafts.find(item => item.id === id);
    if (!draft || draft.version !== version || draft.status !== 'ready') throw new Error('This draft changed elsewhere. Review the latest version before copying.');
    return draft;
  }, [cacheWorkspace, actOnDraftMutation.mutateAsync]);

  return {
    sampleAction: async (data: SampleActionInput) => { cacheWorkspace(await sampleMutation.mutateAsync({ data })); },
    saveProfile,
    saveStory,
    deleteStory,
    saveApplication,
    deleteApplication,
    saveInterest,
    deleteInterest,
    saveDraft,
    actOnDraft,
    resolvePerson,
    validateDraft,
  };
}
