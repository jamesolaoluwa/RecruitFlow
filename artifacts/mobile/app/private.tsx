import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import {
  ClerkLoaded,
  useAuth,
  useClerk,
  useSignIn,
  useSignUp,
  useSSO,
  useUser,
} from '@clerk/expo';
import { useQueryClient } from '@tanstack/react-query';
import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import {
  ApiError,
  customFetch,
  getGetPrivateStatusQueryKey,
  getGetPrivateWorkspaceQueryKey,
  setAuthTokenGetter,
  useGetPrivateStatus,
  useGetPrivateWorkspace,
} from '@workspace/api-client-react';
import colors from '@/constants/colors';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';

WebBrowser.maybeCompleteAuthSession();
const clerkEnabled = !!process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;

function PageTitle({ children }: { children: React.ReactNode }) {
  return <Text style={styles.title}>{children}</Text>;
}

function PrivateGate() {
  const { isSignedIn, getToken, isLoaded } = useAuth();
  const { user } = useUser();
  const { signOut } = useClerk();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  useEffect(() => {
    if (Platform.OS !== 'web') setAuthTokenGetter(isSignedIn ? () => getToken() : null);
  }, [getToken, isSignedIn]);
  useEffect(() => {
    if (!isSignedIn) {
      queryClient.removeQueries({ queryKey: getGetPrivateWorkspaceQueryKey() });
      queryClient.removeQueries({ queryKey: getGetPrivateStatusQueryKey() });
    }
  }, [isSignedIn, queryClient]);

  const status = useGetPrivateStatus({
    query: {
      enabled: !!isSignedIn,
      queryKey: [...getGetPrivateStatusQueryKey(), user?.id ?? 'signed-out'],
    },
    request: Platform.OS === 'web' ? { credentials: 'include' } : undefined,
  });
  const privateWorkspace = useGetPrivateWorkspace({
    query: {
      enabled: !!isSignedIn && !!status.data?.runtimeReady,
      queryKey: [...getGetPrivateWorkspaceQueryKey(), user?.id ?? 'signed-out'],
    },
    request: Platform.OS === 'web' ? { credentials: 'include' } : undefined,
  });

  if (!isLoaded) return <LoadingState label="Checking your session" />;
  if (!isSignedIn) return <AuthScreen />;
  const privateReady = status.data?.runtimeReady === true;

  return (
    <View style={[styles.root, { paddingTop: Platform.OS === 'web' ? Math.max(insets.top, 67) : insets.top }]}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to the demo desk" testID="private-back" onPress={() => router.back()} style={styles.back}>
          <Feather name="arrow-left" size={17} color={colors.light.primary} accessible={false} aria-hidden />
          <Text style={styles.backText}>Demo desk</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Sign out" testID="private-sign-out" onPress={() => { void signOut(); }} style={styles.secondary}>
          <Text style={styles.secondaryText}>Sign out</Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.privateContent}>
        <Text style={styles.kicker}>PRIVATE WORKSPACE</Text>
        <PageTitle>Your account, kept separate.</PageTitle>
        {!status.data && status.isLoading ? <LoadingState label="Checking private workspace setup" /> : null}
        {status.isError ? (
          <View style={styles.panel}>
            <Text style={styles.panelTitle}>Couldn’t check setup</Text>
            <Text style={styles.body}>Private records are still locked. Try the status check again.</Text>
            <ActionButton label="Retry status check" onPress={() => void status.refetch()} />
          </View>
        ) : null}
        {status.data?.discoveryEnabled && user?.id ? <PeopleSearch key={user.id} /> : null}
        {status.data && !privateReady ? (
          <View style={styles.panel}>
            <Text style={styles.panelTitle}>{status.data.discoveryEnabled ? 'Private storage is off' : 'Private workspace pending review'}</Text>
            <Text style={styles.body}>{status.data.reason || 'Private persistence and uploads are disabled until runtime and migration review are complete.'}</Text>
            {!status.data.discoveryEnabled ? <Text style={styles.small}>Apollo discovery is off for this account. In your own copy, see setup.md to connect a People Search key. A paid Apollo plan may be required.</Text> : null}
            <View style={styles.rule} />
            <Text style={styles.small}>Demo records are never shown here. No private files are uploaded or stored yet.</Text>
            <View style={styles.statusRow}><Text style={styles.statusLabel}>Private persistence</Text><Text style={styles.statusPending}>PENDING</Text></View>
            <View style={styles.statusRow}><Text style={styles.statusLabel}>Document uploads</Text><Text style={styles.statusPending}>LOCKED</Text></View>
          </View>
        ) : null}
        {privateReady && privateWorkspace.isLoading ? <LoadingState label="Loading private records" /> : null}
        {privateReady && privateWorkspace.isError ? (
          <View style={styles.panel}>
            <Text style={styles.panelTitle}>Private records are unavailable</Text>
            <Text style={styles.body}>Nothing from the public demo has been substituted.</Text>
            <ActionButton label="Retry" onPress={() => void privateWorkspace.refetch()} />
          </View>
        ) : null}
        {privateReady && privateWorkspace.data ? (
          <View style={styles.panel}>
            <Text style={styles.panelTitle}>Private workspace ready</Text>
            <Text style={styles.body}>Your private records are fetched from the authenticated workspace only.</Text>
            <Text style={styles.small}>{privateWorkspace.data.notice}</Text>
            <Text style={styles.small}>Uploads: {status.data?.uploadsEnabled ? 'enabled' : 'disabled'} · Email sending: {status.data?.sendingEnabled ? 'enabled' : 'disabled'}</Text>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const fields = [
  ['company', 'Company', 'Example'],
  ['domain', 'Company domain', 'example.com'],
  ['role', 'Role I applied for', 'Software Engineer'],
  ['date', 'Date applied', 'YYYY-MM-DD'],
  ['team', 'Team (optional)', 'Developer Platform'],
  ['product', 'Product (optional)', 'Developer Tools'],
] as const;
function blankJob() {
  const now = new Date();
  const date = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  return { company: '', domain: '', role: '', date, team: '', product: '' };
}
type Recommendation = {
  id: string; name: string; title: string; company: string; score: number; matchReason: string;
};

function PeopleSearch() {
  const [jobs, setJobs] = useState(() => [blankJob()]);
  const [titles, setTitles] = useState('Recruiter, Software Engineer, Engineering Manager');
  const [results, setResults] = useState<Recommendation[] | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const filters = titles.split(',').map(t => t.trim()).filter(Boolean);
  const ready = filters.length > 0 && filters.length <= 5 &&
    jobs.every(job => job.company.trim() && job.domain.trim() && job.role.trim() && job.date.trim());

  function resetResults() {
    setMessage('');
    setResults(null);
  }

  async function search() {
    if (busy || !ready) return;
    setBusy(true);
    resetResults();
    try {
      const data = await customFetch<Recommendation[]>('/api/recruitflow/private/recommendations', {
        method: 'POST', responseType: 'json',
        credentials: Platform.OS === 'web' ? 'include' : undefined,
        body: JSON.stringify({ applications: jobs, titles: filters }),
      });
      setResults(data);
    } catch (error) {
      const data: unknown = error instanceof ApiError ? error.data : null;
      setMessage(data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error : 'Search failed. Check your connection and sign-in.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.panel}>
      <Text style={styles.kicker}>APOLLO PEOPLE SEARCH</Text>
      <Text style={styles.panelTitle}>Who could I reach out to?</Text>
      <Text style={styles.body}>Add up to five active applications. RecruitFlow checks role, team and product terms in each title and gives recent applications a boost.</Text>
      {jobs.map((job, index) => (
        <View key={index} style={styles.job}>
          <Text style={styles.fieldLabel}>Application {index + 1}</Text>
          {fields.map(([field, label, placeholder]) => (
            <View key={field} style={styles.field}>
              <Text style={styles.small}>{label}</Text>
              <TextInput accessibilityLabel={label + ' ' + (index + 1)} editable={!busy}
                value={job[field]} placeholder={placeholder} placeholderTextColor={colors.light.mutedForeground}
                autoCapitalize="none" autoCorrect={false} maxLength={field === 'domain' ? 253 : 100}
                style={styles.input} onChangeText={value => {
                  resetResults();
                  setJobs(current => current.map((item, i) => i === index ? { ...item, [field]: value } : item));
                }} />
            </View>
          ))}
          {jobs.length > 1 ? <ActionButton secondary disabled={busy} label="Remove application"
            onPress={() => { resetResults(); setJobs(jobs.filter((_, i) => i !== index)); }} /> : null}
        </View>
      ))}
      {jobs.length < 5 ? <ActionButton secondary disabled={busy} label="Add another application"
        onPress={() => { resetResults(); setJobs([...jobs, blankJob()]); }} /> : null}
      <Text style={styles.fieldLabel}>Who do you want to meet?</Text>
      <Text style={styles.small}>Enter up to five job titles separated by commas.</Text>
      <TextInput accessibilityLabel="Search titles" editable={!busy} style={styles.input} value={titles}
        onChangeText={value => { resetResults(); setTitles(value); }} />
      <Text style={styles.small}>Each search sends only company domains and search titles to Apollo. Your plan must include People Search. RecruitFlow keeps these results on this screen and sends no messages.</Text>
      <ActionButton label={busy ? 'Searching…' : 'Recommend people'} disabled={busy || !ready} onPress={() => void search()} />
      {message ? <Text accessibilityRole="alert" style={styles.error}>{message}</Text> : null}
      {results?.length === 0 ? <Text style={styles.body}>No current matches. Check that the employer name matches Apollo or try broader job titles.</Text> : null}
      {results?.length ? <Text style={styles.small}>Apollo may hide part of a name. Check each person’s current role before reaching out.</Text> : null}
      {results?.map(person => (
        <View key={person.id} style={styles.job}>
          <Text style={styles.panelTitle}>{person.name}</Text>
          <Text style={styles.body}>{person.title} · {person.company}</Text>
          <Text style={styles.small}>{person.matchReason}</Text>
          <Text selectable style={styles.small}>Apollo ID · {person.id}</Text>
        </View>
      ))}
      {results ? <ActionButton secondary label="Clear applications and results" onPress={() => {
        resetResults(); setJobs([blankJob()]); setTitles('');
      }} /> : null}
    </View>
  );
}

function AuthScreen() {
  const { signIn, fetchStatus: signInFetchStatus } = useSignIn();
  const { signUp, fetchStatus: signUpFetchStatus } = useSignUp();
  const { startSSOFlow } = useSSO();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<'sign-in' | 'sign-up'>('sign-in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const [verification, setVerification] = useState(false);
  const [oauthBusy, setOauthBusy] = useState(false);
  const busy = signInFetchStatus === 'fetching' || signUpFetchStatus === 'fetching' || oauthBusy;

  const finalize = (session: any, decorateUrl: (url: string) => string) => {
    if (session?.currentTask) {
      setMessage('Your account needs one more step. Complete it in Clerk and return here.');
      return;
    }
    router.replace(decorateUrl('/(tabs)') as never);
  };

  const submit = async () => {
    setMessage('');
    try {
      if (mode === 'sign-up') {
        const result = await signUp.password({ emailAddress: email.trim(), password });
        if (result.error) {
          setMessage(result.error.message || 'Could not create your account.');
          return;
        }
        await signUp.verifications.sendEmailCode();
        setVerification(true);
        return;
      }
      const result = await signIn.password({ emailAddress: email.trim(), password });
      if (result.error) {
        setMessage(result.error.message || 'Email or password could not be verified.');
        return;
      }
      if (signIn.status === 'complete') {
        await signIn.finalize({ navigate: ({ session, decorateUrl }) => finalize(session, decorateUrl) });
      } else {
        setMessage('This account needs an additional verification step. Use the verification prompt from your identity provider.');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Authentication could not be completed.');
    }
  };

  const verify = async () => {
    setMessage('');
    try {
      await signUp.verifications.verifyEmailCode({ code: code.trim() });
      if (signUp.status === 'complete') {
        await signUp.finalize({ navigate: ({ session, decorateUrl }) => finalize(session, decorateUrl) });
      } else {
        setMessage('The email is verified, but the account has another required step.');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'That verification code did not work.');
    }
  };

  const google = async () => {
    setMessage('');
    setOauthBusy(true);
    try {
      const result = await startSSOFlow({
        strategy: 'oauth_google',
        redirectUrl: AuthSession.makeRedirectUri(),
      });
      if (result.createdSessionId) {
        await result.setActive?.({
          session: result.createdSessionId,
          navigate: ({ session, decorateUrl }) => finalize(session, decorateUrl),
        });
      } else {
        setMessage('Google sign-in needs another account detail before it can finish.');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Google sign-in could not be completed.');
    } finally {
      setOauthBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <KeyboardAwareScrollViewCompat
        style={styles.authScroll}
        contentContainerStyle={[styles.authContent, { paddingTop: (Platform.OS === 'web' ? Math.max(insets.top, 67) : insets.top) + 16, paddingBottom: Math.max(insets.bottom, Platform.OS === 'web' ? 34 : 20) + 28 }]}
        keyboardShouldPersistTaps="handled"
      >
        <Pressable accessibilityRole="button" testID="auth-back" onPress={() => router.back()} style={styles.back}>
          <Feather name="arrow-left" size={17} color={colors.light.primary} accessible={false} aria-hidden />
          <Text style={styles.backText}>Back to RecruitFlow</Text>
        </Pressable>
        <View style={styles.authMark} accessibilityRole="image" accessibilityLabel="RecruitFlow"><Feather name="chevrons-right" size={29} color={colors.light.lime} accessible={false} aria-hidden /></View>
        <Text style={styles.kicker}>PRIVATE, NOT DEMO</Text>
        <PageTitle>{verification ? 'Check your inbox.' : mode === 'sign-in' ? 'Good to have you back.' : 'Make this desk yours.'}</PageTitle>
        <Text style={styles.body}>Private workspaces stay separate from the fictional public demo.</Text>
        <View style={styles.panel}>
          {verification ? (
            <>
              <Text style={styles.panelTitle}>Enter your email code</Text>
              <Text style={styles.small}>We sent a verification code to {email.trim()}.</Text>
              <TextInput accessibilityLabel="Email verification code" testID="auth-code" keyboardType="number-pad" value={code} onChangeText={setCode} placeholder="000000" placeholderTextColor={colors.light.mutedForeground} style={styles.input} />
              {message ? <Text accessibilityRole="alert" style={styles.error}>{message}</Text> : null}
              <ActionButton label={busy ? 'Verifying…' : 'Verify email'} disabled={busy || !code.trim()} onPress={() => void verify()} />
              <Pressable accessibilityRole="button" testID="auth-resend-code" onPress={() => { void signUp.verifications.sendEmailCode(); }} style={styles.textButton}><Text style={styles.textButtonText}>Send a new code</Text></Pressable>
            </>
          ) : (
            <>
              <Text style={styles.fieldLabel}>Email address</Text>
              <TextInput accessibilityLabel="Email address" testID="auth-email" autoCapitalize="none" autoComplete="email" keyboardType="email-address" value={email} onChangeText={setEmail} placeholder="you@example.com" placeholderTextColor={colors.light.mutedForeground} style={styles.input} returnKeyType="next" />
              <Text style={styles.fieldLabel}>Password</Text>
              <TextInput accessibilityLabel="Password" testID="auth-password" value={password} onChangeText={setPassword} placeholder="At least 8 characters" placeholderTextColor={colors.light.mutedForeground} secureTextEntry style={styles.input} returnKeyType="done" onSubmitEditing={() => void submit()} />
              {message ? <Text accessibilityRole="alert" style={styles.error}>{message}</Text> : null}
              <ActionButton label={busy ? 'Please wait…' : mode === 'sign-in' ? 'Sign in' : 'Create account'} disabled={busy || !email.trim() || !password} onPress={() => void submit()} />
              <View style={styles.divider}><View style={styles.rule} /><Text style={styles.small}>OR</Text><View style={styles.rule} /></View>
              <ActionButton label={oauthBusy ? 'Opening Google…' : 'Continue with Google'} secondary disabled={busy} onPress={() => void google()} />
              <Pressable accessibilityRole="button" testID="auth-toggle-mode" onPress={() => { setMode(mode === 'sign-in' ? 'sign-up' : 'sign-in'); setMessage(''); }} style={styles.textButton}>
                <Text style={styles.textButtonText}>{mode === 'sign-in' ? 'New here? Create an account' : 'Already have an account? Sign in'}</Text>
              </Pressable>
              {mode === 'sign-up' ? <View nativeID="clerk-captcha" /> : null}
            </>
          )}
        </View>
        <Text style={styles.small}>Private uploads remain locked until runtime and migration review.</Text>
      </KeyboardAwareScrollViewCompat>
    </View>
  );
}

function ActionButton({ label, onPress, secondary = false, disabled = false }: { label: string; onPress: () => void; secondary?: boolean; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, secondary ? styles.buttonSecondary : styles.buttonPrimary, disabled && styles.buttonDisabled, pressed && !disabled && styles.pressed]}
    >
      <Text style={[styles.buttonText, secondary && styles.secondaryText]}>{label}</Text>
    </Pressable>
  );
}

function LoadingState({ label }: { label: string }) {
  return <View style={styles.loading}><ActivityIndicator color={colors.light.primary} /><Text style={styles.small}>{label}</Text></View>;
}

export default function PrivatePage() {
  const router = useRouter();
  if (process.env.EXPO_PUBLIC_RECRUITFLOW_PRIVATE_ENABLED !== 'true') {
    return <View style={styles.root}><View style={styles.panel}>
      <Feather name="lock" size={24} color={colors.light.pine} />
      <PageTitle>Private experience is locked.</PageTitle>
      <Text style={styles.body}>This challenge demo accepts fictional choices only. Sign-in, uploads and private records are not available here.</Text>
      <Text style={styles.small}>Want recommendations for your own applications? Follow setup.md in the RecruitFlow repository to connect Apollo in your own copy. You may need a paid plan for People Search.</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Back to fictional demo" onPress={() => router.replace('/')} style={styles.back}>
        <Feather name="arrow-left" size={16} color={colors.light.pine} /><Text style={styles.backText}>Back to fictional demo</Text>
      </Pressable>
    </View></View>;
  }
  if (!clerkEnabled) {
    return (
      <View style={styles.root}>
        <View style={styles.panel}>
          <PageTitle>Private sign-in is not configured.</PageTitle>
          <Text style={styles.body}>Set EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY for this Expo app. The public fictional demo remains available.</Text>
        </View>
      </View>
    );
  }
  return <ClerkLoaded><PrivateGate /></ClerkLoaded>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.light.background },
  header: { minHeight: 60, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: colors.light.border },
  back: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, justifyContent: 'center', paddingHorizontal: 4 },
  backText: { fontFamily: 'Geist_600SemiBold', fontSize: 14, color: colors.light.primary },
  secondary: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 14, backgroundColor: colors.light.secondary },
  secondaryText: { color: colors.light.primary },
  job: { gap: 10, borderTopWidth: 1, borderTopColor: colors.light.border, paddingTop: 16 },
  field: { gap: 4 },
  privateContent: { width: '100%', maxWidth: 740, alignSelf: 'center', padding: 24, gap: 16 },
  authContent: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 24, gap: 14 },
  authScroll: { flex: 1 },
  authMark: { width: 48, height: 48, borderRadius: 16, backgroundColor: colors.light.pine, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  markGlyph: { color: colors.light.lime, fontSize: 22, fontFamily: 'Geist_700Bold', letterSpacing: -5, marginRight: 5 },
  kicker: { color: colors.light.mutedForeground, letterSpacing: 1.5, fontFamily: 'IBMPlexMono_500Medium', fontSize: 10, marginTop: 8 },
  title: { fontFamily: 'InstrumentSerif_400Regular', color: colors.light.foreground, fontSize: 42, lineHeight: 46, marginTop: 2 },
  body: { color: colors.light.mutedForeground, fontFamily: 'Geist_400Regular', fontSize: 15, lineHeight: 22 },
  panel: { backgroundColor: colors.light.panel, padding: 22, borderRadius: 24, borderWidth: 1, borderColor: colors.light.border, gap: 12, marginTop: 8 },
  panelTitle: { fontFamily: 'Geist_600SemiBold', color: colors.light.foreground, fontSize: 17 },
  small: { color: colors.light.mutedForeground, fontFamily: 'Geist_400Regular', fontSize: 12, lineHeight: 18 },
  fieldLabel: { fontFamily: 'Geist_600SemiBold', color: colors.light.foreground, fontSize: 12, marginBottom: -6 },
  input: { borderWidth: 1, borderColor: colors.light.border, backgroundColor: colors.light.background, borderRadius: 13, minHeight: 48, paddingHorizontal: 14, paddingVertical: 12, color: colors.light.foreground, fontFamily: 'Geist_400Regular', fontSize: 15 },
  button: { minHeight: 48, borderRadius: 14, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  buttonPrimary: { backgroundColor: colors.light.pine },
  buttonSecondary: { backgroundColor: colors.light.secondary },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { color: colors.light.primaryForeground, fontFamily: 'Geist_600SemiBold', fontSize: 14 },
  pressed: { opacity: 0.82 },
  textButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  textButtonText: { color: colors.light.primary, fontFamily: 'Geist_600SemiBold', fontSize: 13 },
  divider: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  rule: { flex: 1, height: 1, backgroundColor: colors.light.border },
  error: { color: colors.light.destructive, fontFamily: 'Geist_500Medium', fontSize: 13, lineHeight: 18 },
  statusRow: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: colors.light.border },
  statusLabel: { color: colors.light.foreground, fontFamily: 'Geist_500Medium', fontSize: 13 },
  statusPending: { color: colors.light.mutedForeground, fontFamily: 'IBMPlexMono_500Medium', fontSize: 10, letterSpacing: 0.8 },
  loading: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 10 },
});
