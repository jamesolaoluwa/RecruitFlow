import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { SampleActionInput, Story, Workspace } from '@workspace/api-client-react';
import colors from '@/constants/colors';

const C = colors.light;
function Choice({ label, icon, onPress, disabled, testID }: {
  label: string; icon: React.ComponentProps<typeof Feather>['name']; onPress: () => void; disabled?: boolean; testID?: string;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} testID={testID}
    onPress={onPress} style={[s.choice, disabled && { opacity: 0.55 }]}>
    <Feather name={icon} size={15} color={C.pine} /><Text style={s.choiceText}>{label}</Text>
  </Pressable>;
}
export function SampleProfile({ workspace, onChoice, onDelete, busy }: {
  workspace: Workspace; onChoice: (input: SampleActionInput) => void; onDelete: (story: Story) => void; busy: boolean;
}) {
  return <ScrollView contentContainerStyle={s.content}>
    <Text style={s.kicker}>FICTIONAL PROFILE · NO PRIVATE INPUTS</Text>
    <Text style={s.title}>My profile</Text>
    <View style={s.panel}>
      <Text style={s.heading}>{workspace.profile.name}</Text>
      <Text style={s.body}>{workspace.profile.headline}</Text>
      <Text style={s.body}>{workspace.profile.facts.join('\n\n')}</Text>
    </View>
    <View style={s.panel}>
      <View style={s.line}><Feather name="file-text" color={C.pine} size={19} /><Text style={s.heading}>Resume & LinkedIn PDF</Text></View>
      <Text style={s.body}>{workspace.profile.resumeName}{'\n'}{workspace.profile.linkedinName}</Text>
      <Text style={s.body}>Fictional sample context only. Uploads, imports and private sign-in are disabled in this public demo. Private editing code is kept separate.</Text>
    </View>
    <View style={s.panel}>
      <Text style={s.heading}>Morning preferences</Text>
      <Text style={s.body}>{workspace.profile.runTime} · {workspace.profile.timezone} · maximum {workspace.profile.dailyMax} unique new people per local day.</Text>
      <Text style={s.body}>Settings are saved. No background scheduler is connected; use Run now.</Text>
      <View style={s.actions}>
        {(['morning', 'later'] as const).map(choice => <Choice key={choice} label={choice === 'morning' ? 'Use 7 AM sample' : 'Use 8 AM sample'} icon="clock" disabled={busy}
          onPress={() => onChoice({ action: 'profile', choice, expectedVersion: workspace.profile.version })} />)}
      </View>
    </View>
    <Text style={s.title}>About Me</Text>
    <Text style={s.body}>Choose fictional story versions and permissions. Editing or withdrawing a source locks its existing messages on every device. New sample stories default to private.</Text>
    <View style={s.actions}>
      {(['campus', 'api', 'docs'] as const).map(choice => <Choice key={choice} label={`Add private ${choice} story`} icon="plus" disabled={busy}
        testID={`sample-add-${choice}`} onPress={() => onChoice({ action: 'add_story', choice })} />)}
    </View>
    {workspace.stories.map(story => <View key={story.id} style={s.panel} testID={`sample-story-${story.id}`}>
      <View style={s.line}><Feather name={story.permission === 'private' ? 'lock' : story.permission === 'tone_only' ? 'volume-2' : 'check-circle'} color={C.pine} size={18} />
        <Text style={s.heading}>{story.title}</Text></View>
      <Text style={s.meta}>VERSION {story.version} · {story.permission.replace('_', ' ').toUpperCase()}</Text>
      <Text style={s.body}>{story.body}</Text>
      <Text style={s.meta}>{story.tags.join(' · ')}</Text>
      <View style={s.actions}>
        <Choice label="Use alternate fictional version" icon="edit-2" disabled={busy} testID={`sample-edit-${story.id}`}
          onPress={() => onChoice({ action: 'story', choice: 'alternate', entityId: story.id, expectedVersion: story.version })} />
        <Choice label="Restore original sample version" icon="rotate-ccw" disabled={busy}
          onPress={() => onChoice({ action: 'story', choice: 'original', entityId: story.id, expectedVersion: story.version })} />
        {(['private', 'tone_only', 'mentionable'] as const).map(permission => <Choice key={permission}
          label={permission === 'private' ? 'Keep private' : permission === 'tone_only' ? 'Tone only' : 'Approve for mention'}
          icon={permission === 'private' ? 'lock' : permission === 'tone_only' ? 'volume-2' : 'check-circle'}
          testID={`sample-${permission}-${story.id}`} disabled={busy || story.permission === permission}
          onPress={() => onChoice({ action: 'permission', choice: permission, entityId: story.id, expectedVersion: story.version })} />)}
        <Choice label="Delete sample story" icon="trash-2" disabled={busy} onPress={() => onDelete(story)} />
      </View>
    </View>)}
    <Text style={s.body}>{workspace.storage}. Inactive sessions expire after 24 hours, with a seven-day absolute limit.</Text>
  </ScrollView>;
}
const s = StyleSheet.create({
  content: { padding: 22, paddingBottom: 120, gap: 16 },
  panel: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 20, gap: 13, borderWidth: 1, borderColor: C.border },
  title: { fontFamily: 'InstrumentSerif_400Regular', fontSize: 32, color: C.foreground },
  heading: { fontFamily: 'Geist_600SemiBold', fontSize: 16, color: C.foreground, flexShrink: 1 },
  body: { fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 22, color: C.foreground },
  kicker: { fontFamily: 'IBMPlexMono_500Medium', fontSize: 10, color: C.pine },
  meta: { fontFamily: 'IBMPlexMono_500Medium', fontSize: 11, color: '#486353', lineHeight: 18 },
  line: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { minHeight: 44, maxWidth: '100%', borderRadius: 10, borderWidth: 1, borderColor: C.border, backgroundColor: C.mint, paddingHorizontal: 12, paddingVertical: 10, flexDirection: 'row', gap: 8, alignItems: 'center' },
  choiceText: { fontFamily: 'Geist_500Medium', fontSize: 12, color: C.pine, flexShrink: 1 },
});
