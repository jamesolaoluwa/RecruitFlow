import React, { useEffect } from 'react';
import { Platform } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { InstrumentSerif_400Regular } from '@expo-google-fonts/instrument-serif';
import {
  Geist_400Regular,
  Geist_500Medium,
  Geist_600SemiBold,
  Geist_700Bold,
} from '@expo-google-fonts/geist';
import {
  IBMPlexMono_400Regular,
  IBMPlexMono_500Medium,
} from '@expo-google-fonts/ibm-plex-mono';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { ClerkLoaded, ClerkProvider } from '@clerk/expo';
import { tokenCache } from '@clerk/expo/token-cache';
import { setBaseUrl } from '@workspace/api-client-react';
import { DemoProvider } from '@/providers/DemoProvider';

SplashScreen.preventAutoHideAsync();
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 10_000 } },
});
const domain = process.env.EXPO_PUBLIC_DOMAIN;
// Web calls the same-origin /api proxy so Clerk session cookies remain scoped
// to the browser origin. Native clients need the injected absolute API domain.
if (Platform.OS !== 'web' && domain) setBaseUrl(`https://${domain}`);
const clerkKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;
const clerkProxyUrl = process.env.EXPO_PUBLIC_CLERK_PROXY_URL || undefined;

function RootLayoutNav() {
  return (
    <QueryClientProvider client={queryClient}>
      <DemoProvider>
        <GestureHandlerRootView style={{ flex: 1 }}>
          <KeyboardProvider>
            <Stack screenOptions={{ headerBackTitle: 'Back', headerShown: false }}>
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="private" />
              <Stack.Screen name="+not-found" options={{ title: 'Not found' }} />
            </Stack>
          </KeyboardProvider>
        </GestureHandlerRootView>
      </DemoProvider>
    </QueryClientProvider>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    ...Feather.font,
    InstrumentSerif_400Regular,
    Geist_400Regular,
    Geist_500Medium,
    Geist_600SemiBold,
    Geist_700Bold,
    IBMPlexMono_400Regular,
    IBMPlexMono_500Medium,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) void SplashScreen.hideAsync();
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;
  const content = (
    <SafeAreaProvider>
      <ErrorBoundary>
        <RootLayoutNav />
      </ErrorBoundary>
    </SafeAreaProvider>
  );
  // The fictional demo must not initialize private sign-in or depend on its
  // development limits. Preserve the provider for the separate opt-in private UI.
  if (process.env.EXPO_PUBLIC_RECRUITFLOW_PRIVATE_ENABLED !== 'true' || !clerkKey) return content;
  return (
    <ClerkProvider publishableKey={clerkKey} tokenCache={tokenCache} proxyUrl={clerkProxyUrl}>
      <ClerkLoaded>{content}</ClerkLoaded>
    </ClerkProvider>
  );
}
