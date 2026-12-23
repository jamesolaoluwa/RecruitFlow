import { Feather } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';
import type { Workspace } from '@workspace/api-client-react';
import colors from '@/constants/colors';

const C = colors.light;
export function CallAccounting({ efficiency }: { efficiency: Workspace['efficiency'] }) {
  const counts = [
    { value: efficiency.modelCalls, label: 'Actual model calls' },
    { value: efficiency.enrichmentCalls, label: 'Actual enrichment calls' },
    { value: efficiency.modelCallsAvoided, label: 'Model calls avoided · scripts' },
    { value: efficiency.enrichmentCallsAvoided, label: 'Lookup candidates avoided' },
  ];
  return (
    <View style={styles.card} testID="call-accounting">
      <View style={styles.heading}><Feather name="cpu" size={18} color={C.pine} /><Text style={styles.title}>Scripts first. Writing only when needed.</Text></View>
      <View style={styles.counts}>{counts.map(count => <View key={count.label} style={styles.count}><Text style={styles.value}>{count.value}</Text><Text style={styles.label}>{count.label}</Text></View>)}</View>
      <Text style={styles.note}>{efficiency.explanation}</Text>
      <Text style={styles.reuse}>Reopening this queue reads saved state: 0 new model calls · 0 new enrichment calls. Demo writing is a deterministic template, not AI.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: C.card, borderColor: C.border, borderWidth: 1, borderRadius: 18, padding: 22, gap: 16 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { flex: 1, color: C.foreground, fontFamily: 'Geist_600SemiBold', fontSize: 15 },
  counts: { flexDirection: 'row', flexWrap: 'wrap', gap: 20 },
  count: { minWidth: 135, flex: 1, gap: 5 },
  value: { color: C.pine, fontFamily: 'InstrumentSerif_400Regular', fontSize: 32 },
  label: { color: C.foreground, fontFamily: 'Geist_500Medium', fontSize: 12 },
  note: { color: C.mutedForeground, fontFamily: 'Geist_400Regular', fontSize: 12, lineHeight: 19 },
  reuse: { color: C.pine, fontFamily: 'Geist_500Medium', fontSize: 12, lineHeight: 19 },
});
