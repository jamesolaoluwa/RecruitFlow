import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { focusManager, useQueryClient } from '@tanstack/react-query';
import { AppState } from 'react-native';
import { newestWorkspace } from '@/lib/workspaceState';
import {
  getGetDemoWorkspaceQueryKey,
  useAdvanceDemoRun,
  useCreateDemoSession,
  useGetDemoWorkspace,
  useRetryDemoRun,
  useStartDemoRun,
  type Workspace,
} from '@workspace/api-client-react';

const SESSION_KEY = 'recruitflow.demo.session.v1';
type DemoContextValue = {
  token: string | null;
  workspace: Workspace | undefined;
  loading: boolean;
  error: string | null;
  advancementError: boolean;
  refresh: () => Promise<void>;
  startRun: () => Promise<void>;
  retryRun: (id: string) => Promise<void>;
  createFreshFailureDemo: () => Promise<void>;
};

const DemoContext = createContext<DemoContextValue | null>(null);
const workspaceKey = (token: string) => [...getGetDemoWorkspaceQueryKey(), token] as const;

function messageFor(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return 'The demo desk could not reach its server. Try again in a moment.';
}

export function DemoProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [token, setToken] = useState<string | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [advancementError, setAdvancementError] = useState(false);
  const [advanceEpoch, setAdvanceEpoch] = useState(0);
  const bootStarted = useRef(false);
  const advanceLock = useRef(false);
  const request = useMemo(
    () => ({ headers: token ? { 'X-Recruitflow-Demo': token } : undefined }),
    [token],
  );
  const workspaceQuery = useGetDemoWorkspace({
    query: {
      enabled: !!token,
      queryKey: token ? workspaceKey(token) : [...getGetDemoWorkspaceQueryKey(), 'idle'],
      staleTime: 0,
      refetchInterval: 10000,
      refetchIntervalInBackground: false,
      refetchOnWindowFocus: 'always',
      structuralSharing: (previous, next) => newestWorkspace(previous, next as Workspace),
    },
    request,
  });
  const createSession = useCreateDemoSession();
  const startRunMutation = useStartDemoRun({ request });
  const retryRunMutation = useRetryDemoRun({ request });
  const advanceRunMutation = useAdvanceDemoRun({ request });
  const advanceRef = useRef(advanceRunMutation.mutateAsync);
  advanceRef.current = advanceRunMutation.mutateAsync;

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => focusManager.setFocused(state === 'active'));
    return () => { subscription.remove(); focusManager.setFocused(undefined); };
  }, []);

  const createAndInstall = useCallback(
    async (failureDemo: boolean) => {
      setBootError(null);
      const session = await createSession.mutateAsync({ data: { failureDemo } });
      await AsyncStorage.setItem(SESSION_KEY, session.token);
      queryClient.setQueryData(workspaceKey(session.token), session.workspace);
      setToken(session.token);
      setAdvancementError(false);
      setInitializing(false);
    },
    [createSession.mutateAsync, queryClient],
  );

  useEffect(() => {
    if (bootStarted.current) return;
    bootStarted.current = true;
    const boot = async () => {
      try {
        const savedToken = await AsyncStorage.getItem(SESSION_KEY);
        if (savedToken) {
          setToken(savedToken);
          return;
        }
        await createAndInstall(true);
      } catch (error) {
        setBootError(messageFor(error));
        setInitializing(false);
      }
    };
    void boot();
  }, [createAndInstall]);

  useEffect(() => {
    if (token && (workspaceQuery.data || workspaceQuery.isError)) {
      setInitializing(false);
      if (workspaceQuery.isError) setBootError(messageFor(workspaceQuery.error));
      else setBootError(null);
    }
  }, [token, workspaceQuery.data, workspaceQuery.isError, workspaceQuery.error]);

  const workspace = workspaceQuery.data;
  const activeRun = workspace?.runs.find((run) => run.status === 'running');
  const activeRunId = activeRun?.id ?? '';
  const activeCursor = activeRun?.cursor ?? -1;
  const activeAttempt = activeRun?.attempt ?? -1;

  useEffect(() => {
    if (!token || !activeRunId || activeCursor < 0 || advanceLock.current) return;
    advanceLock.current = true;
    void advanceRef.current(
      { id: activeRunId, data: { cursor: activeCursor, attempt: activeAttempt } },
    ).then((nextWorkspace) => {
      advanceLock.current = false;
      queryClient.setQueryData<Workspace>(workspaceKey(token), previous => newestWorkspace(previous, nextWorkspace));
      setAdvancementError(false);
    }).catch(() => {
      setAdvancementError(true);
    }).finally(() => {
      advanceLock.current = false;
    });
  }, [token, activeRunId, activeCursor, activeAttempt, queryClient, advanceEpoch]);

  const refresh = useCallback(async () => {
    if (!token || (workspaceQuery.error && 'status' in workspaceQuery.error && workspaceQuery.error.status === 401)) {
      try {
        await createAndInstall(true);
      } catch (error) {
        setBootError(messageFor(error));
      }
      return;
    }
    setBootError(null);
    setAdvancementError(false);
    try {
      await workspaceQuery.refetch();
      setAdvanceEpoch((epoch) => epoch + 1);
    } catch (error) {
      setBootError(messageFor(error));
    }
  }, [token, createAndInstall, workspaceQuery.refetch]);

  const startRun = useCallback(async () => {
    if (!token) return;
    const key = `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    const nextWorkspace = await startRunMutation.mutateAsync({ data: { idempotencyKey: key } });
    queryClient.setQueryData<Workspace>(workspaceKey(token), previous => newestWorkspace(previous, nextWorkspace));
  }, [token, startRunMutation.mutateAsync, queryClient]);

  const retryRun = useCallback(async (id: string) => {
    if (!token) return;
    setAdvancementError(false);
    const nextWorkspace = await retryRunMutation.mutateAsync({ id });
    queryClient.setQueryData<Workspace>(workspaceKey(token), previous => newestWorkspace(previous, nextWorkspace));
  }, [token, retryRunMutation.mutateAsync, queryClient]);

  const createFreshFailureDemo = useCallback(async () => {
    await createAndInstall(true);
  }, [createAndInstall]);

  const value = useMemo<DemoContextValue>(
    () => ({
      token,
      workspace,
      loading: initializing || (!!token && workspaceQuery.isLoading),
      error: bootError,
      advancementError,
      refresh,
      startRun,
      retryRun,
      createFreshFailureDemo,
    }),
    [
      token,
      workspace,
      initializing,
      workspaceQuery.isLoading,
      bootError,
      advancementError,
      refresh,
      startRun,
      retryRun,
      createFreshFailureDemo,
    ],
  );

  return <DemoContext.Provider value={value}>{children}</DemoContext.Provider>;
}

export function useDemoWorkspace() {
  const context = useContext(DemoContext);
  if (!context) throw new Error('useDemoWorkspace must be used inside DemoProvider');
  return context;
}
