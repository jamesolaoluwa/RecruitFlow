import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Clipboard from 'expo-clipboard';
import colors from '@/constants/colors';
import { useDemoWorkspace } from '@/providers/DemoProvider';
import { useDemoActions } from '@/hooks/useDemoActions';
import { SampleProfile } from '@/components/SampleProfile';
import type { SampleActionInput } from '@workspace/api-client-react';
import { CallAccounting } from '@/components/CallAccounting';
import { permittedDraftEdits, type DraftEdit } from '@/lib/workspaceState';
import type {
  Application,
  ApplicationInput,
  ApplicationInputStatus,
  Draft,
  Interest,
  Person,
  Profile,
  Run,
  Story,
  StoryInputPermission,
  Workspace,
} from '@workspace/api-client-react';

type TabName = 'queue' | 'applications' | 'profile' | 'activity';
type FormMode =
  | { kind: 'application'; item?: Application }
  | { kind: 'interest'; item?: Interest }
  | { kind: 'story'; item?: Story };
type PendingDelete = { kind: 'story' | 'application' | 'interest'; id: string; label: string };
type DraftEditField = Exclude<keyof DraftEdit, 'baseVersion'>;
const C = colors.light;
const STATUSES: ApplicationInputStatus[] = ['applied', 'interviewing', 'offer', 'rejected', 'withdrawn'];

function getError(error: unknown) {
  return error instanceof Error ? error.message : 'That change could not be saved. Please try again.';
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'RF';
}

function formatDay(value: string) {
  if (!value) return '—';
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = dateMatch
    ? new Date(Number(dateMatch[1]), Number(dateMatch[2]) - 1, Number(dateMatch[3]))
    : new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function localDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function ShortTime({ value }: { value: string }) {
  const date = new Date(value);
  const content = Number.isNaN(date.getTime())
    ? value
    : date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return <Text style={styles.mono}>{content}</Text>;
}

function BrandMark({ small = false }: { small?: boolean }) {
  return (
    <View style={[styles.brandMark, small && styles.brandMarkSmall]} accessibilityRole="image" accessibilityLabel="RecruitFlow">
      <TinyIcon name="chevrons-right" color={C.pine} size={small ? 23 : 27} />
    </View>
  );
}

function TinyIcon({ name, color = C.pine, size = 17 }: { name: keyof typeof Feather.glyphMap; color?: string; size?: number }) {
  return <Feather name={name} size={size} color={color} accessible={false} aria-hidden importantForAccessibility="no-hide-descendants" />;
}

function IconButton({
  label,
  icon,
  onPress,
  disabled = false,
  testID,
  tint = C.pine,
}: {
  label: string;
  icon: keyof typeof Feather.glyphMap;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
  tint?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [styles.iconButton, disabled && styles.disabled, pressed && !disabled && styles.pressed]}
    >
      <TinyIcon name={icon} color={tint} />
    </Pressable>
  );
}

function Button({
  label,
  onPress,
  secondary = false,
  disabled = false,
  small = false,
  icon,
  testID,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
  small?: boolean;
  icon?: keyof typeof Feather.glyphMap;
  testID?: string;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        styles.button,
        secondary ? styles.buttonSecondary : styles.buttonPrimary,
        small && styles.buttonSmall,
        disabled && styles.disabled,
        pressed && !disabled && styles.pressed,
      ]}
    >
      {icon ? <TinyIcon name={icon} color={secondary ? C.pine : C.primaryForeground} size={15} /> : null}
      <Text style={[styles.buttonText, secondary && styles.buttonTextSecondary, small && styles.buttonTextSmall]}>{label}</Text>
    </Pressable>
  );
}

function Tag({ children, tone = 'neutral' }: { children: string; tone?: 'neutral' | 'mint' | 'amber' | 'rose' }) {
  const toneStyle = tone === 'mint' ? styles.tagMint : tone === 'amber' ? styles.tagAmber : tone === 'rose' ? styles.tagRose : styles.tagNeutral;
  return <View style={[styles.tag, toneStyle]}><Text style={styles.tagText}>{children}</Text></View>;
}

function Panel({ children, style }: { children: React.ReactNode; style?: object }) {
  return <View style={[styles.panel, style]}>{children}</View>;
}

function SectionHeading({ eyebrow, title, detail }: { eyebrow?: string; title: string; detail?: string }) {
  return (
    <View style={styles.sectionHeading}>
      {eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
      <Text style={styles.sectionTitle}>{title}</Text>
      {detail ? <Text style={styles.bodySmall}>{detail}</Text> : null}
    </View>
  );
}

function AppHeader({
  tab,
  onPrivate,
  onRefresh,
  runNow,
  disabled,
  daily,
  insetsTop,
}: {
  tab: TabName;
  onPrivate: () => void;
  onRefresh: () => void;
  runNow: () => void;
  disabled: boolean;
  daily: Workspace['daily'] | undefined;
  insetsTop: number;
}) {
  const title = tab === 'queue' ? 'Morning desk' : tab === 'applications' ? 'Your landscape' : tab === 'profile' ? 'My profile' : 'How it works';
  return (
    <View style={[styles.mobileHeader, { paddingTop: Platform.OS === 'web' ? Math.max(insetsTop, 67) : insetsTop + 10 }]}>
      <View style={styles.headerBrandLine}>
        <BrandMark small />
        <View style={styles.headerBrandWords}>
          <Text style={styles.brandName}>RecruitFlow</Text>
          <Text style={styles.brandSub}>{title}</Text>
        </View>
        <View style={styles.headerRight}>
          <IconButton label="Refresh demo workspace" icon="refresh-cw" onPress={onRefresh} testID="refresh-workspace" />
          <Pressable accessibilityRole="button" accessibilityLabel="Open private workspace" testID="open-private-workspace" onPress={onPrivate} style={styles.headerAvatar}>
            <TinyIcon name="lock" color={C.lime} size={15} />
          </Pressable>
        </View>
      </View>
      <View style={styles.headerRunLine}>
        <Text style={styles.headerNotice}>FICTIONAL DEMO · NO OUTREACH SENT</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={daily ? `${daily.remaining} / ${daily.maximum} left · Run now` : 'Run now'} testID="run-now-mobile" onPress={runNow} disabled={disabled} style={({ pressed }) => [styles.runPill, disabled && styles.disabled, pressed && !disabled && styles.pressed]}>
          <Text style={styles.runPillText}>{daily ? `${daily.remaining} / ${daily.maximum} left` : 'Run now'}</Text>
          <TinyIcon name="play" size={14} />
        </Pressable>
      </View>
    </View>
  );
}

const NAV_ITEMS: { id: TabName; label: string; icon: keyof typeof Feather.glyphMap }[] = [
  { id: 'queue', label: 'Morning queue', icon: 'inbox' },
  { id: 'applications', label: 'Applications & interests', icon: 'briefcase' },
  { id: 'profile', label: 'My profile', icon: 'user' },
  { id: 'activity', label: 'How it works', icon: 'git-branch' },
];

function SideRail({
  tab,
  setTab,
  onPrivate,
  onRunNow,
  disabled,
  daily,
  topInset,
}: {
  tab: TabName;
  setTab: (tab: TabName) => void;
  onPrivate: () => void;
  onRunNow: () => void;
  disabled: boolean;
  daily: Workspace['daily'] | undefined;
  topInset: number;
}) {
  return (
    <View style={[styles.rail, { paddingTop: Platform.OS === 'web' ? Math.max(topInset, 67) : 30 }]}>
      <View style={styles.railBrand}>
        <BrandMark />
        <View>
          <Text style={styles.railName}>RecruitFlow</Text>
          <Text style={styles.railSub}>PERSONAL OUTREACH DESK</Text>
        </View>
      </View>
      <Text style={styles.railLabel}>WORKSPACE</Text>
      <View style={styles.railNav}>
        {NAV_ITEMS.map((item) => {
          const active = tab === item.id;
          return (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              aria-pressed={active}
              testID={`nav-${item.id}`}
              onPress={() => setTab(item.id)}
              style={({ pressed }) => [styles.railNavItem, active && styles.railNavActive, pressed && styles.railPressed]}
            >
              <TinyIcon name={item.icon} color={active ? C.pine : '#A8B9AE'} size={17} />
              <Text style={[styles.railNavText, active && styles.railNavTextActive]}>{item.label}</Text>
              {active ? <View style={styles.railActiveBar} /> : null}
            </Pressable>
          );
        })}
      </View>
      <View style={styles.railSpacer} />
      <View style={styles.railRunCard}>
        <Text style={styles.railLabelLight}>TODAY’S ROOM</Text>
        <Text style={styles.railRemaining}>{daily ? daily.remaining : '—'}<Text style={styles.railOutOf}> / {daily?.maximum ?? 10}</Text></Text>
        <Text style={styles.railDescription}>new people left today</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Run now"
          testID="run-now-desktop"
          disabled={disabled}
          onPress={onRunNow}
          style={({ pressed }) => [styles.railRunButton, disabled && styles.disabled, pressed && !disabled && styles.railPressed]}
        >
          <Text style={styles.railRunButtonText}>Run now</Text>
          <TinyIcon name="play" size={14} />
        </Pressable>
      </View>
      <Pressable accessibilityRole="button" testID="open-private-from-rail" onPress={onPrivate} style={({ pressed }) => [styles.railPrivate, pressed && styles.railPressed]}>
        <TinyIcon name="lock" color="#B8D84A" size={15} />
        <Text style={styles.railPrivateText}>Private workspace</Text>
      </Pressable>
      <Text style={styles.railFooter}>FICTIONAL PEOPLE ONLY</Text>
    </View>
  );
}

function BottomTabs({ tab, setTab, insetsBottom }: { tab: TabName; setTab: (tab: TabName) => void; insetsBottom: number }) {
  return (
    <View style={[styles.bottomNav, { height: Platform.OS === 'web' ? 84 : 62 + insetsBottom, paddingBottom: Platform.OS === 'web' ? 0 : insetsBottom }]}>
      {NAV_ITEMS.map((item) => {
        const active = tab === item.id;
        return (
          <Pressable
            key={item.id}
            accessibilityRole="button"
            aria-pressed={active}
            testID={`bottom-tab-${item.id}`}
            onPress={() => setTab(item.id)}
            style={({ pressed }) => [styles.bottomNavItem, pressed && styles.pressed]}
          >
            <TinyIcon name={item.icon} color={active ? C.lime : '#BAC8C0'} size={18} />
            <Text numberOfLines={1} style={[styles.bottomNavText, active && styles.bottomNavTextActive]}>{item.label === 'Applications & interests' ? 'Applied' : item === NAV_ITEMS[2] ? 'Profile' : item.id === 'activity' ? 'Process' : 'Queue'}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function LoadingSkeleton() {
  return (
    <View style={styles.loadingWrap} accessibilityLabel="Loading demo workspace">
      <View style={styles.skeletonTitle} />
      <View style={styles.skeletonLine} />
      <View style={styles.skeletonRow}>
        <View style={styles.skeletonCard} />
        <View style={styles.skeletonCard} />
      </View>
      <Text style={styles.bodySmall}>Setting the desk for this morning…</Text>
    </View>
  );
}

function EmptyPanel({ title, description, action, buttonLabel }: { title: string; description: string; action?: () => void; buttonLabel?: string }) {
  return (
    <Panel style={styles.emptyPanel}>
      <View style={styles.emptyGlyph}><TinyIcon name="inbox" color={C.pine} size={20} /></View>
      <Text style={styles.panelTitle}>{title}</Text>
      <Text style={styles.bodySmall}>{description}</Text>
      {action && buttonLabel ? <Button label={buttonLabel} onPress={action} icon="arrow-up-right" /> : null}
    </Panel>
  );
}

function PersonAvatar({ person, size = 42 }: { person: Person; size?: number }) {
  const palette = [C.mint, '#F2E4D8', '#E6EDF0', '#EFE6F3', '#F1EECF'];
  const tint = palette[(person.name.charCodeAt(0) + person.name.length) % palette.length];
  return (
    <View accessibilityLabel={`${person.name} initials`} style={[styles.avatar, { width: size, height: size, borderRadius: size / 3.3, backgroundColor: tint }]}>
      <Text style={[styles.avatarText, { fontSize: size * 0.31 }]}>{person.initials || initials(person.name)}</Text>
    </View>
  );
}

function PersonRow({
  person,
  draft,
  selected,
  onPress,
}: {
  person: Person;
  draft?: Draft;
  selected: boolean;
  onPress: () => void;
}) {
  const held = person.identityStatus === 'held';
  return (
    <Pressable
      accessibilityRole="button"
      aria-pressed={selected}
      testID={`person-row-${person.id}`}
      onPress={onPress}
      style={({ pressed }) => [styles.personRow, selected && styles.personRowSelected, pressed && styles.rowPressed]}
    >
      <PersonAvatar person={person} />
      <View style={styles.personTextCol}>
        <View style={styles.personTitleLine}>
          <Text numberOfLines={1} style={styles.personName}>{person.name}</Text>
          {held ? <Tag tone="amber">HOLD</Tag> : draft?.status === 'invalidated' ? <Tag tone="rose">SOURCE CHANGED</Tag> : null}
        </View>
        <Text numberOfLines={1} style={styles.personMeta}>{person.title} · {person.company}</Text>
        <View style={styles.personBottomLine}>
          <Text numberOfLines={1} style={styles.personSkill}>{person.skill}</Text>
          <View style={styles.channelMarks}>
            {person.email ? <TinyIcon name="mail" color={C.mutedForeground} size={12} /> : null}
            {person.linkedinUrl ? <TinyIcon name="linkedin" color={C.mutedForeground} size={12} /> : null}
          </View>
        </View>
      </View>
      {selected ? <View style={styles.selectedChevron}><TinyIcon name="chevron-right" size={17} /></View> : null}
    </Pressable>
  );
}

function QueueList({
  people,
  drafts,
  selectedId,
  onSelect,
  query,
  onQuery,
  onRun,
  runDisabled,
  daily,
}: {
  people: Person[];
  drafts: Draft[];
  selectedId: string;
  onSelect: (id: string) => void;
  query: string;
  onQuery: (value: string) => void;
  onRun: () => void;
  runDisabled: boolean;
  daily?: Workspace['daily'];
}) {
  const filtered = people.filter((person) => `${person.name} ${person.company} ${person.title} ${person.skill}`.toLowerCase().includes(query.toLowerCase()));
  const draftMap = new Map(drafts.map((draft) => [draft.personId, draft]));
  const readyCount = drafts.filter((draft) => draft.status === 'ready').length;
  return (
    <View style={styles.queueListCard}>
      <View style={styles.queueListHead}>
        <View>
          <Text style={styles.eyebrow}>A QUIETER KIND OF PIPELINE</Text>
          <Text style={styles.listTitle}>Your people</Text>
          <Text style={styles.bodySmall}>{readyCount} channel messages ready · {daily?.count ?? 0} selected people today</Text>
        </View>
        <View style={styles.listCount} accessibilityLabel={`${people.length} listed identities, including excluded people`}><Text style={styles.listCountText}>{people.length.toString().padStart(2, '0')}</Text></View>
      </View>
      <View style={styles.searchBox}>
        <TinyIcon name="search" color={C.mutedForeground} size={16} />
        <TextInput
          accessibilityLabel="Filter people"
          testID="filter-people"
          placeholder="Filter people, roles, skills"
          placeholderTextColor={C.mutedForeground}
          value={query}
          onChangeText={onQuery}
          style={styles.searchInput}
          returnKeyType="search"
          clearButtonMode="while-editing"
        />
        {query ? <IconButton label="Clear filter" icon="x" onPress={() => onQuery('')} /> : null}
      </View>
      <ScrollView testID="queue-people-scroll" style={styles.peopleScroll} contentContainerStyle={styles.peopleContent} keyboardShouldPersistTaps="handled">
        {filtered.length ? filtered.map((person) => (
          <PersonRow
            key={person.id}
            person={person}
            draft={draftMap.get(person.id)}
            selected={selectedId === person.id}
            onPress={() => onSelect(person.id)}
          />
        )) : (
          <View style={styles.listEmpty}>
            <TinyIcon name="search" color={C.mutedForeground} size={20} />
            <Text style={styles.bodySmall}>Nothing matches that filter.</Text>
          </View>
        )}
      </ScrollView>
      <View style={styles.listFoot}>
        <View style={styles.liveDot} />
        <Text style={styles.listFootText}>DEMO QUEUE · {daily?.remaining ?? 0} DAILY SPOTS LEFT</Text>
        <Pressable accessibilityRole="button" testID="queue-run-now" onPress={onRun} disabled={runDisabled} style={styles.listRunAction}>
          <Text style={[styles.listRunText, runDisabled && styles.listRunMuted]}>Run now</Text>
        </Pressable>
      </View>
    </View>
  );
}

function SourceProvenance({ draft, story, onRemove }: { draft: Draft; story?: Story; onRemove?: () => void }) {
  return (
    <View style={styles.provenance}>
      <View style={styles.provenanceTop}>
        <View style={styles.sourceIcon}><TinyIcon name="book-open" color={C.pine} size={14} /></View>
        <View style={styles.provenanceText}>
          <Text style={styles.provenanceLabel}>SOURCE USED IN THIS DRAFT</Text>
          <Text style={styles.provenanceTitle}>{story?.title ?? 'Source no longer available'}</Text>
        </View>
      </View>
      <Text style={styles.provenanceFact}>“{draft.selectedFact}”</Text>
      <View style={styles.provenanceBottom}>
        <Text style={styles.sourceVersion}>Story v{draft.storyVersion}{story ? ` · ${story.permission.replace('_', ' ')}` : ''}</Text>
        {story?.tags?.length ? <Text numberOfLines={1} style={styles.sourceTags}>{story.tags.join('  ·  ')}</Text> : null}
      </View>
      {draft.reason ? <Text style={styles.provenanceReason}>{draft.reason}</Text> : null}
      {onRemove ? <Button label="Delete source story" onPress={onRemove} secondary icon="trash-2" small /> : null}
    </View>
  );
}

function HeldIdentity({ person, onResolve, busy, sampleOnly }: { person: Person; onResolve: (confirmed: boolean) => void; busy: boolean; sampleOnly: boolean }) {
  return (
    <View style={styles.heldPanel}>
      <View style={styles.heldTop}>
        <View style={styles.heldIcon}><TinyIcon name="alert-triangle" color="#8B631C" size={17} /></View>
        <View style={styles.heldText}>
          <Text style={styles.heldTitle}>Identity needs your eyes</Text>
          <Text style={styles.bodySmall}>We found a mismatch in the available public sources. Nothing is counted or contacted while this is held.</Text>
        </View>
      </View>
      {person.sources.map((source, index) => (
        <View key={`${source.label}-${index}`} style={styles.sourceCompare}>
          <View style={styles.sourceCompareTop}>
            <Text style={styles.sourceLabel}>{source.label}</Text>
            <Text style={styles.sourceDate}>{formatDay(source.observedAt)}</Text>
          </View>
          <Text style={styles.sourceEmployer}>{source.employer}</Text>
          <Text style={styles.bodySmall}>{source.detail}</Text>
        </View>
      ))}
      <View style={styles.heldActions}>
        <Button label={sampleOnly ? 'Conflicting sample stays held' : 'Confirm this person'} onPress={() => onResolve(true)} disabled={busy || sampleOnly} small />
        <Button label="Keep on hold" onPress={() => onResolve(false)} disabled={busy} secondary small />
      </View>
    </View>
  );
}

function ChannelSummary({ person }: { person: Person }) {
  return (
    <View style={styles.channelSummary}>
      <View style={styles.channelSummaryLeft}>
        <Text style={styles.channelSummaryTitle}>Reachable channels</Text>
        <Text style={styles.channelSummaryDetail}>
          {person.emailStatus === 'bounced' ? `Sample email bounced. ${person.linkedinUrl ? 'LinkedIn remains available.' : 'No other reachable channel.'}` : person.email && person.linkedinUrl ? 'Email and LinkedIn are available as separate messages.' : person.email ? 'Verified email only. No LinkedIn profile was found.' : person.linkedinUrl ? 'LinkedIn only. No verified email was found.' : 'No verified channels are available.'}
        </Text>
      </View>
      <View style={styles.channelPills}>
        {person.email && person.emailStatus !== 'bounced' ? <Tag tone="mint">EMAIL</Tag> : null}
        {person.linkedinUrl ? <Tag>LINKEDIN</Tag> : null}
      </View>
    </View>
  );
}

function Composer({
  person,
  draft,
  stories,
  wide,
  onBack,
  draftEdit,
  onEdit,
  onSaveDraft,
  onCopyDraft,
  onDiscardDraft,
  onAction,
  onResolve,
  onRemoveSource,
  recipient,
  setRecipient,
  busy,
  actionMessage,
  error,
  onClearMessage,
  personDrafts,
  onSelectChannel,
  sampleOnly,
  onSample,
}: {
  person: Person;
  draft?: Draft;
  stories: Story[];
  wide: boolean;
  onBack: () => void;
  draftEdit?: DraftEdit;
  onEdit: (id: string, field: DraftEditField, value: string, draft: Draft) => void;
  onSaveDraft: (draft: Draft) => void;
  onCopyDraft: (draft: Draft) => void;
  onDiscardDraft: (id: string) => void;
  onAction: (draft: Draft, action: string, recipient?: string, storyId?: string) => void;
  onResolve: (confirmed: boolean) => void;
  onRemoveSource: (story: Story) => void;
  recipient: string;
  setRecipient: (value: string) => void;
  busy: boolean;
  actionMessage: string;
  error: string;
  onClearMessage: () => void;
  personDrafts: Draft[];
  onSelectChannel: (channel: Draft['channel']) => void;
  sampleOnly: boolean;
  onSample: (input: SampleActionInput) => void;
}) {
  const story = stories.find((entry) => entry.id === draft?.storyId);
  const mentionableStories = stories.filter((entry) => entry.permission === 'mentionable');
  const [replacement, setReplacement] = useState(mentionableStories[0]?.id ?? '');
  const [replacing, setReplacing] = useState(false);
  const emailOpen = draft?.channel === 'email';
  const body = draft ? draftEdit?.body ?? draft.body : '';
  const subject = draft ? draftEdit?.emailSubject ?? draft.emailSubject : '';
  const emailBody = draft ? draftEdit?.emailBody ?? draft.emailBody : '';
  const invalid = draft?.status === 'invalidated';
  const editConflict = !!draft && !!draftEdit && draftEdit.baseVersion !== draft.version;
  const opened = draft?.contactState === 'opened';
  const sent = draft?.contactState === 'confirmed_sent';
  const emailSent = draft?.emailState === 'sent';

  return (
    <View style={styles.composerCard}>
      <KeyboardAwareScrollViewCompat
        style={styles.composerScroll}
        contentContainerStyle={styles.composerContent}
        keyboardShouldPersistTaps="handled"
      >
        {!wide ? (
          <Pressable accessibilityRole="button" testID="queue-detail-back" onPress={onBack} style={styles.detailBack}>
            <TinyIcon name="arrow-left" size={15} />
            <Text style={styles.detailBackText}>Back to people</Text>
          </Pressable>
        ) : null}
        <View style={styles.composerHeader}>
          <PersonAvatar person={person} size={52} />
          <View style={styles.composerPerson}>
            <Text style={styles.eyebrow}>DRAFT REVIEW · {person.company.toUpperCase()}</Text>
            <Text style={styles.composerName}>{person.name}</Text>
            <Text style={styles.personMeta}>{person.title} · {person.team}</Text>
          </View>
          <View style={styles.matchBadge}><Text style={styles.matchValue}>{person.score}</Text><Text style={styles.matchLabel}>MATCH</Text></View>
        </View>
        <View style={styles.roleContext}>
          <View style={styles.contextTop}><TinyIcon name="target" size={14} color={C.pine} /><Text style={styles.contextLabel}>WHY THIS PERSON</Text></View>
          <Text style={styles.contextBody}>{person.matchReason}</Text>
          <View style={styles.contextSkill}><Text style={styles.contextSkillText}>EXPERIENCE FIT</Text><Text style={styles.contextSkillValue}>{person.skill}</Text></View>
        </View>
        <ChannelSummary person={person} />
        <View style={styles.composerActionRow}>
          {personDrafts.map(message => <Button key={message.id}
            label={`${message.channel === 'linkedin' ? 'LinkedIn note' : 'Email message'} · v${message.version}`}
            testID={`select-channel-${message.channel}`} secondary={draft?.id !== message.id}
            icon={message.channel === 'linkedin' ? 'linkedin' : 'mail'} small
            onPress={() => onSelectChannel(message.channel)} />)}
        </View>
        {person.identityStatus === 'held' ? <HeldIdentity person={person} onResolve={onResolve} busy={busy} sampleOnly={sampleOnly} /> : null}
        {draft ? (
          <>
            <View style={styles.draftHead}>
              <View style={styles.draftHeadLeft}>
                <Text style={styles.sectionTitleSmall}>A note to start with</Text>
                <Text style={styles.bodySmall}>{sampleOnly ? 'Fictional wording choices only. Nothing is sent.' : 'Editable. Nothing is sent from here.'}</Text>
              </View>
              <Tag tone={invalid ? 'rose' : 'mint'}>{invalid ? 'SOURCE INVALIDATED' : `VERSION ${draft.version}`}</Tag>
            </View>
            {invalid ? (
              <View style={styles.invalidPanel}>
                <TinyIcon name="alert-circle" color={C.destructive} />
                <Text style={styles.bodySmall}>A source story changed or was withdrawn. This message is locked until you choose an approved mentionable source and regenerate it.</Text>
              </View>
            ) : null}
            {editConflict && !invalid ? (
              <View style={styles.invalidPanel} testID="draft-conflict">
                <TinyIcon name="alert-triangle" color={C.destructive} />
                <Text style={styles.bodySmall}>This draft changed on another device. Your local edits are preserved, but saving, copying, and outreach are blocked. Review the latest version before replacing anything.</Text>
                <Button label="Discard local edits and load latest" secondary small onPress={() => onDiscardDraft(draft.id)} />
              </View>
            ) : null}
            <SourceProvenance draft={draft} story={story} onRemove={story ? () => onRemoveSource(story) : undefined} />
            {!invalid && !replacing ? <Button label="Change source story" secondary small icon="repeat" onPress={() => setReplacing(true)} /> : null}
            {invalid || replacing ? (
              <View style={styles.replaceRow}>
                <Text style={styles.fieldLabel}>Replace with an approved source</Text>
                <View style={styles.selectWrap}>
                  <TextInput
                    accessibilityLabel="Replacement source story ID"
                    testID="replacement-story"
                    editable={!sampleOnly}
                    value={replacement}
                    onChangeText={setReplacement}
                    placeholder={mentionableStories.length ? 'Select a source story' : 'No mentionable stories yet'}
                    placeholderTextColor={C.mutedForeground}
                    style={styles.input}
                  />
                </View>
                {mentionableStories.map((entry) => (
                  <Pressable key={entry.id} accessibilityRole="button" onPress={() => setReplacement(entry.id)} style={({ pressed }) => [styles.storyChoice, replacement === entry.id && styles.storyChoiceSelected, pressed && styles.pressed]}>
                    <View style={[styles.choiceDot, replacement === entry.id && styles.choiceDotSelected]} />
                    <View style={styles.choiceCopy}><Text style={styles.choiceTitle}>{entry.title}</Text><Text style={styles.bodySmall}>{entry.tags.join(' · ')}</Text></View>
                  </Pressable>
                ))}
                <Button label="Regenerate from selected story" disabled={busy || !replacement || !mentionableStories.some((entry) => entry.id === replacement)} onPress={() => { onAction(draft, 'regenerate', undefined, replacement); setReplacing(false); }} icon="refresh-cw" />
                {!invalid ? <Button label="Keep current source" secondary small onPress={() => setReplacing(false)} /> : null}
              </View>
            ) : !emailOpen ? (
              <>
                <Text style={styles.fieldLabel}>{person.linkedinUrl ? 'LINKEDIN NOTE' : 'OUTREACH NOTE · EMAIL ONLY'}</Text>
                <TextInput
                    accessibilityLabel={person.linkedinUrl ? 'Editable LinkedIn note' : 'Editable email-only outreach note'}
                  testID="draft-linkedin-body"
                  editable={!sampleOnly}
                  multiline
                  textAlignVertical="top"
                  value={body}
                  onChangeText={(value) => onEdit(draft.id, 'body', value, draft)}
                  style={[styles.textArea, styles.linkedinEditor]}
                  placeholder="A thoughtful first note…"
                  placeholderTextColor={C.mutedForeground}
                  maxLength={2000}
                />
                <View style={styles.composerActionRow}>
                  <Text style={styles.characterCount}>{body.length} / 2,000</Text>
                  {sampleOnly ? <Button label="Use alternate sample wording" testID="sample-wording" disabled={busy} onPress={() => onSample({ action: 'wording', choice: 'alternate', entityId: draft.id, expectedVersion: draft.version })} icon="edit-2" small />
                    : <Button label="Save edits" disabled={busy || body.trim() === ''} onPress={() => onSaveDraft(draft)} icon="save" small />}
                  <Button label="Copy note" secondary disabled={busy || editConflict} onPress={() => onCopyDraft(draft)} icon="copy" small testID="copy-linkedin-note" />
                </View>
              </>
            ) : null}
            {draft.status === 'ready' && draft.channel === 'linkedin' && person.linkedinUrl ? (
              <View style={styles.linkedinCard}>
                <View style={styles.linkedinCardTop}>
                  <View style={styles.linkedinBadge}><TinyIcon name="linkedin" size={17} color={C.pine} /></View>
                  <View style={styles.linkedinCopy}>
                    <Text style={styles.linkedinTitle}>LinkedIn · manual only</Text>
                    <Text style={styles.bodySmall}>This demo action records an opened state. It never opens a real profile or sends a note.</Text>
                  </View>
                </View>
                {opened && !sent ? (
                  <View style={styles.openedState}>
                    <View style={styles.openedDot} />
                    <Text style={styles.openedText}>Profile marked opened in the demo</Text>
                  </View>
                ) : null}
                {sent ? (
                  <View style={styles.sentState}><TinyIcon name="check-circle" color="#2A775A" /><Text style={styles.sentText}>You confirmed that a note was sent. This confirmation is separate from profile-opened state.</Text></View>
                ) : (
                  <View style={styles.composerActionRow}>
                    <Button label={opened ? 'Confirm I sent a note' : 'Mark profile opened · demo'} onPress={() => onAction(draft, opened ? 'confirm_sent' : 'open_linkedin')} disabled={busy} icon={opened ? 'check' : 'external-link'} small />
                    {opened ? <Button label="Undo opened" onPress={() => onAction(draft, 'undo_open')} disabled={busy} secondary small icon="rotate-ccw" /> : null}
                  </View>
                )}
              </View>
            ) : null}
            {draft.status === 'ready' && draft.channel === 'email' && person.email ? (
              <View style={styles.emailCard}>
                <View testID="email-review-toggle" style={styles.emailHeader}>
                  <View style={styles.emailHeaderIcon}><TinyIcon name="mail" color={C.pine} size={15} /></View>
                  <View style={styles.emailHeaderCopy}>
                    <Text style={styles.emailTitle}>Review an email</Text>
                    <Text style={styles.bodySmall}>{person.emailStatus === 'bounced' ? 'Sample email bounced · LinkedIn is not disabled' : emailSent ? 'Provider-confirmed delivery' : 'Sample wording · no sender connected · not sent'}</Text>
                  </View>
                  <TinyIcon name={emailOpen ? 'chevron-up' : 'chevron-down'} color={C.pine} size={16} />
                </View>
                {emailOpen ? (
                  <View style={styles.emailBodyWrap}>
                    <Text style={styles.fieldLabel}>RECIPIENT</Text>
                    <TextInput editable={!sampleOnly} accessibilityLabel="Email recipient" testID="email-recipient" autoCapitalize="none" keyboardType="email-address" value={recipient} onChangeText={setRecipient} style={styles.input} />
                    <Text style={styles.fieldLabel}>SUBJECT</Text>
                    <TextInput editable={!sampleOnly} accessibilityLabel="Email subject" testID="email-subject" value={subject} onChangeText={(value) => onEdit(draft.id, 'emailSubject', value, draft)} style={styles.input} />
                    <Text style={styles.fieldLabel}>BODY</Text>
                    <TextInput editable={!sampleOnly} accessibilityLabel="Email body" testID="email-body" multiline textAlignVertical="top" value={emailBody} onChangeText={(value) => onEdit(draft.id, 'emailBody', value, draft)} style={[styles.textArea, styles.emailEditor]} />
                    <View style={styles.senderUnavailable}>
                      <TinyIcon name="lock" color="#8B631C" size={14} />
                      <Text style={styles.senderText}>No sender is connected. Approval and delivery are blocked; this draft cannot be marked sent.</Text>
                    </View>
                    <View style={styles.composerActionRow}>
                      {sampleOnly ? <Button label="Use alternate sample wording" testID="sample-wording" disabled={busy || person.emailStatus === 'bounced'} onPress={() => onSample({ action: 'wording', choice: 'alternate', entityId: draft.id, expectedVersion: draft.version })} icon="edit-2" small />
                        : <Button label="Save email edits" onPress={() => onSaveDraft(draft)} disabled={busy || !emailBody.trim() || !subject.trim()} icon="save" small />}
                      <Button label="Approve & send" onPress={() => onAction(draft, 'approve_email', recipient)} disabled secondary icon="send" small />
                    </View>
                    <Text style={styles.emailGuard}>Email stays independent unless you explicitly confirm prior LinkedIn outreach. No email sends are possible in this demo.</Text>
                    <View style={styles.emailIntentRow}>
                      <Button label="Prepare independent email" onPress={() => onAction(draft, 'independent_email', recipient)} disabled={busy || !recipient.trim()} secondary small />
                      {sent ? <Button label="Coordinate follow-up" onPress={() => onAction(draft, 'coordinate_followup', recipient)} disabled={busy || !recipient.trim()} small /> : null}
                      {sampleOnly && person.emailStatus !== 'bounced' ? <Button label="Try a sample email bounce" testID="sample-email-bounce" onPress={() => onSample({ action: 'bounce', choice: 'bounce', entityId: person.id })} disabled={busy} secondary small /> : null}
                    </View>
                  </View>
                ) : null}
              </View>
            ) : null}
            {actionMessage ? <View style={styles.successNote}><TinyIcon name="check" color="#287555" size={15} /><Text style={styles.successText}>{actionMessage}</Text><IconButton label="Dismiss message" icon="x" onPress={onClearMessage} /></View> : null}
            {error ? <View style={styles.errorNote}><TinyIcon name="alert-circle" color={C.destructive} size={15} /><Text style={styles.errorText}>{error}</Text></View> : null}
          </>
        ) : (
          <EmptyPanel
            title={person.identityStatus === 'held' ? 'This person is on hold' : !person.linkedinUrl && (!person.email || person.emailStatus === 'bounced') ? 'Excluded: no reachable channel' : 'Message is waiting for recovery'}
            description={person.identityStatus === 'held' ? 'Conflicting identities stay excluded and do not count toward the daily limit.' : !person.linkedinUrl && (!person.email || person.emailStatus === 'bounced') ? 'This sample record is excluded from selection and drafting. It does not use a daily spot.' : 'No message is saved for this person yet. Open How It Works to see the persisted run and recover missing messages.'}
          />
        )}
      </KeyboardAwareScrollViewCompat>
    </View>
  );
}

function QueueScreen({
  workspace,
  wide,
  selectedId,
  setSelectedId,
  query,
  setQuery,
  onRun,
  runDisabled,
  draftEdits,
  onEditDraft,
  onSaveDraft,
  onCopyDraft,
  onDiscardDraft,
  onDraftAction,
  onResolve,
  onRemoveSource,
  recipients,
  setRecipients,
  busy,
  message,
  error,
  clearMessage,
  onSample,
}: {
  workspace: Workspace;
  wide: boolean;
  selectedId: string;
  setSelectedId: (id: string) => void;
  query: string;
  setQuery: (value: string) => void;
  onRun: () => void;
  runDisabled: boolean;
  draftEdits: Record<string, DraftEdit>;
  onEditDraft: (id: string, field: DraftEditField, value: string, draft: Draft) => void;
  onSaveDraft: (draft: Draft) => void;
  onCopyDraft: (draft: Draft) => void;
  onDiscardDraft: (id: string) => void;
  onDraftAction: (draft: Draft, action: string, recipient?: string, storyId?: string) => void;
  onResolve: (person: Person, confirmed: boolean) => void;
  onRemoveSource: (story: Story) => void;
  recipients: Record<string, string>;
  setRecipients: (draftId: string, value: string) => void;
  busy: boolean;
  message: string;
  error: string;
  clearMessage: () => void;
  onSample: (input: SampleActionInput) => void;
}) {
  const insets = useSafeAreaInsets();
  const [channel, setChannel] = useState<Draft['channel']>('linkedin');
  // Keep previously saved drafts accessible even after a role is withdrawn.
  const queuedIds = new Set(workspace.drafts.map(draft => draft.personId));
  const people = [...workspace.people].sort((a, b) =>
    Number(queuedIds.has(b.id)) - Number(queuedIds.has(a.id)) ||
    Number(a.identityStatus === 'held') - Number(b.identityStatus === 'held') ||
    b.score - a.score || a.id.localeCompare(b.id));
  const defaultPerson = people[0];
  const person = workspace.people.find((entry) => entry.id === selectedId) ?? (wide ? defaultPerson : undefined);
  const personDrafts = person ? workspace.drafts.filter(entry => entry.personId === person.id) : [];
  const draft = personDrafts.find(entry => entry.channel === channel) ?? personDrafts[0];
  const listSelectedId = selectedId || (wide ? defaultPerson?.id ?? '' : '');
  return (
    <View style={[
      styles.queueWorkspace,
      wide && styles.queueWorkspaceWide,
      !wide && selectedId ? [styles.queueWorkspaceDetail, { paddingBottom: Platform.OS === 'web' ? 34 : Math.max(insets.bottom, 12) }] : null,
    ]}>
      {(!selectedId || wide) ? (
        <View style={[styles.queueListColumn, wide && styles.queueListColumnWide]}>
          <QueueList
            people={people}
            drafts={workspace.drafts}
            selectedId={listSelectedId}
            onSelect={setSelectedId}
            query={query}
            onQuery={setQuery}
            onRun={onRun}
            runDisabled={runDisabled}
            daily={workspace.daily}
          />
        </View>
      ) : null}
      {person && (wide || !!selectedId) ? (
        <View style={styles.composerColumn}>
          <Composer
            personDrafts={personDrafts}
            onSelectChannel={setChannel}
            sampleOnly={workspace.inputPolicy === 'sample_only'}
            onSample={onSample}
            person={person}
            draft={draft}
            stories={workspace.stories}
            wide={wide}
            onBack={() => setSelectedId('')}
            draftEdit={draft ? draftEdits[draft.id] : undefined}
            onEdit={onEditDraft}
            onSaveDraft={onSaveDraft}
            onCopyDraft={onCopyDraft}
            onDiscardDraft={onDiscardDraft}
            onAction={onDraftAction}
            onResolve={(confirmed) => onResolve(person, confirmed)}
            onRemoveSource={onRemoveSource}
            recipient={draft ? recipients[draft.id] ?? person.email ?? '' : ''}
            setRecipient={(value) => { if (draft) setRecipients(draft.id, value); }}
            busy={busy || (!!draft && !!draftEdits[draft.id] && draftEdits[draft.id].baseVersion !== draft.version)}
            actionMessage={message}
            error={error}
            onClearMessage={clearMessage}
          />
        </View>
      ) : !person && wide ? (
        <View style={styles.queueListColumn}>
          <EmptyPanel title="A little quiet here" description="Start a run to build your fictional outreach queue. It ranks roles, checks duplicates, and saves actual server results." action={onRun} buttonLabel={runDisabled ? 'Daily limit reached' : 'Run the demo'} />
        </View>
      ) : null}
    </View>
  );
}

function StatBlock({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <View style={styles.statBlock}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statDetail}>{detail}</Text>
    </View>
  );
}

function ApplicationCard({ item, onEdit, onDelete, sampleOnly }: { item: Application; onEdit: () => void; onDelete: () => void; sampleOnly?: boolean }) {
  return (
    <Panel style={styles.recordCard}>
      <View style={styles.recordTop}>
        <View style={styles.recordLogo}><Text style={styles.recordInitial}>{initials(item.company)}</Text></View>
        <View style={styles.recordCopy}>
          <Text style={styles.recordName}>{item.company}</Text>
          <Text style={styles.bodySmall}>{item.role || item.team || 'Application'}</Text>
        </View>
        <Tag tone={item.status === 'offer' ? 'mint' : item.status === 'rejected' || item.status === 'withdrawn' ? 'rose' : 'neutral'}>{item.status.toUpperCase()}</Tag>
      </View>
      <Text numberOfLines={4} style={styles.recordDescription}>{item.description}</Text>
      <View style={styles.recordMatch}>
        <TinyIcon name="target" color={C.pine} size={14} />
        <Text style={styles.recordMatchText}>{item.matchReason}</Text>
      </View>
      <View style={styles.recordFooter}>
        <Text style={styles.recordDate}>APPLIED {formatDay(item.date)}</Text>
        <View style={styles.recordActions}>
          {item.url ? <Text numberOfLines={1} style={styles.recordUrl}>{item.url}</Text> : null}
          <IconButton label={sampleOnly ? `Withdraw ${item.company} sample application` : `Edit ${item.company}`} icon={sampleOnly ? 'archive' : 'edit-2'} onPress={onEdit} />
          <IconButton label={`Delete ${item.company}`} icon="trash-2" tint={C.destructive} onPress={onDelete} />
        </View>
      </View>
    </Panel>
  );
}

function InterestCard({ item, onEdit, onDelete, sampleOnly }: { item: Interest; onEdit: () => void; onDelete: () => void; sampleOnly?: boolean }) {
  return (
    <Panel style={styles.recordCard}>
      <View style={styles.recordTop}>
        <View style={[styles.recordLogo, styles.interestLogo]}><TinyIcon name="compass" size={16} color={C.pine} /></View>
        <View style={styles.recordCopy}>
          <Text style={styles.recordName}>{item.company}</Text>
          <Text style={styles.bodySmall}>{[item.team, item.product].filter(Boolean).join(' · ') || 'Company to explore'}</Text>
        </View>
        <View style={styles.recordActions}>
          {!sampleOnly ? <IconButton label={`Edit ${item.company} interest`} icon="edit-2" onPress={onEdit} /> : null}
          <IconButton label={`Delete ${item.company} interest`} icon="trash-2" tint={C.destructive} onPress={onDelete} />
        </View>
      </View>
      {item.notes ? <Text style={styles.recordDescription}>{item.notes}</Text> : <Text style={styles.bodySmall}>No notes yet.</Text>}
      <Text style={styles.recordDate}>INTEREST · NOT AN ACTIVE APPLICATION</Text>
    </Panel>
  );
}

function LandscapeScreen({
  workspace,
  onForm,
  onDelete,
}: {
  workspace: Workspace;
  onForm: (form: FormMode) => void;
  onDelete: (pending: PendingDelete) => void;
}) {
  const [mode, setMode] = useState<'applications' | 'interests'>('applications');
  const isApplications = mode === 'applications';
  return (
    <KeyboardAwareScrollViewCompat style={styles.pageScroll} contentContainerStyle={styles.pageContent} keyboardShouldPersistTaps="handled">
      <View style={styles.pageHeadingLine}>
        <SectionHeading eyebrow="THE LONGER VIEW" title="Your landscape" detail="Applications and interests stay separate. A company you’re curious about isn’t automatically a company you’ve applied to." />
        <Button label={`${workspace.inputPolicy === 'sample_only' ? 'Add sample ' : 'Add '}${isApplications ? 'application' : 'interest'}`} onPress={() => onForm({ kind: isApplications ? 'application' : 'interest' })} icon="plus" testID="add-landscape-record" />
      </View>
      <View style={styles.landscapeIntro}>
        <StatBlock label="ACTIVE APPLICATIONS" value={`${workspace.applications.filter((item) => !['rejected', 'withdrawn'].includes(item.status)).length}`} detail="Applied, interviewing, or offer" />
        <View style={styles.statDivider} />
        <StatBlock label="COMPANIES TO EXPLORE" value={`${workspace.interests.length}`} detail="Separate from active applications" />
        <View style={styles.statDivider} />
        <StatBlock label="STRONGEST MATCH" value={workspace.applications.length ? `${Math.max(...workspace.applications.map((item) => item.score))}` : '—'} detail="Based on your documented experience" />
      </View>
      <View style={styles.segmented}>
        <Pressable accessibilityRole="button" aria-pressed={isApplications} testID="show-applications" onPress={() => setMode('applications')} style={[styles.segment, isApplications && styles.segmentActive]}>
          <Text style={[styles.segmentText, isApplications && styles.segmentTextActive]}>Applications <Text style={styles.segmentCount}>{workspace.applications.length}</Text></Text>
        </Pressable>
        <Pressable accessibilityRole="button" aria-pressed={!isApplications} testID="show-interests" onPress={() => setMode('interests')} style={[styles.segment, !isApplications && styles.segmentActive]}>
          <Text style={[styles.segmentText, !isApplications && styles.segmentTextActive]}>Interests <Text style={styles.segmentCount}>{workspace.interests.length}</Text></Text>
        </Pressable>
      </View>
      <View style={styles.recordsList}>
        {isApplications ? (
          workspace.applications.length ? [...workspace.applications].sort((a, b) => b.score - a.score || b.date.localeCompare(a.date)).map((item) => (
            <ApplicationCard key={item.id} item={item} sampleOnly={workspace.inputPolicy === 'sample_only'} onEdit={() => onForm({ kind: 'application', item })} onDelete={() => onDelete({ kind: 'application', id: item.id, label: item.company })} />
          )) : (
            <EmptyPanel title="Applications, when they’re real" description="Add an application once you’ve applied. Start with the company and the role description; the skill match comes from your actual profile." action={() => onForm({ kind: 'application' })} buttonLabel="Add an application" />
          )
        ) : (
          workspace.interests.length ? workspace.interests.map((item) => (
            <InterestCard key={item.id} item={item} sampleOnly={workspace.inputPolicy === 'sample_only'} onEdit={() => onForm({ kind: 'interest', item })} onDelete={() => onDelete({ kind: 'interest', id: item.id, label: item.company })} />
          )) : (
            <EmptyPanel title="Curiosity is a good place to start" description="Keep teams or products you’re exploring here. They won’t be described as active applications." action={() => onForm({ kind: 'interest' })} buttonLabel="Add an interest" />
          )
        )}
      </View>
    </KeyboardAwareScrollViewCompat>
  );
}

function ProfileScreen({
  workspace,
  onSaveProfile,
  onStoryForm,
  onDelete,
  onUpload,
  profileBusy,
}: {
  workspace: Workspace;
  onSaveProfile: (profile: Profile) => Promise<boolean>;
  onStoryForm: (story?: Story) => void;
  onDelete: (pending: PendingDelete) => void;
  onUpload: () => void;
  profileBusy: boolean;
}) {
  const [profileDraft, setProfileDraft] = useState<Profile | null>(null);
  const profile = profileDraft ?? workspace.profile;
  const update = <K extends keyof Profile>(key: K, value: Profile[K]) => {
    setProfileDraft({ ...profile, [key]: value });
  };
  const save = async () => {
    if (await onSaveProfile(profile)) setProfileDraft(null);
  };
  const factsText = profile.facts.join('\n');
  const rolesText = profile.roles.join('\n');
  return (
    <KeyboardAwareScrollViewCompat style={styles.pageScroll} contentContainerStyle={styles.pageContent} keyboardShouldPersistTaps="handled">
      <View style={styles.pageHeadingLine}>
        <SectionHeading eyebrow="THE HUMAN BEHIND THE NOTES" title="My profile" detail="Your work preferences and sources shape every draft. Private documents are intentionally not accepted in this demo." />
        <Button label={profileBusy ? 'Saving…' : 'Save profile'} onPress={save} disabled={profileBusy || !profileDraft || profileDraft.version !== workspace.profile.version} icon="save" testID="save-profile" />
      </View>
      {profileDraft && profileDraft.version !== workspace.profile.version ? <View style={styles.errorNote}><Text style={styles.errorText}>Your profile changed on another device. Your unsaved edits are preserved; saving is blocked until you review the latest profile.</Text><Button label="Discard local profile changes" secondary small onPress={() => setProfileDraft(null)} /></View> : null}
      <Panel>
        <View style={styles.profileSectionHeading}>
          <View style={styles.sectionIcon}><TinyIcon name="user" size={16} /></View>
          <View style={styles.profileHeadingCopy}><Text style={styles.panelTitle}>Your introduction</Text><Text style={styles.bodySmall}>Short context used to shape your outreach voice.</Text></View>
        </View>
        <Text style={styles.fieldLabel}>NAME</Text>
        <TextInput accessibilityLabel="Your name" testID="profile-name" value={profile.name} onChangeText={(value) => update('name', value)} style={styles.input} />
        <Text style={styles.fieldLabel}>HEADLINE</Text>
        <TextInput accessibilityLabel="Your professional headline" testID="profile-headline" value={profile.headline} onChangeText={(value) => update('headline', value)} style={styles.input} />
        <Text style={styles.fieldLabel}>DOCUMENTED FACTS · ONE PER LINE</Text>
        <TextInput accessibilityLabel="Documented profile facts" testID="profile-facts" multiline textAlignVertical="top" value={factsText} onChangeText={(value) => update('facts', value.split('\n').filter((entry) => entry.trim()))} style={[styles.textArea, styles.profileFacts]} />
      </Panel>
      <Panel>
        <View style={styles.profileSectionHeading}>
          <View style={styles.sectionIcon}><TinyIcon name="briefcase" size={16} /></View>
          <View style={styles.profileHeadingCopy}><Text style={styles.panelTitle}>Roles you’re open to</Text><Text style={styles.bodySmall}>One role per line. Matching considers only your documented experience.</Text></View>
        </View>
        <TextInput accessibilityLabel="Roles you are interested in" testID="profile-roles" multiline textAlignVertical="top" value={rolesText} onChangeText={(value) => update('roles', value.split('\n').filter((entry) => entry.trim()))} style={[styles.textArea, styles.roleTextArea]} />
      </Panel>
      <Panel>
        <View style={styles.profileSectionHeading}>
          <View style={styles.sectionIcon}><TinyIcon name="file-text" size={16} /></View>
          <View style={styles.profileHeadingCopy}><Text style={styles.panelTitle}>Documents & source library</Text><Text style={styles.bodySmall}>Local source stories are separate from resumes and LinkedIn PDFs.</Text></View>
        </View>
        <View style={styles.docControls}>
          <View style={styles.documentCard}>
            <View style={styles.docIcon}><TinyIcon name="file-text" color={C.mutedForeground} size={17} /></View>
            <View style={styles.docCopy}><Text style={styles.docTitle}>Resume PDF</Text><Text numberOfLines={1} style={styles.bodySmall}>{profile.resumeName || 'No file attached'}</Text></View>
            <Button label="Locked" onPress={() => {}} secondary disabled icon="lock" small />
          </View>
          <View style={styles.documentCard}>
            <View style={styles.docIcon}><TinyIcon name="linkedin" size={17} color={C.pine} /></View>
            <View style={styles.docCopy}><Text style={styles.docTitle}>LinkedIn PDF</Text><Text numberOfLines={1} style={styles.bodySmall}>{profile.linkedinName || 'No file attached'}</Text></View>
            <Button label="Locked" onPress={() => {}} secondary disabled icon="lock" small />
          </View>
        </View>
        <View style={styles.uploadLock}>
          <TinyIcon name="shield" color="#8B631C" size={15} />
          <Text style={styles.uploadLockText}>Private uploads are disabled until Neon runtime and migration review. No PDF is accepted or stored here.</Text>
        </View>
        <View style={styles.storyLibraryHeading}>
          <View style={styles.profileHeadingCopy}>
            <Text style={styles.panelTitle}>About Me</Text>
            <Text style={styles.bodySmall}>Longer stories, samples, and details you can inspect before they appear in a draft.</Text>
          </View>
          <Button label="Add story" onPress={() => onStoryForm()} icon="plus" small testID="add-about-story" />
        </View>
        <View style={styles.storyUploadBox}>
          <View style={styles.storyUploadCopy}>
            <TinyIcon name="file-plus" color={C.pine} size={16} />
            <Text style={styles.storyUploadText}>Import .md or .txt into private-default demo stories</Text>
          </View>
          <Button label="Import fictional text" onPress={onUpload} secondary small testID="import-fictional-text" />
          <Text style={styles.storyUploadNote}>Only fictional inputs. Files are read locally, then saved to this isolated demo session as private stories.</Text>
        </View>
        {workspace.stories.length ? workspace.stories.map((story) => (
          <StoryRow key={story.id} story={story} onEdit={() => onStoryForm(story)} onDelete={() => onDelete({ kind: 'story', id: story.id, label: story.title })} />
        )) : (
          <View style={styles.storyEmpty}>
            <Text style={styles.bodySmall}>No stories yet. Add a longer experience or a writing sample. Stories begin private.</Text>
          </View>
        )}
      </Panel>
      <Panel>
        <View style={styles.profileSectionHeading}>
          <View style={styles.sectionIcon}><TinyIcon name="clock" size={16} /></View>
          <View style={styles.profileHeadingCopy}><Text style={styles.panelTitle}>Morning settings</Text><Text style={styles.bodySmall}>These are saved preferences, not a working background scheduler.</Text></View>
        </View>
        <View style={styles.preferenceGrid}>
          <View style={styles.preferenceInputCol}>
            <Text style={styles.fieldLabel}>LOCAL RUN TIME</Text>
            <TextInput accessibilityLabel="Local run time" testID="profile-run-time" value={profile.runTime} onChangeText={(value) => update('runTime', value)} style={styles.input} placeholder="07:00" />
          </View>
          <View style={styles.preferenceInputCol}>
            <Text style={styles.fieldLabel}>TIME ZONE</Text>
            <TextInput accessibilityLabel="Run time zone" testID="profile-timezone" value={profile.timezone} onChangeText={(value) => update('timezone', value)} style={styles.input} />
          </View>
          <View style={styles.preferenceInputCol}>
            <Text style={styles.fieldLabel}>DAILY CAP · 1–10</Text>
            <TextInput accessibilityLabel="Daily new people cap" testID="profile-daily-cap" keyboardType="number-pad" value={String(profile.dailyMax)} onChangeText={(value) => update('dailyMax', Math.min(10, Math.max(1, Number(value) || 1)))} style={styles.input} />
          </View>
        </View>
        <Text style={styles.fieldLabel}>CHANNELS</Text>
        <View style={styles.channelSettingRow}>
          {(['both', 'linkedin', 'email'] as const).map((channel) => (
            <Pressable key={channel} accessibilityRole="button" accessibilityState={{ selected: profile.channels === channel }} testID={`profile-channel-${channel}`} onPress={() => update('channels', channel)} style={[styles.channelSetting, profile.channels === channel && styles.channelSettingSelected]}>
              <Text style={[styles.channelSettingText, profile.channels === channel && styles.channelSettingTextSelected]}>{channel === 'both' ? 'Both' : channel === 'linkedin' ? 'LinkedIn' : 'Email'}</Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.schedulePending}>
          <View style={styles.scheduleBadge}><TinyIcon name="clock" color="#7D5A18" size={14} /></View>
          <View style={styles.profileHeadingCopy}><Text style={styles.scheduleTitle}>Saved preference · scheduler pending</Text><Text style={styles.bodySmall}>A durable scheduler is not configured. Use Run now when you want to build a queue.</Text></View>
          <Tag tone="amber">PENDING</Tag>
        </View>
      </Panel>
    </KeyboardAwareScrollViewCompat>
  );
}

function StoryRow({ story, onEdit, onDelete }: { story: Story; onEdit: () => void; onDelete: () => void }) {
  const permissionTone = story.permission === 'mentionable' ? 'mint' : story.permission === 'tone_only' ? 'amber' : 'neutral';
  return (
    <View style={styles.storyRow}>
      <View style={styles.storyRowMain}>
        <View style={styles.storyBook}><TinyIcon name="book-open" color={C.pine} size={15} /></View>
        <View style={styles.storyRowText}>
          <View style={styles.storyTitleLine}><Text numberOfLines={1} style={styles.storyTitle}>{story.title}</Text><Tag tone={permissionTone}>{story.permission.replace('_', ' ').toUpperCase()}</Tag></View>
          <Text numberOfLines={2} style={styles.storyExcerpt}>{story.body}</Text>
          <View style={styles.storyTags}>{story.tags.slice(0, 4).map((tag) => <Text key={tag} style={styles.storyTag}>{tag}</Text>)}</View>
        </View>
      </View>
      <View style={styles.storyRowActions}>
        <IconButton label={`Edit story ${story.title}`} icon="edit-2" onPress={onEdit} />
        <IconButton label={`Delete story ${story.title}`} icon="trash-2" tint={C.destructive} onPress={onDelete} />
      </View>
    </View>
  );
}

const RUN_STEPS = ['Load context', 'Rank roles', 'Find people', 'Remove duplicates', 'Check channels', 'Draft messages', 'Save queue'];

function RunStepRow({ event, active, onPress, pendingLabel, number }: { event?: Run['events'][number]; active?: boolean; onPress: () => void; pendingLabel?: string; number?: number }) {
  return (
    <Pressable accessibilityRole="button" testID={event ? `run-event-${event.step}` : undefined} onPress={onPress} style={({ pressed }) => [styles.runStepRow, active && styles.runStepActive, pressed && styles.rowPressed]}>
      <View style={[styles.runStepNumber, event?.status === 'completed' && styles.runStepDone, event?.status === 'interrupted' && styles.runStepInterrupted]}>
        {event?.status === 'completed' ? <TinyIcon name="check" size={13} color={C.pine} /> : <Text style={styles.runStepNumberText}>{event ? event.step + 1 : number ?? '·'}</Text>}
      </View>
      <View style={styles.runStepText}>
        <Text style={styles.runStepTitle}>{event?.label ?? pendingLabel ?? 'Awaiting server event'}</Text>
        <Text numberOfLines={2} style={styles.bodySmall}>{event ? event.result : 'No persisted event yet.'}</Text>
      </View>
      <View style={styles.runStepMeta}>
        {event ? <Text style={styles.runStepDuration}>{event.durationMs}ms</Text> : <Text style={styles.runStepDuration}>—</Text>}
        {event ? <ShortTime value={event.at} /> : null}
      </View>
    </Pressable>
  );
}

function WorkflowDiagram({ run, selectedEventId, onSelect }: { run: Run; selectedEventId: string; onSelect: (id: string) => void }) {
  return <Panel style={styles.timelinePanel}>
    <View style={{ paddingHorizontal: 18, paddingTop: 18, paddingBottom: 12 }}>
      <Text style={styles.panelTitle}>The seven-step workflow</Text>
      <Text style={styles.bodySmall}>Live persisted server events. Timings measure server logic, not network or database commit time.</Text>
    </View>
    {RUN_STEPS.map((label, index) => {
      const latest = [...run.events].reverse().find(event => event.step === index);
      return <View key={label} testID={`diagram-step-${index}`} style={{ borderLeftWidth: index === 6 ? 0 : 2, borderLeftColor: C.border, marginLeft: 14, paddingLeft: 2 }}>
        <RunStepRow event={latest} pendingLabel={label} number={index + 1} active={!!latest && selectedEventId === latest.id} onPress={() => latest && onSelect(latest.id)} />
      </View>;
    })}
  </Panel>;
}

function ActivityScreen({
  workspace,
  onRetry,
  retryBusy,
  advanceError,
  onFailureDemo,
  failureBusy,
}: {
  workspace: Workspace;
  onRetry: (id: string) => void;
  retryBusy: boolean;
  advanceError: boolean;
  onFailureDemo: () => void;
  failureBusy: boolean;
}) {
  const runs = [...workspace.runs];
  const active = runs[0];
  const [selectedEventId, setSelectedEventId] = useState('');
  const selectedEvent = active?.events.find((event) => event.id === selectedEventId);
  const attemptLabels = active?.attempts ?? [];
  const missing = active ? Math.max(0, active.target - active.saved) : 0;
  return (
    <ScrollView contentContainerStyle={styles.pageContent} keyboardShouldPersistTaps="handled">
      <View style={styles.pageHeadingLine}>
        <SectionHeading eyebrow="AUTOMATION, WITH RECEIPTS" title="How it works"
          detail={active && active.cursor >= 5 ? `${active.personIds.length} selected people · ${active.saved} of ${active.target} channel messages saved · ${active.duplicatesRemoved + active.held + active.unreachable + active.alreadyQueued + active.capSkipped} excluded discovery records.` : 'A live run starts here. Seven connected steps report real outcomes, not staged progress.'} />
        <View style={styles.activityHeaderActions}>
          <Button label="Try recovery scenario" onPress={onFailureDemo} disabled={failureBusy} secondary small testID="try-failure-demo" />
          {active?.status === 'interrupted' ? <Button label={retryBusy ? 'Retrying…' : `Recover ${missing} missing messages`} onPress={() => onRetry(active.id)} disabled={retryBusy} icon="refresh-cw" testID="retry-interrupted-run" /> : null}
        </View>
      </View>
      {advanceError ? (
        <View style={styles.errorNote}>
          <TinyIcon name="alert-circle" color={C.destructive} size={15} />
          <Text style={styles.errorText}>The latest server step did not complete. The run is still on the same persisted cursor; you can retry without losing saved work.</Text>
        </View>
      ) : null}
      {active ? <WorkflowDiagram run={active} selectedEventId={selectedEventId} onSelect={setSelectedEventId} /> : null}
      <CallAccounting efficiency={workspace.efficiency} />
      {active ? (
        <View style={styles.activityGrid}>
          <Panel style={styles.runSummaryCard}>
            <View style={styles.runSummaryHeader}>
              <View>
                <Text style={styles.eyebrow}>LATEST RUN · {formatDay(active.localDate)}</Text>
                <Text style={styles.sectionTitleSmall}>{active.status === 'running' ? 'Working through the queue' : active.status === 'interrupted' ? 'Interrupted — recoverable' : 'Run complete'}</Text>
              </View>
              <Tag tone={active.status === 'completed' ? 'mint' : active.status === 'interrupted' ? 'amber' : 'neutral'}>{active.status.toUpperCase()}</Tag>
            </View>
            <View style={styles.runNumbers}>
              <View style={styles.runNumber}><Text style={styles.runNumberBig}>{active.saved}/{active.target}</Text><Text style={styles.runMetricLabel}>channel messages saved</Text></View>
              <View style={styles.runNumberDivider} />
              <View style={styles.runNumber}><Text style={styles.runNumberBig}>{active.personIds.length}</Text><Text style={styles.runMetricLabel}>selected people</Text></View>
              <View style={styles.runNumberDivider} />
              <View style={styles.runNumber}><Text style={styles.runNumberBig}>{active.duplicatesRemoved + active.held + active.unreachable + active.alreadyQueued + active.capSkipped}</Text><Text style={styles.runMetricLabel}>excluded records</Text></View>
            </View>
            <Text style={styles.bodySmall}>{active.recordsFound} discovery records · {active.duplicatesRemoved} duplicate · {active.held} held · {active.unreachable} unreachable · {active.alreadyQueued} previously selected · {active.capSkipped} capacity exclusions.</Text>
            <View style={styles.runSummaryFooter}>
              <Text style={styles.recordDate}>RUN STARTED</Text><ShortTime value={active.startedAt} />
              <Text style={styles.recordDate}>ATTEMPT</Text><Text style={styles.attemptCount}>{active.attempt}</Text>
            </View>
            {active.status === 'interrupted' ? (
              <View style={styles.recoveryCallout}>
                <TinyIcon name="corner-up-right" color="#8B631C" size={15} />
                <Text style={styles.bodySmall}>The first attempt kept its saved messages. Refresh is safe. Recover only the {missing} missing messages on this same run using the button above.</Text>
              </View>
            ) : null}
          </Panel>
          <Panel style={styles.attemptCard}>
            <Text style={styles.panelTitle}>Attempt history</Text>
            <Text style={styles.bodySmall}>Same run ID · previous outcomes stay intact</Text>
            {attemptLabels.length ? attemptLabels.map((attempt) => (
              <View key={attempt.number} style={styles.attemptRow}>
                <View style={[styles.attemptNumber, attempt.status === 'completed' && styles.attemptNumberDone]}>
                  <Text style={styles.attemptNumberText}>{attempt.number}</Text>
                </View>
                <View style={styles.attemptCopy}><Text style={styles.attemptTitle}>Attempt {attempt.number}</Text><Text style={styles.bodySmall}>{attempt.savedBefore} → {attempt.savedAfter} saved</Text></View>
                <Tag tone={attempt.status === 'completed' ? 'mint' : attempt.status === 'interrupted' ? 'amber' : 'neutral'}>{attempt.status.toUpperCase()}</Tag>
              </View>
            )) : <Text style={styles.bodySmall}>No attempt has been recorded yet.</Text>}
          </Panel>
        </View>
      ) : (
        <EmptyPanel title="No run yet" description="Run now creates a persisted server run. You’ll see each recorded step here as it actually happens." />
      )}
      {active ? (
        <Panel style={styles.timelinePanel}>
          <View style={styles.timelineHeader}>
            <View><Text style={styles.panelTitle}>Server event trail</Text><Text style={styles.bodySmall}>Select a step to inspect its result and actual duration.</Text></View>
            <Text style={styles.eyebrow}>ATTEMPT {active.attempt}</Text>
          </View>
          {active.events.length ? active.events.map((event) => (
            <RunStepRow key={event.id} event={event} active={selectedEventId === event.id} onPress={() => setSelectedEventId(event.id === selectedEventId ? '' : event.id)} />
          )) : (
            <View style={styles.noEvents}>
              <ActivityIndicator color={C.pine} />
              <Text style={styles.bodySmall}>Waiting for the first persisted server event…</Text>
            </View>
          )}
          {selectedEvent ? (
            <View style={styles.eventDetail}>
              <Text style={styles.eyebrow}>EVENT DETAIL · STEP {selectedEvent.step + 1}</Text>
              <Text style={styles.eventDetailTitle}>{selectedEvent.label}</Text>
              <Text style={styles.bodySmall}>{selectedEvent.result}</Text>
              <View style={styles.eventDetailMeta}><Text style={styles.recordDate}>RECORDED DURATION</Text><Text style={styles.runStepDuration}>{selectedEvent.durationMs} ms</Text><Text style={styles.recordDate}>TIMESTAMP</Text><ShortTime value={selectedEvent.at} /></View>
            </View>
          ) : null}
        </Panel>
      ) : null}
      {runs.length > 1 ? (
        <Panel style={styles.previousRuns}>
          <Text style={styles.panelTitle}>Run history</Text>
          {runs.slice(1).map((run) => <RunHistoryRow key={run.id} run={run} />)}
        </Panel>
      ) : null}
    </ScrollView>
  );
}

function RunHistoryRow({ run }: { run: Run }) {
  return (
    <View style={styles.historyRow}>
      <View style={styles.historyDot} />
      <View style={styles.historyCopy}><Text style={styles.historyDate}>{formatDay(run.localDate)}</Text><Text style={styles.bodySmall}>{run.saved} saved · {run.duplicatesRemoved} duplicates · {run.attempts.length} attempts</Text></View>
      <Tag tone={run.status === 'completed' ? 'mint' : run.status === 'interrupted' ? 'amber' : 'neutral'}>{run.status.toUpperCase()}</Tag>
    </View>
  );
}

function TextField({
  label,
  value,
  onChange,
  testID,
  multiline = false,
  placeholder,
  keyboardType,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  testID: string;
  multiline?: boolean;
  placeholder?: string;
  keyboardType?: 'default' | 'email-address' | 'number-pad' | 'url';
}) {
  return (
    <View style={styles.formField}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        testID={testID}
        value={value}
        onChangeText={onChange}
        multiline={multiline}
        textAlignVertical={multiline ? 'top' : 'center'}
        keyboardType={keyboardType}
        autoCapitalize={keyboardType === 'email-address' ? 'none' : 'sentences'}
        placeholder={placeholder}
        placeholderTextColor={C.mutedForeground}
        style={multiline ? [styles.textArea, styles.formTextArea] : styles.input}
      />
    </View>
  );
}

function ApplicationForm({
  item,
  onSave,
  onCancel,
  busy,
}: {
  item?: Application;
  onSave: (data: ApplicationInput) => void;
  onCancel: () => void;
  busy: boolean;
}) {
  const [company, setCompany] = useState(item?.company ?? '');
  const [description, setDescription] = useState(item?.description ?? '');
  const [role, setRole] = useState(item?.role ?? '');
  const [team, setTeam] = useState(item?.team ?? '');
  const [product, setProduct] = useState(item?.product ?? '');
  const [status, setStatus] = useState<ApplicationInputStatus>(item?.status ?? 'applied');
  const [date, setDate] = useState(item?.date ?? localDateString());
  const [url, setUrl] = useState(item?.url ?? '');
  return (
    <EditorShell title={item ? 'Edit application' : 'Add an application'} eyebrow="APPLICATION TRACKER" onClose={onCancel}>
      <Text style={styles.formIntro}>Start with the company and the description. A skill match is calculated from your profile, not a generic guess.</Text>
      <TextField label="COMPANY" testID="application-company" value={company} onChange={setCompany} placeholder="Company name" />
      <TextField label="PASTED ROLE DESCRIPTION" testID="application-description" value={description} onChange={setDescription} multiline placeholder="Paste the role description here…" />
      <TextField label="ROLE TITLE" testID="application-role" value={role} onChange={setRole} placeholder="Optional" />
      <View style={styles.formRow}>
        <View style={styles.formHalf}><TextField label="TEAM" testID="application-team" value={team} onChange={setTeam} placeholder="Optional" /></View>
        <View style={styles.formHalf}><TextField label="PRODUCT" testID="application-product" value={product} onChange={setProduct} placeholder="Optional" /></View>
      </View>
      <Text style={styles.fieldLabel}>STATUS</Text>
      <View style={styles.statusWrap}>{STATUSES.map((value) => <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: status === value }} onPress={() => setStatus(value)} style={[styles.statusChoice, status === value && styles.statusChoiceSelected]}><Text style={[styles.statusChoiceText, status === value && styles.statusChoiceTextSelected]}>{value}</Text></Pressable>)}</View>
      <View style={styles.formRow}>
        <View style={styles.formHalf}><TextField label="DATE · YYYY-MM-DD" testID="application-date" value={date} onChange={setDate} placeholder="2025-04-18" /></View>
        <View style={styles.formHalf}><TextField label="OPTIONAL URL" testID="application-url" value={url} onChange={setUrl} keyboardType="url" placeholder="https://" /></View>
      </View>
      <View style={styles.modalActions}>
        <Button label="Cancel" secondary onPress={onCancel} />
        <Button label={busy ? 'Saving…' : item ? 'Save changes' : 'Add application'} disabled={busy || !company.trim() || !description.trim()} onPress={() => onSave({ ...(item ? { id: item.id, expectedVersion: item.version } : {}), company: company.trim(), description: description.trim(), role: role.trim(), team: team.trim(), product: product.trim(), status, date, url: url.trim() })} icon="check" />
      </View>
    </EditorShell>
  );
}

function InterestForm({
  item,
  onSave,
  onCancel,
  busy,
}: {
  item?: Interest;
  onSave: (data: { id?: string; expectedVersion?: number; company: string; team: string; product: string; notes: string }) => void;
  onCancel: () => void;
  busy: boolean;
}) {
  const [company, setCompany] = useState(item?.company ?? '');
  const [team, setTeam] = useState(item?.team ?? '');
  const [product, setProduct] = useState(item?.product ?? '');
  const [notes, setNotes] = useState(item?.notes ?? '');
  return (
    <EditorShell title={item ? 'Edit interest' : 'Add an interest'} eyebrow="COMPANIES TO EXPLORE" onClose={onCancel}>
      <Text style={styles.formIntro}>Keep curiosity distinct from an application. Save a company, team, or product you want to learn about.</Text>
      <TextField label="COMPANY" testID="interest-company" value={company} onChange={setCompany} placeholder="Company name" />
      <TextField label="TEAM" testID="interest-team" value={team} onChange={setTeam} placeholder="Optional" />
      <TextField label="PRODUCT" testID="interest-product" value={product} onChange={setProduct} placeholder="Optional" />
      <TextField label="NOTES" testID="interest-notes" value={notes} onChange={setNotes} multiline placeholder="What caught your eye?" />
      <View style={styles.modalActions}>
        <Button label="Cancel" secondary onPress={onCancel} />
        <Button label={busy ? 'Saving…' : item ? 'Save changes' : 'Add interest'} disabled={busy || !company.trim()} onPress={() => onSave({ ...(item ? { id: item.id, expectedVersion: item.version } : {}), company: company.trim(), team: team.trim(), product: product.trim(), notes: notes.trim() })} icon="check" />
      </View>
    </EditorShell>
  );
}

function StoryForm({
  item,
  onSave,
  onCancel,
  busy,
}: {
  item?: Story;
  onSave: (data: { id?: string; expectedVersion?: number; title: string; body: string; tags: string[]; permission: StoryInputPermission }) => void;
  onCancel: () => void;
  busy: boolean;
}) {
  const [title, setTitle] = useState(item?.title ?? '');
  const [body, setBody] = useState(item?.body ?? '');
  const [tags, setTags] = useState(item?.tags.join(', ') ?? '');
  const [permission, setPermission] = useState<StoryInputPermission>(item?.permission ?? 'private');
  const permissions: StoryInputPermission[] = ['private', 'tone_only', 'mentionable'];
  return (
    <EditorShell title={item ? 'Edit your story' : 'Add an About Me story'} eyebrow="SOURCE LIBRARY" onClose={onCancel}>
      <Text style={styles.formIntro}>Stories can be long. Permission is explicit, and private is the default. Only confirmed mentionable stories can be cited in outreach.</Text>
      <TextField label="TITLE" testID="story-title" value={title} onChange={setTitle} placeholder="A project I’m proud of" />
      <TextField label="STORY OR WRITING SAMPLE" testID="story-body" value={body} onChange={setBody} multiline placeholder="Write in your own words. Add as much context as you need." />
      <TextField label="TAGS · COMMA SEPARATED" testID="story-tags" value={tags} onChange={setTags} placeholder="research, leadership, design" />
      <Text style={styles.fieldLabel}>HOW MAY THIS BE USED?</Text>
      <View style={styles.permissionList}>
        {permissions.map((value) => (
          <Pressable key={value} accessibilityRole="radio" aria-checked={permission === value} testID={`story-permission-${value}`} onPress={() => setPermission(value)} style={[styles.permissionRow, permission === value && styles.permissionSelected]}>
            <View style={[styles.radio, permission === value && styles.radioSelected]}>{permission === value ? <View style={styles.radioDot} /> : null}</View>
            <View style={styles.permissionCopy}>
              <Text style={styles.permissionTitle}>{value === 'private' ? 'Private' : value === 'tone_only' ? 'Tone only' : 'Mentionable'}</Text>
              <Text style={styles.bodySmall}>{value === 'private' ? 'Never include facts from this story in a draft.' : value === 'tone_only' ? 'May shape voice, but its details stay out of the message.' : 'May be quoted or described in a draft, with exact source provenance.'}</Text>
            </View>
          </Pressable>
        ))}
      </View>
      <View style={styles.modalActions}>
        <Button label="Cancel" secondary onPress={onCancel} />
        <Button label={busy ? 'Saving…' : item ? 'Save story' : 'Add story'} disabled={busy || !title.trim() || !body.trim()} onPress={() => onSave({ ...(item ? { id: item.id, expectedVersion: item.version } : {}), title: title.trim(), body: body.trim(), tags: tags.split(',').map((tag) => tag.trim()).filter(Boolean), permission })} icon="check" />
      </View>
    </EditorShell>
  );
}

function EditorShell({ title, eyebrow, onClose, children }: { title: string; eyebrow: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <Modal visible transparent animationType="none" accessibilityLabel={title} onRequestClose={onClose}>
    <View style={styles.overlay}>
      <Pressable accessibilityRole="button" accessibilityLabel="Close editor" testID="close-editor-backdrop" style={styles.backdrop} onPress={onClose} />
      <View style={styles.editorShell}>
        <View style={styles.editorHeader}>
          <View><Text style={styles.eyebrow}>{eyebrow}</Text><Text style={styles.editorTitle}>{title}</Text></View>
          <IconButton label="Close editor" icon="x" onPress={onClose} testID="close-editor" />
        </View>
        <KeyboardAwareScrollViewCompat style={styles.editorScroll} contentContainerStyle={styles.editorContent} keyboardShouldPersistTaps="handled">
          {children}
        </KeyboardAwareScrollViewCompat>
      </View>
    </View>
    </Modal>
  );
}

function ConfirmDelete({ pending, onCancel, onConfirm }: { pending: PendingDelete; onCancel: () => void; onConfirm: () => void }) {
  return (
    <Modal visible transparent animationType="none" accessibilityLabel={`Delete ${pending.label}`} onRequestClose={onCancel}>
    <View style={styles.overlay}>
      <Pressable accessibilityRole="button" accessibilityLabel="Cancel deletion" style={styles.backdrop} onPress={onCancel} />
      <View style={styles.confirmCard}>
        <View style={styles.confirmIcon}><TinyIcon name="trash-2" color={C.destructive} size={18} /></View>
        <Text style={styles.confirmTitle}>Delete “{pending.label}”?</Text>
        <Text style={styles.bodySmall}>{pending.kind === 'story' ? 'Any draft that relied on this story will be invalidated. It can’t be restored.' : 'This record will be removed from your demo workspace.'}</Text>
        <View style={styles.modalActions}>
          <Button label="Keep it" secondary onPress={onCancel} />
          <Button label="Delete" onPress={onConfirm} icon="trash-2" />
        </View>
      </View>
    </View>
    </Modal>
  );
}

function FailureDemoConfirm({ onCancel, onConfirm, busy }: { onCancel: () => void; onConfirm: () => void; busy: boolean }) {
  return (
    <Modal visible transparent animationType="none" accessibilityLabel="Start a fresh failure demo" onRequestClose={onCancel}>
    <View style={styles.overlay}>
      <Pressable accessibilityRole="button" accessibilityLabel="Cancel failure demo" style={styles.backdrop} onPress={onCancel} />
      <View style={styles.confirmCard}>
        <View style={styles.confirmIcon}><TinyIcon name="alert-triangle" color="#8B631C" size={18} /></View>
        <Text style={styles.confirmTitle}>Start a fresh failure demo?</Text>
        <Text style={styles.bodySmall}>This switches to a new isolated fictional session: six eligible people and nine separate channel messages. It interrupts after seven saved messages. Existing sessions are not overwritten and expire when inactive. No real outreach happens.</Text>
        <View style={styles.modalActions}>
          <Button label="Stay here" secondary onPress={onCancel} />
          <Button label={busy ? 'Creating…' : 'Start fresh demo'} disabled={busy} onPress={onConfirm} icon="refresh-cw" />
        </View>
      </View>
    </View>
    </Modal>
  );
}

export default function RecruitFlowHome() {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const {
    workspace,
    loading,
    error: workspaceError,
    advancementError,
    refresh,
    startRun,
    retryRun,
    createFreshFailureDemo,
  } = useDemoWorkspace();
  const actions = useDemoActions();
  const wide = width >= 980;
  const [tab, setTab] = useState<TabName>('activity');
  const [selectedPersonId, setSelectedPersonId] = useState('');
  const [filterQuery, setFilterQuery] = useState('');
  const [form, setForm] = useState<FormMode | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [confirmFailureDemo, setConfirmFailureDemo] = useState(false);
  const [draftEdits, setDraftEdits] = useState<Record<string, DraftEdit>>({});
  useEffect(() => {
    if (workspace) setDraftEdits(previous => permittedDraftEdits(previous, workspace));
  }, [workspace]);
  const [recipients, setRecipients] = useState<Record<string, string>>({});
  const [actionMessage, setActionMessage] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pageMessage, setPageMessage] = useState('');
  const [pageError, setPageError] = useState('');
  const runDisabled = !workspace || workspace.daily.remaining <= 0 || workspace.runs.some((run) => run.status === 'running' || run.status === 'interrupted');
  const currentRun = workspace?.runs[0];

  const updateDraftEdit = (id: string, field: DraftEditField, value: string, draft: Draft) => {
    setDraftEdits((previous) => ({
      ...previous,
      [id]: {
        baseVersion: previous[id]?.baseVersion ?? draft.version,
        body: previous[id]?.body ?? draft.body,
        emailSubject: previous[id]?.emailSubject ?? draft.emailSubject,
        emailBody: previous[id]?.emailBody ?? draft.emailBody,
        [field]: value,
      },
    }));
  };

  const withAction = async (task: () => Promise<void>, success?: string) => {
    setBusy(true);
    setActionError('');
    setActionMessage('');
    try {
      await task();
      if (success) setActionMessage(success);
    } catch (error) {
      setActionError(getError(error));
    } finally {
      setBusy(false);
    }
  };

  const withPageAction = async (task: () => Promise<void>, success: string): Promise<boolean> => {
    setBusy(true);
    setPageError('');
    setPageMessage('');
    try {
      await task();
      setPageMessage(success);
      return true;
    } catch (error) {
      setPageError(getError(error));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const runNow = () => {
    setTab('activity');
    if (runDisabled) return;
    void withPageAction(async () => startRun(), 'A new run has been recorded. Its steps will appear when the server commits them.');
  };
  const saveDraft = (draft: Draft) => {
    const edit = draftEdits[draft.id];
    const value = edit ?? { body: draft.body, emailSubject: draft.emailSubject, emailBody: draft.emailBody };
    void withAction(
      async () => {
        await actions.saveDraft(draft.id, { version: edit?.baseVersion ?? draft.version, body: value.body, emailSubject: value.emailSubject, emailBody: value.emailBody });
        setDraftEdits(previous => {
          if (previous[draft.id] !== edit) return previous; // Do not erase edits typed while save was in flight.
          const { [draft.id]: removed, ...rest } = previous;
          void removed;
          return rest;
        });
      },
      'Draft saved. The saved version and provenance are shown above.',
    );
  };
  const copyDraft = (draft: Draft) => {
    const edit = draftEdits[draft.id];
    void withAction(async () => {
      const validated = await actions.validateDraft(draft.id, edit?.baseVersion ?? draft.version);
      await Clipboard.setStringAsync(draft.channel === 'email' ? edit?.emailBody ?? validated.emailBody : edit?.body ?? validated.body);
    }, 'Copied after checking the latest server version and story permission.');
  };
  const draftAction = (draft: Draft, action: string, recipient?: string, storyId?: string) => {
    void withAction(async () => {
      if (draftEdits[draft.id] && draftEdits[draft.id].baseVersion !== draft.version) throw new Error('Review the changed draft before taking an outreach action.');
      await actions.actOnDraft(draft.id, {
        action: action as 'open_linkedin' | 'undo_open' | 'confirm_sent' | 'independent_email' | 'coordinate_followup' | 'approve_email' | 'regenerate',
        version: draft.version,
        ...(storyId ? { storyId } : {}),
        ...(recipient ? { recipient } : {}),
      });
      if (action === 'open_linkedin') setActionMessage('Demo state recorded: the fictional profile is marked opened. No profile was opened externally.');
      if (action === 'undo_open') setActionMessage('The demo opened state was undone.');
      if (action === 'confirm_sent') setActionMessage('Your confirmation is recorded separately from the opened state. No message was sent by RecruitFlow.');
      if (action === 'independent_email') setActionMessage('Independent email intent recorded. It remains unsent because no sender is connected.');
      if (action === 'coordinate_followup') setActionMessage('Coordinated follow-up intent recorded after your confirmed note. Nothing was sent.');
      if (action === 'approve_email') setActionMessage('Email approval is blocked without a connected sender.');
      if (action === 'regenerate') {
        setDraftEdits((previous) => {
          const { [draft.id]: removed, ...rest } = previous;
          void removed;
          return rest;
        });
        setActionMessage('Draft regenerated from the selected mentionable story.');
      }
    });
  };
  const resolvePerson = (person: Person, confirmed: boolean) => {
    void withAction(
      () => actions.resolvePerson(person.id, { confirmed }),
      confirmed ? 'Identity confirmed. The server will re-check whether this person can enter the queue.' : 'This person remains held and is excluded from the daily count.',
    );
  };

  const saveProfile = (profile: Profile) => {
    return withPageAction(() => actions.saveProfile(profile), 'Profile preferences saved. Schedule remains a saved preference, not a running scheduler.');
  };
  const submitForm = (data: ApplicationInput | { id?: string; company: string; team: string; product: string; notes: string }) => {
    if (form?.kind === 'application') {
      return withPageAction(() => actions.saveApplication(data as ApplicationInput), 'Application saved with its match explanation.').then((saved) => { if (saved) setForm(null); });
    } else {
      return withPageAction(() => actions.saveInterest(data as { id?: string; company: string; team: string; product: string; notes: string }), 'Interest saved separately from applications.').then((saved) => { if (saved) setForm(null); });
    }
  };
  const saveStory = (data: { id?: string; expectedVersion?: number; title: string; body: string; tags: string[]; permission: StoryInputPermission }) => {
    return withPageAction(() => actions.saveStory(data), 'Story saved. Drafts that used an edited source will be invalidated.').then((saved) => { if (saved) setForm(null); });
  };
  const deletePending = () => {
    if (!pendingDelete) return;
    const pending = pendingDelete;
    setPendingDelete(null);
    const task = pending.kind === 'story'
      ? () => actions.deleteStory(pending.id)
      : pending.kind === 'application'
        ? () => actions.deleteApplication(pending.id)
        : () => actions.deleteInterest(pending.id);
    void withPageAction(task, pending.kind === 'story' ? 'Story deleted. Any dependent draft has been invalidated.' : 'Record deleted.');
  };

  const uploadStories = async () => {
    setPageError('');
    setPageMessage('');
    try {
      const picker = await DocumentPicker.getDocumentAsync({
        type: ['text/plain', 'text/markdown', 'text/x-markdown', 'text/*'],
        multiple: true,
        copyToCacheDirectory: true,
      });
      if (picker.canceled) return;
      const assets = picker.assets ?? [];
      if (!assets.length) return;
      setBusy(true);
      for (const asset of assets) {
        if (!/\.(md|markdown|txt)$/i.test(asset.name)) throw new Error('Choose only .md, .markdown, or .txt files containing fictional input.');
        if ((asset.size ?? 0) > 400_000) throw new Error(`${asset.name} is too large. Each story supports up to 100,000 characters.`);
      }
      for (const asset of assets) {
        let contents: string;
        if (Platform.OS === 'web') {
          if (asset.file) contents = await asset.file.text();
          else {
            if (!/^(blob:|data:)/.test(asset.uri)) throw new Error('The browser did not provide a local file. Nothing was uploaded.');
            const response = await fetch(asset.uri);
            if (!response.ok) throw new Error(`Could not read ${asset.name} locally.`);
            contents = await response.text();
          }
        } else contents = await FileSystem.readAsStringAsync(asset.uri);
        if (!contents.trim()) throw new Error(`${asset.name} has no text.`);
        if (contents.length > 100_000) throw new Error(`${asset.name} exceeds 100,000 characters. Split it into multiple stories; it was not truncated.`);
        const title = asset.name.replace(/\.(md|markdown|txt)$/i, '').trim() || 'Imported story';
        await actions.saveStory({
          title: title.slice(0, 200),
          body: contents,
          tags: ['imported', 'fictional input'],
          permission: 'private',
        });
      }
      setPageMessage(`${assets.length} fictional text file${assets.length === 1 ? '' : 's'} saved as private-default stories. File contents were read locally before the story was saved to this demo session.`);
    } catch (error) {
      setPageError(getError(error));
    } finally {
      setBusy(false);
    }
  };

  const pageTitle = tab === 'queue' ? 'Morning desk' : tab === 'applications' ? 'Your landscape' : tab === 'profile' ? 'My profile' : 'How it works';

  if (loading) {
    return (
      <View style={styles.appRoot}>
        <View style={[styles.loadingScreen, { paddingTop: Platform.OS === 'web' ? Math.max(insets.top, 67) : insets.top, paddingBottom: Platform.OS === 'web' ? 34 : insets.bottom }]}><LoadingSkeleton /></View>
      </View>
    );
  }
  if (workspaceError || !workspace) {
    return (
      <View style={[styles.errorScreen, { paddingTop: Platform.OS === 'web' ? Math.max(insets.top, 67) : insets.top + 16 }]}>
        <BrandMark />
        <Text style={styles.errorScreenTitle}>The desk didn’t open.</Text>
        <Text style={styles.bodySmall}>{workspaceError ?? 'No demo workspace was returned.'}</Text>
        <Text style={styles.bodySmall}>Your private records are not used as a fallback. The demo needs its own server session.</Text>
        <Button label="Try again" onPress={() => void refresh()} icon="refresh-cw" testID="retry-demo-boot" />
      </View>
    );
  }

  const rightContent = tab === 'queue' ? (
    <QueueScreen
      workspace={workspace}
      wide={wide}
      selectedId={selectedPersonId}
      setSelectedId={setSelectedPersonId}
      query={filterQuery}
      setQuery={setFilterQuery}
      onRun={runNow}
      runDisabled={runDisabled}
      draftEdits={draftEdits}
      onEditDraft={updateDraftEdit}
      onSaveDraft={saveDraft}
      onCopyDraft={copyDraft}
      onDiscardDraft={(id) => setDraftEdits(previous => {
        const { [id]: removed, ...rest } = previous;
        void removed;
        return rest;
      })}
      onDraftAction={draftAction}
      onResolve={resolvePerson}
      onRemoveSource={(story) => setPendingDelete({ kind: 'story', id: story.id, label: story.title })}
      recipients={recipients}
      setRecipients={(id, value) => setRecipients((previous) => ({ ...previous, [id]: value }))}
      busy={busy}
      message={actionMessage}
      error={actionError}
      clearMessage={() => setActionMessage('')}
      onSample={(input) => { void withAction(() => actions.sampleAction(input), 'Fictional choice saved. Source and draft versions were rechecked.'); }}
    />
  ) : tab === 'applications' ? (
    <LandscapeScreen workspace={workspace} onForm={form => {
      if (workspace.inputPolicy !== 'sample_only') { setForm(form); return; }
      if (form.kind === 'application') void withPageAction(() => actions.sampleAction({ action: 'application', choice: form.item ? 'withdraw' : 'add', entityId: form.item?.id, expectedVersion: form.item?.version }), 'Fictional application saved.');
      else if (form.kind === 'interest') void withPageAction(() => actions.sampleAction({ action: 'interest', choice: 'add' }), 'Fictional interest saved, separately from applications.');
    }} onDelete={setPendingDelete} />
  ) : tab === 'profile' ? (
    workspace.inputPolicy === 'sample_only' ? <SampleProfile workspace={workspace} busy={busy}
      onChoice={input => { void withPageAction(() => actions.sampleAction(input), 'Fictional choice saved. Dependent drafts were revalidated.'); }}
      onDelete={story => setPendingDelete({ kind: 'story', id: story.id, label: story.title })} /> : <ProfileScreen
      workspace={workspace}
      onSaveProfile={saveProfile}
      onStoryForm={(item) => setForm({ kind: 'story', item })}
      onDelete={setPendingDelete}
      onUpload={uploadStories}
      profileBusy={busy}
    />
  ) : (
    <ActivityScreen workspace={workspace} onRetry={(id) => { void withPageAction(() => retryRun(id), 'Retry started on the same run. Previously saved work is retained.'); }} retryBusy={busy} advanceError={advancementError} onFailureDemo={() => setConfirmFailureDemo(true)} failureBusy={busy} />
  );

  return (
    <View style={styles.appRoot}>
      {wide ? (
        <View style={styles.desktopShell}>
          <SideRail tab={tab} setTab={(value) => { setTab(value); setSelectedPersonId(''); }} onPrivate={() => router.push('/private')} onRunNow={runNow} disabled={runDisabled} daily={workspace.daily} topInset={insets.top} />
          <View style={styles.desktopMain}>
            <View style={[styles.desktopTopBar, { paddingTop: Platform.OS === 'web' ? 67 : 0 }]}>
              <View><Text style={styles.desktopTitle}>{pageTitle}</Text><Text style={styles.desktopSub}>A thoughtful desk for the next right conversation.</Text></View>
              <View style={styles.desktopTopRight}>
                <View style={styles.demoLabel}><View style={styles.liveDot} /><Text style={styles.demoLabelText}>FICTIONAL DEMO</Text></View>
                <IconButton label="Refresh demo workspace" icon="refresh-cw" onPress={() => void refresh()} testID="refresh-desktop-workspace" />
                <Pressable accessibilityRole="button" testID="private-workspace-desktop" onPress={() => router.push('/private')} style={styles.desktopPrivate}><TinyIcon name="lock" size={14} /><Text style={styles.desktopPrivateText}>Private</Text></Pressable>
              </View>
            </View>
            {pageMessage || pageError ? <PageBanner message={pageMessage} error={pageError} onDismiss={() => { setPageMessage(''); setPageError(''); }} /> : null}
            {rightContent}
          </View>
        </View>
      ) : (
        <>
          <AppHeader tab={tab} onPrivate={() => router.push('/private')} onRefresh={() => void refresh()} runNow={runNow} disabled={runDisabled} daily={workspace.daily} insetsTop={insets.top} />
          {pageMessage || pageError ? <PageBanner message={pageMessage} error={pageError} onDismiss={() => { setPageMessage(''); setPageError(''); }} /> : null}
          <View style={styles.mobileMain}>
            {rightContent}
          </View>
          {tab === 'queue' && selectedPersonId ? null : <BottomTabs tab={tab} setTab={(value) => { setTab(value); setSelectedPersonId(''); }} insetsBottom={insets.bottom} />}
        </>
      )}
      {form?.kind === 'application' ? <ApplicationForm item={form.item} onSave={submitForm} onCancel={() => setForm(null)} busy={busy} /> : null}
      {form?.kind === 'interest' ? <InterestForm item={form.item} onSave={submitForm} onCancel={() => setForm(null)} busy={busy} /> : null}
      {form?.kind === 'story' ? <StoryForm item={form.item} onSave={saveStory} onCancel={() => setForm(null)} busy={busy} /> : null}
      {pendingDelete ? <ConfirmDelete pending={pendingDelete} onCancel={() => setPendingDelete(null)} onConfirm={deletePending} /> : null}
      {confirmFailureDemo ? (
        <FailureDemoConfirm
          busy={busy}
          onCancel={() => setConfirmFailureDemo(false)}
          onConfirm={() => {
            setBusy(true);
            void createFreshFailureDemo().then(() => {
              setConfirmFailureDemo(false);
              setSelectedPersonId('');
              setTab('activity');
              setPageMessage('Six fictional people, nine channel messages. The run pauses after seven persisted messages.');
            }).catch((cause) => setPageError(getError(cause))).finally(() => setBusy(false));
          }}
        />
      ) : null}
    </View>
  );
}

function PageBanner({ message, error, onDismiss }: { message: string; error: string; onDismiss: () => void }) {
  return (
    <View style={[styles.pageBanner, error ? styles.pageBannerError : styles.pageBannerSuccess]}>
      <TinyIcon name={error ? 'alert-circle' : 'check-circle'} color={error ? C.destructive : '#287555'} size={15} />
      <Text style={[styles.pageBannerText, error && styles.errorText]}>{error || message}</Text>
      <IconButton label="Dismiss message" icon="x" onPress={onDismiss} />
    </View>
  );
}

function FloatingRunNote({ saved, target, onPress }: { saved: number; target: number; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" testID="active-run-pill" onPress={onPress} style={styles.floatingRun}>
      <View style={styles.liveDot} />
      <Text style={styles.floatingRunText}>Server run · {saved}/{target} saved</Text>
      <TinyIcon name="arrow-right" color={C.lime} size={14} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  appRoot: { flex: 1, backgroundColor: C.background, minHeight: '100%' },
  desktopShell: { flex: 1, flexDirection: 'row', minHeight: '100%' },
  rail: { width: 244, backgroundColor: C.pine, paddingTop: 30, paddingHorizontal: 18, paddingBottom: 18, minHeight: '100%', justifyContent: 'flex-start' },
  railBrand: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingLeft: 3, marginBottom: 50 },
  brandMark: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: C.lime },
  brandMarkSmall: { width: 34, height: 34, borderRadius: 11 },
  markText: { color: C.pine, fontFamily: 'Geist_700Bold', fontSize: 22, letterSpacing: -7, marginRight: 7, marginTop: -2 },
  markTextSmall: { fontSize: 19 },
  railName: { color: '#F7F6ED', fontFamily: 'Geist_600SemiBold', fontSize: 16, letterSpacing: -0.3 },
  railSub: { color: '#AABBB0', fontFamily: 'IBMPlexMono_400Regular', fontSize: 8, letterSpacing: 0.7, marginTop: 4 },
  railLabel: { color: C.onPineMuted, fontFamily: 'IBMPlexMono_500Medium', fontSize: 10, letterSpacing: 1.3, marginLeft: 10, marginBottom: 12 },
  railNav: { gap: 5 },
  railNavItem: { minHeight: 48, flexDirection: 'row', gap: 12, alignItems: 'center', paddingHorizontal: 12, borderRadius: 13, position: 'relative' },
  railNavActive: { backgroundColor: C.mint },
  railNavText: { color: '#C2CEC6', fontFamily: 'Geist_500Medium', fontSize: 12.5, flex: 1 },
  railNavTextActive: { color: C.pine, fontFamily: 'Geist_600SemiBold' },
  railActiveBar: { height: 19, width: 3, backgroundColor: '#93B83F', position: 'absolute', left: 0, borderRadius: 3 },
  railPressed: { opacity: 0.78 },
  railSpacer: { flex: 1, minHeight: 45 },
  railRunCard: { padding: 16, backgroundColor: '#21473C', borderRadius: 18, borderWidth: 1, borderColor: '#31584B', marginBottom: 18 },
  railLabelLight: { color: '#A4B8AB', fontFamily: 'IBMPlexMono_500Medium', fontSize: 9, letterSpacing: 1.2 },
  railRemaining: { marginTop: 10, color: '#F5F4E9', fontFamily: 'InstrumentSerif_400Regular', fontSize: 42, lineHeight: 46 },
  railOutOf: { color: '#A9BCAF', fontFamily: 'Geist_400Regular', fontSize: 14 },
  railDescription: { color: '#B2C2B8', fontFamily: 'Geist_400Regular', fontSize: 11, marginTop: 2 },
  railRunButton: { minHeight: 42, backgroundColor: C.lime, borderRadius: 12, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16 },
  railRunButtonText: { color: C.pine, fontFamily: 'Geist_600SemiBold', fontSize: 12 },
  railPrivate: { minHeight: 45, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, gap: 10, borderTopWidth: 1, borderTopColor: '#335346' },
  railPrivateText: { color: '#D4DDD5', fontFamily: 'Geist_500Medium', fontSize: 12 },
  railFooter: { color: C.onPineMuted, fontFamily: 'IBMPlexMono_400Regular', fontSize: 10, letterSpacing: 0.9, paddingHorizontal: 10, paddingTop: 14 },
  desktopMain: { flex: 1, backgroundColor: C.background, minWidth: 0 },
  desktopTopBar: { minHeight: 92, paddingHorizontal: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: C.border, backgroundColor: '#F7F5ED' },
  desktopTitle: { fontFamily: 'InstrumentSerif_400Regular', fontSize: 34, color: C.foreground, lineHeight: 38 },
  desktopSub: { fontFamily: 'Geist_400Regular', color: C.mutedForeground, fontSize: 12, marginTop: 3 },
  desktopTopRight: { flexDirection: 'row', alignItems: 'center', gap: 13 },
  demoLabel: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20, backgroundColor: '#E7E8DC' },
  demoLabelText: { color: C.pine, fontFamily: 'IBMPlexMono_500Medium', fontSize: 9, letterSpacing: 0.6 },
  desktopPrivate: { minHeight: 40, paddingHorizontal: 12, borderWidth: 1, borderColor: C.border, borderRadius: 12, flexDirection: 'row', gap: 7, alignItems: 'center', backgroundColor: C.panel },
  desktopPrivateText: { color: C.pine, fontFamily: 'Geist_600SemiBold', fontSize: 11 },
  mobileHeader: { backgroundColor: C.pine, paddingHorizontal: 18, paddingBottom: 12, zIndex: 1 },
  headerBrandLine: { minHeight: 40, flexDirection: 'row', alignItems: 'center' },
  headerBrandWords: { marginLeft: 10, flex: 1 },
  brandName: { color: '#F3F2E9', fontFamily: 'Geist_600SemiBold', fontSize: 14 },
  brandSub: { color: '#AFC1B5', fontFamily: 'InstrumentSerif_400Regular', fontSize: 18, lineHeight: 20, marginTop: -1 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headerAvatar: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: '#284D40' },
  headerRunLine: { minHeight: 34, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 9 },
  headerNotice: { color: '#B9C8BD', fontFamily: 'IBMPlexMono_400Regular', fontSize: 8, letterSpacing: 0.6 },
  runPill: { minHeight: 30, borderRadius: 20, paddingHorizontal: 10, backgroundColor: C.lime, flexDirection: 'row', alignItems: 'center', gap: 6 },
  runPillText: { color: C.pine, fontFamily: 'Geist_600SemiBold', fontSize: 10 },
  mobileMain: { flex: 1, minHeight: 0 },
  bottomNav: { position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: C.pine, flexDirection: 'row', paddingTop: 8, paddingHorizontal: 4, borderTopWidth: 1, borderTopColor: '#345449', zIndex: 2 },
  bottomNavItem: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 48 },
  bottomNavText: { color: '#B7C5BD', fontFamily: 'Geist_500Medium', fontSize: 9 },
  bottomNavTextActive: { color: C.lime },
  queueWorkspace: { flex: 1, minHeight: 0, paddingHorizontal: 14, paddingTop: 14, paddingBottom: 88 },
  queueWorkspaceDetail: { paddingBottom: 12 },
  queueWorkspaceWide: { flexDirection: 'row', paddingHorizontal: 22, paddingTop: 20, paddingBottom: 20, gap: 15 },
  queueListColumn: { flex: 1, minHeight: 0 },
  queueListColumnWide: { flex: 0.92, minWidth: 300, maxWidth: 410 },
  queueListCard: { flex: 1, backgroundColor: C.panel, borderRadius: 22, borderWidth: 1, borderColor: C.border, overflow: 'hidden', minHeight: 0 },
  queueListHead: { minHeight: 95, paddingHorizontal: 18, paddingTop: 16, paddingBottom: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  eyebrow: { color: C.mutedForeground, fontFamily: 'IBMPlexMono_500Medium', fontSize: 9, letterSpacing: 1.2 },
  listTitle: { color: C.foreground, fontFamily: 'InstrumentSerif_400Regular', fontSize: 30, lineHeight: 34, marginTop: 2 },
  bodySmall: { color: C.mutedForeground, fontFamily: 'Geist_400Regular', fontSize: 13, lineHeight: 19 },
  listCount: { width: 40, height: 40, borderRadius: 14, backgroundColor: C.mint, alignItems: 'center', justifyContent: 'center' },
  listCountText: { color: C.pine, fontFamily: 'IBMPlexMono_500Medium', fontSize: 13 },
  searchBox: { minHeight: 43, marginHorizontal: 15, marginBottom: 8, paddingHorizontal: 11, borderRadius: 12, borderWidth: 1, borderColor: C.border, backgroundColor: C.background, flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchInput: { flex: 1, minHeight: 41, padding: 0, color: C.foreground, fontFamily: 'Geist_400Regular', fontSize: 12 },
  peopleScroll: { flex: 1, minHeight: 0 },
  peopleContent: { paddingHorizontal: 9, paddingBottom: 10 },
  personRow: { flexDirection: 'row', alignItems: 'center', minHeight: 78, padding: 10, marginBottom: 4, borderRadius: 15, gap: 11, backgroundColor: 'transparent', borderWidth: 1, borderColor: 'transparent' },
  personRowSelected: { backgroundColor: C.mint, borderColor: '#CEE7D8' },
  rowPressed: { backgroundColor: '#EDF3E7' },
  personTextCol: { flex: 1, minWidth: 0 },
  personTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  personName: { color: C.foreground, fontFamily: 'Geist_600SemiBold', fontSize: 14, flexShrink: 1 },
  personMeta: { color: C.mutedForeground, fontFamily: 'Geist_400Regular', fontSize: 10.5, marginTop: 3 },
  personBottomLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 },
  personSkill: { color: C.mutedForeground, fontFamily: 'Geist_500Medium', fontSize: 11, flex: 1 },
  channelMarks: { flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 5 },
  linkedinMark: { color: C.mutedForeground, fontFamily: 'Geist_700Bold', fontSize: 11 },
  avatar: { alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  avatarText: { color: C.pine, fontFamily: 'Geist_600SemiBold' },
  selectedChevron: { width: 22, alignItems: 'center' },
  tag: { minHeight: 20, paddingHorizontal: 7, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  tagNeutral: { backgroundColor: '#EBEAE1' },
  tagMint: { backgroundColor: '#D9F0E4' },
  tagAmber: { backgroundColor: '#F6EBD0' },
  tagRose: { backgroundColor: '#F6E4E0' },
  tagText: { color: C.pine, fontFamily: 'IBMPlexMono_500Medium', fontSize: 8, letterSpacing: 0.35 },
  listEmpty: { minHeight: 150, alignItems: 'center', justifyContent: 'center', gap: 10 },
  listFoot: { minHeight: 47, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 7, borderTopWidth: 1, borderTopColor: C.border },
  liveDot: { width: 7, height: 7, borderRadius: 7, backgroundColor: '#8EAE49' },
  listFootText: { flex: 1, color: C.mutedForeground, fontFamily: 'IBMPlexMono_400Regular', fontSize: 8, letterSpacing: 0.4 },
  listRunAction: { minHeight: 37, justifyContent: 'center', paddingHorizontal: 8 },
  listRunText: { color: C.pine, fontFamily: 'Geist_600SemiBold', fontSize: 11 },
  listRunMuted: { color: C.mutedForeground },
  composerColumn: { flex: 1, minWidth: 0, minHeight: 0 },
  composerCard: { flex: 1, minHeight: 0, backgroundColor: C.panel, borderRadius: 22, borderWidth: 1, borderColor: C.border, overflow: 'hidden' },
  composerScroll: { flex: 1 },
  composerContent: { padding: 17, paddingBottom: 24, gap: 14 },
  detailBack: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 7 },
  detailBackText: { color: C.pine, fontFamily: 'Geist_600SemiBold', fontSize: 12 },
  composerHeader: { minHeight: 65, flexDirection: 'row', alignItems: 'center', gap: 11 },
  composerPerson: { flex: 1, minWidth: 0 },
  composerName: { color: C.foreground, fontFamily: 'InstrumentSerif_400Regular', fontSize: 29, lineHeight: 32, marginTop: 2 },
  matchBadge: { width: 47, height: 47, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F1F0E6', borderRadius: 15 },
  matchValue: { color: C.pine, fontFamily: 'IBMPlexMono_500Medium', fontSize: 14 },
  matchLabel: { color: C.mutedForeground, fontFamily: 'IBMPlexMono_400Regular', fontSize: 6.5, letterSpacing: 0.5, marginTop: 2 },
  roleContext: { padding: 13, backgroundColor: '#F3F4EA', borderWidth: 1, borderColor: '#E7E9DA', borderRadius: 16 },
  contextTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  contextLabel: { color: C.pine, fontFamily: 'IBMPlexMono_500Medium', fontSize: 8.5, letterSpacing: 0.8 },
  contextBody: { color: '#465B4F', fontFamily: 'Geist_400Regular', fontSize: 11.5, lineHeight: 17, marginTop: 7 },
  contextSkill: { borderTopWidth: 1, borderTopColor: '#DDE1D2', flexDirection: 'row', justifyContent: 'space-between', paddingTop: 8, marginTop: 8, gap: 8 },
  contextSkillText: { color: C.mutedForeground, fontFamily: 'IBMPlexMono_400Regular', fontSize: 8 },
  contextSkillValue: { flex: 1, textAlign: 'right', color: C.pine, fontFamily: 'Geist_600SemiBold', fontSize: 10.5 },
  channelSummary: { padding: 12, backgroundColor: '#FAFAF5', borderRadius: 14, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#EFEEE6', gap: 8 },
  channelSummaryLeft: { flex: 1 },
  channelSummaryTitle: { color: C.foreground, fontFamily: 'Geist_600SemiBold', fontSize: 11.5 },
  channelSummaryDetail: { color: C.mutedForeground, fontFamily: 'Geist_400Regular', fontSize: 10, lineHeight: 15, marginTop: 3 },
  channelPills: { gap: 4, alignItems: 'flex-end' },
  heldPanel: { padding: 14, backgroundColor: '#FBF5E5', borderColor: '#EFDDAF', borderWidth: 1, borderRadius: 16, gap: 11 },
  heldTop: { flexDirection: 'row', gap: 10 },
  heldIcon: { width: 32, height: 32, borderRadius: 11, backgroundColor: '#F5E8C7', alignItems: 'center', justifyContent: 'center' },
  heldText: { flex: 1 },
  heldTitle: { color: '#684A16', fontFamily: 'Geist_600SemiBold', fontSize: 12.5, marginBottom: 4 },
  sourceCompare: { padding: 10, borderRadius: 12, backgroundColor: '#FFFCF4', borderWidth: 1, borderColor: '#F1E4C3' },
  sourceCompareTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sourceLabel: { color: '#826326', fontFamily: 'IBMPlexMono_500Medium', fontSize: 8, letterSpacing: 0.8 },
  sourceDate: { color: C.mutedForeground, fontFamily: 'IBMPlexMono_400Regular', fontSize: 8 },
  sourceEmployer: { color: C.foreground, fontFamily: 'Geist_600SemiBold', fontSize: 11, marginVertical: 4 },
  heldActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  draftHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  draftHeadLeft: { gap: 2 },
  sectionTitleSmall: { color: C.foreground, fontFamily: 'InstrumentSerif_400Regular', fontSize: 24, lineHeight: 27 },
  provenance: { borderRadius: 15, borderWidth: 1, borderColor: '#DCE9DF', backgroundColor: '#F2F8F3', padding: 11 },
  provenanceTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sourceIcon: { width: 27, height: 27, borderRadius: 9, backgroundColor: '#DDEEE3', alignItems: 'center', justifyContent: 'center' },
  provenanceText: { flex: 1 },
  provenanceLabel: { color: C.mutedForeground, fontFamily: 'IBMPlexMono_500Medium', fontSize: 10, letterSpacing: 0.7 },
  provenanceTitle: { color: C.pine, fontFamily: 'Geist_600SemiBold', fontSize: 11, marginTop: 2 },
  provenanceFact: { color: '#425B4D', fontFamily: 'InstrumentSerif_400Regular', fontSize: 18, lineHeight: 22, marginTop: 10 },
  provenanceBottom: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, marginTop: 9 },
  sourceVersion: { color: '#61766A', fontFamily: 'IBMPlexMono_400Regular', fontSize: 8 },
  sourceTags: { flex: 1, textAlign: 'right', color: '#61766A', fontFamily: 'Geist_500Medium', fontSize: 8.5 },
  provenanceReason: { color: C.mutedForeground, fontFamily: 'Geist_400Regular', fontSize: 9.5, marginTop: 7 },
  fieldLabel: { color: C.mutedForeground, fontFamily: 'IBMPlexMono_500Medium', fontSize: 8.5, letterSpacing: 0.75 },
  textArea: { minHeight: 100, borderRadius: 14, borderWidth: 1, borderColor: C.border, backgroundColor: '#FBFAF5', padding: 13, color: C.foreground, fontFamily: 'Geist_400Regular', fontSize: 12, lineHeight: 18 },
  linkedinEditor: { minHeight: 124 },
  composerActionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 7 },
  characterCount: { marginRight: 'auto', color: C.mutedForeground, fontFamily: 'IBMPlexMono_400Regular', fontSize: 8 },
  linkedinCard: { borderWidth: 1, borderColor: '#DDE1DD', backgroundColor: '#FAFBF9', borderRadius: 15, padding: 12, gap: 12 },
  linkedinCardTop: { flexDirection: 'row', gap: 9 },
  linkedinBadge: { width: 29, height: 29, borderRadius: 9, backgroundColor: '#DCE6E1', alignItems: 'center', justifyContent: 'center' },
  linkedinBadgeText: { color: C.pine, fontFamily: 'Geist_700Bold', fontSize: 12 },
  linkedinCopy: { flex: 1, gap: 3 },
  linkedinTitle: { color: C.foreground, fontFamily: 'Geist_600SemiBold', fontSize: 11.5 },
  openedState: { minHeight: 42, paddingHorizontal: 9, backgroundColor: C.mint, borderRadius: 10, flexDirection: 'row', alignItems: 'center', gap: 7 },
  openedDot: { width: 7, height: 7, borderRadius: 5, backgroundColor: '#4D916E' },
  openedText: { flex: 1, color: '#315B47', fontFamily: 'Geist_500Medium', fontSize: 10 },
  sentState: { gap: 7, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  sentText: { color: '#315B47', fontFamily: 'Geist_500Medium', fontSize: 10, flex: 1 },
  emailCard: { borderWidth: 1, borderColor: '#E6E3D7', backgroundColor: '#FDFCF8', borderRadius: 15, overflow: 'hidden' },
  emailHeader: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 12 },
  emailHeaderIcon: { width: 31, height: 31, borderRadius: 10, backgroundColor: '#ECEFE1', alignItems: 'center', justifyContent: 'center' },
  emailHeaderCopy: { flex: 1 },
  emailTitle: { color: C.foreground, fontFamily: 'Geist_600SemiBold', fontSize: 11.5 },
  emailBodyWrap: { padding: 12, paddingTop: 0, gap: 9, borderTopWidth: 1, borderTopColor: C.border },
  emailEditor: { minHeight: 140 },
  senderUnavailable: { flexDirection: 'row', gap: 8, padding: 10, backgroundColor: '#FBF4E2', borderRadius: 11, alignItems: 'flex-start' },
  senderText: { flex: 1, color: '#775A22', fontFamily: 'Geist_500Medium', fontSize: 10, lineHeight: 15 },
  emailGuard: { color: C.mutedForeground, fontFamily: 'Geist_400Regular', fontSize: 9.5, lineHeight: 14 },
  emailIntentRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  invalidPanel: { padding: 10, borderRadius: 12, backgroundColor: C.rose, flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  replaceRow: { borderWidth: 1, borderColor: C.border, backgroundColor: '#FBFAF4', padding: 11, borderRadius: 14, gap: 8 },
  selectWrap: { marginTop: -4 },
  storyChoice: { minHeight: 50, borderWidth: 1, borderColor: C.border, padding: 8, borderRadius: 11, flexDirection: 'row', alignItems: 'center', gap: 9 },
  storyChoiceSelected: { borderColor: '#9FBE93', backgroundColor: C.mint },
  choiceDot: { width: 15, height: 15, borderRadius: 8, borderWidth: 1, borderColor: '#9AA89F' },
  choiceDotSelected: { backgroundColor: '#63966F', borderColor: '#63966F' },
  choiceCopy: { flex: 1 },
  choiceTitle: { color: C.foreground, fontFamily: 'Geist_600SemiBold', fontSize: 10.5 },
  successNote: { minHeight: 42, paddingHorizontal: 10, borderRadius: 10, backgroundColor: '#E3F2E6', flexDirection: 'row', alignItems: 'center', gap: 7 },
  successText: { color: '#315B47', fontFamily: 'Geist_500Medium', fontSize: 10, flex: 1 },
  errorNote: { padding: 11, borderRadius: 11, backgroundColor: '#F6E7E2', flexDirection: 'row', alignItems: 'flex-start', gap: 7 },
  errorText: { color: C.destructive, fontFamily: 'Geist_500Medium', fontSize: 10.5, lineHeight: 16, flex: 1 },
  button: { minHeight: 44, paddingHorizontal: 13, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  buttonPrimary: { backgroundColor: C.pine },
  buttonSecondary: { borderWidth: 1, borderColor: C.border, backgroundColor: '#FBFAF5' },
  buttonSmall: { minHeight: 44, paddingHorizontal: 10, borderRadius: 10 },
  buttonText: { color: C.primaryForeground, fontFamily: 'Geist_600SemiBold', fontSize: 11 },
  buttonTextSecondary: { color: C.pine },
  buttonTextSmall: { fontSize: 10 },
  pressed: { opacity: 0.8, transform: [{ scale: 0.985 }] },
  disabled: { opacity: 0.45 },
  iconButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  pageContent: { padding: 24, paddingBottom: 110, maxWidth: 1180, width: '100%', alignSelf: 'center', gap: 17 },
  pageScroll: { flex: 1 },
  pageHeadingLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 15 },
  sectionHeading: { flex: 1, flexBasis: 260, minWidth: 0, gap: 5, maxWidth: 680 },
  sectionTitle: { color: C.foreground, fontFamily: 'InstrumentSerif_400Regular', fontSize: 40, lineHeight: 44 },
  body: { color: C.mutedForeground, fontFamily: 'Geist_400Regular', fontSize: 13, lineHeight: 20 },
  panel: { backgroundColor: C.panel, borderWidth: 1, borderColor: C.border, borderRadius: 21, padding: 18, gap: 12 },
  panelTitle: { color: C.foreground, fontFamily: 'Geist_600SemiBold', fontSize: 14 },
  emptyPanel: { minHeight: 215, alignItems: 'flex-start', justifyContent: 'center', padding: 24, gap: 12 },
  emptyGlyph: { width: 42, height: 42, borderRadius: 14, backgroundColor: C.mint, alignItems: 'center', justifyContent: 'center' },
  landscapeIntro: { minHeight: 98, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 13, backgroundColor: C.pine, borderRadius: 18, gap: 17 },
  statBlock: { flex: 1, gap: 5 },
  statLabel: { color: '#ADC0B3', fontFamily: 'IBMPlexMono_500Medium', fontSize: 8, letterSpacing: 0.7 },
  statValue: { color: '#F7F5EC', fontFamily: 'InstrumentSerif_400Regular', fontSize: 31, lineHeight: 33 },
  statDetail: { color: '#B8C7BD', fontFamily: 'Geist_400Regular', fontSize: 9, lineHeight: 13 },
  statDivider: { width: 1, height: 48, backgroundColor: '#3B5C50' },
  segmented: { minHeight: 45, padding: 4, flexDirection: 'row', borderRadius: 14, backgroundColor: '#E9E8DF', alignSelf: 'flex-start' },
  segment: { minWidth: 148, paddingHorizontal: 13, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  segmentActive: { backgroundColor: C.panel, shadowColor: '#172F26', shadowOpacity: 0.08, shadowRadius: 7, shadowOffset: { width: 0, height: 3 } },
  segmentText: { color: C.mutedForeground, fontFamily: 'Geist_500Medium', fontSize: 11 },
  segmentTextActive: { color: C.pine, fontFamily: 'Geist_600SemiBold' },
  segmentCount: { color: '#7C8E81', fontFamily: 'IBMPlexMono_400Regular', fontSize: 9 },
  recordsList: { flexDirection: 'row', flexWrap: 'wrap', gap: 13 },
  recordCard: { flex: 1, minWidth: 320, maxWidth: 560 },
  recordTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  recordLogo: { width: 40, height: 40, borderRadius: 13, backgroundColor: '#E3ECE3', alignItems: 'center', justifyContent: 'center' },
  interestLogo: { backgroundColor: '#E5EADB' },
  recordInitial: { color: C.pine, fontFamily: 'Geist_600SemiBold', fontSize: 12 },
  recordCopy: { flex: 1, minWidth: 0, gap: 3 },
  recordName: { color: C.foreground, fontFamily: 'Geist_600SemiBold', fontSize: 13 },
  recordDescription: { color: '#65746B', fontFamily: 'Geist_400Regular', fontSize: 11, lineHeight: 17 },
  recordMatch: { backgroundColor: '#F0F4E5', borderRadius: 10, padding: 9, flexDirection: 'row', gap: 7, alignItems: 'flex-start' },
  recordMatchText: { color: '#526644', fontFamily: 'Geist_500Medium', fontSize: 10, lineHeight: 15, flex: 1 },
  recordFooter: { minHeight: 35, borderTopWidth: 1, borderTopColor: C.border, paddingTop: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  recordDate: { color: C.mutedForeground, fontFamily: 'IBMPlexMono_400Regular', fontSize: 8, letterSpacing: 0.4 },
  recordActions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  recordUrl: { color: C.mutedForeground, fontFamily: 'Geist_400Regular', fontSize: 8, maxWidth: 120 },
  profileSectionHeading: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10 },
  sectionIcon: { width: 34, height: 34, borderRadius: 11, backgroundColor: C.mint, alignItems: 'center', justifyContent: 'center' },
  profileHeadingCopy: { flex: 1, gap: 3 },
  input: { minHeight: 44, borderWidth: 1, borderColor: C.border, borderRadius: 12, paddingHorizontal: 12, backgroundColor: '#FBFAF5', color: C.foreground, fontFamily: 'Geist_400Regular', fontSize: 12 },
  profileFacts: { minHeight: 110 },
  roleTextArea: { minHeight: 78 },
  docControls: { gap: 8 },
  documentCard: { minHeight: 62, borderWidth: 1, borderColor: C.border, borderRadius: 13, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, gap: 9, backgroundColor: '#FBFAF6' },
  docIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: '#EDEDE5', alignItems: 'center', justifyContent: 'center' },
  docCopy: { flex: 1, minWidth: 0, gap: 3 },
  docTitle: { color: C.foreground, fontFamily: 'Geist_600SemiBold', fontSize: 11 },
  uploadLock: { flexDirection: 'row', gap: 8, padding: 10, backgroundColor: '#FBF5E5', borderRadius: 11, alignItems: 'flex-start' },
  uploadLockText: { color: '#775A22', fontFamily: 'Geist_500Medium', fontSize: 10, lineHeight: 15, flex: 1 },
  storyLibraryHeading: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  storyUploadBox: { padding: 12, borderRadius: 13, borderWidth: 1, borderColor: '#DCE8DC', backgroundColor: '#F2F7F1', gap: 8 },
  storyUploadCopy: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  storyUploadText: { color: C.pine, fontFamily: 'Geist_600SemiBold', fontSize: 11, flex: 1 },
  storyUploadNote: { color: C.mutedForeground, fontFamily: 'Geist_400Regular', fontSize: 9.5, lineHeight: 14 },
  storyEmpty: { padding: 13, borderWidth: 1, borderColor: C.border, borderStyle: 'dashed', borderRadius: 12 },
  storyRow: { padding: 11, borderRadius: 13, borderWidth: 1, borderColor: C.border, flexDirection: 'row', alignItems: 'flex-start', gap: 5 },
  storyRowMain: { flex: 1, minWidth: 0, flexDirection: 'row', gap: 9 },
  storyBook: { width: 30, height: 30, borderRadius: 10, backgroundColor: C.mint, alignItems: 'center', justifyContent: 'center' },
  storyRowText: { flex: 1, minWidth: 0, gap: 5 },
  storyTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  storyTitle: { color: C.foreground, fontFamily: 'Geist_600SemiBold', fontSize: 11, flexShrink: 1 },
  storyExcerpt: { color: C.mutedForeground, fontFamily: 'Geist_400Regular', fontSize: 9.5, lineHeight: 14 },
  storyTags: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  storyTag: { color: C.mutedForeground, fontFamily: 'Geist_500Medium', fontSize: 11 },
  storyRowActions: { flexDirection: 'row' },
  preferenceGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  preferenceInputCol: { flex: 1, minWidth: 170, gap: 6 },
  channelSettingRow: { flexDirection: 'row', gap: 7 },
  channelSetting: { minHeight: 38, minWidth: 82, borderRadius: 11, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  channelSettingSelected: { borderColor: '#A1BE91', backgroundColor: C.mint },
  channelSettingText: { color: C.mutedForeground, fontFamily: 'Geist_500Medium', fontSize: 10.5 },
  channelSettingTextSelected: { color: C.pine, fontFamily: 'Geist_600SemiBold' },
  schedulePending: { minHeight: 61, padding: 10, borderRadius: 12, backgroundColor: '#FBF4E2', flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 3 },
  scheduleBadge: { width: 31, height: 31, borderRadius: 10, backgroundColor: '#F2E7CA', alignItems: 'center', justifyContent: 'center' },
  scheduleTitle: { color: '#75571E', fontFamily: 'Geist_600SemiBold', fontSize: 10.5 },
  activityGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 13 },
  activityHeaderActions: { flexDirection: 'row', flexWrap: 'wrap', maxWidth: '100%', flexShrink: 1, justifyContent: 'flex-end', gap: 7 },
  runSummaryCard: { flex: 1.4, flexBasis: 320, minWidth: 0, maxWidth: '100%' },
  attemptCard: { flex: 0.9, minWidth: 270 },
  runSummaryHeader: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  runNumbers: { minHeight: 87, backgroundColor: C.pine, borderRadius: 14, paddingHorizontal: 15, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', gap: 12 },
  runNumber: { flex: 1, minWidth: 0, alignItems: 'center', gap: 3 },
  runNumberBig: { color: '#F6F4EA', fontFamily: 'InstrumentSerif_400Regular', fontSize: 31, lineHeight: 34 },
  runMetricLabel: { color: '#E7F1E7', fontFamily: 'Geist_400Regular', fontSize: 11, lineHeight: 17, flexShrink: 1 },
  runNumberDivider: { height: 39, width: 1, backgroundColor: '#456354' },
  runSummaryFooter: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  attemptCount: { color: C.pine, fontFamily: 'IBMPlexMono_500Medium', fontSize: 10 },
  recoveryCallout: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', backgroundColor: '#FBF4E2', borderRadius: 10, padding: 9 },
  attemptRow: { minHeight: 51, flexDirection: 'row', alignItems: 'center', gap: 9, borderTopWidth: 1, borderTopColor: C.border, paddingTop: 7 },
  attemptNumber: { width: 29, height: 29, borderRadius: 10, backgroundColor: '#F1EBD9', alignItems: 'center', justifyContent: 'center' },
  attemptNumberDone: { backgroundColor: C.mint },
  attemptNumberText: { color: C.pine, fontFamily: 'IBMPlexMono_500Medium', fontSize: 11 },
  attemptCopy: { flex: 1, gap: 2 },
  attemptTitle: { color: C.foreground, fontFamily: 'Geist_600SemiBold', fontSize: 10.5 },
  timelinePanel: { padding: 0, overflow: 'hidden' },
  timelineHeader: { minHeight: 68, padding: 17, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderBottomWidth: 1, borderBottomColor: C.border },
  runStepRow: { minHeight: 64, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 11, borderBottomWidth: 1, borderBottomColor: '#EEEEE6' },
  runStepActive: { backgroundColor: C.mint },
  runStepNumber: { width: 27, height: 27, borderRadius: 10, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  runStepDone: { backgroundColor: '#D6EEDC', borderColor: '#BADCC6' },
  runStepInterrupted: { backgroundColor: '#F4E8CF', borderColor: '#E7D1A2' },
  runStepNumberText: { color: C.mutedForeground, fontFamily: 'IBMPlexMono_500Medium', fontSize: 9 },
  runStepText: { flex: 1, gap: 3 },
  runStepTitle: { color: C.foreground, fontFamily: 'Geist_600SemiBold', fontSize: 11 },
  runStepMeta: { alignItems: 'flex-end', gap: 4 },
  runStepDuration: { color: C.pine, fontFamily: 'IBMPlexMono_500Medium', fontSize: 9 },
  mono: { color: C.mutedForeground, fontFamily: 'IBMPlexMono_400Regular', fontSize: 8 },
  noEvents: { minHeight: 130, alignItems: 'center', justifyContent: 'center', gap: 10 },
  eventDetail: { margin: 14, padding: 14, borderRadius: 13, backgroundColor: '#F4F5EB', gap: 6 },
  eventDetailTitle: { color: C.pine, fontFamily: 'InstrumentSerif_400Regular', fontSize: 23 },
  eventDetailMeta: { marginTop: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#DFE4D9', flexDirection: 'row', alignItems: 'center', gap: 9, flexWrap: 'wrap' },
  previousRuns: { gap: 4 },
  historyRow: { minHeight: 47, flexDirection: 'row', alignItems: 'center', gap: 9, borderTopWidth: 1, borderTopColor: C.border },
  historyDot: { width: 8, height: 8, borderRadius: 5, backgroundColor: '#90A84D' },
  historyCopy: { flex: 1, gap: 2 },
  historyDate: { color: C.foreground, fontFamily: 'Geist_600SemiBold', fontSize: 10.5 },
  pageBanner: { minHeight: 44, paddingHorizontal: 15, paddingVertical: 7, flexDirection: 'row', gap: 8, alignItems: 'center' },
  pageBannerSuccess: { backgroundColor: '#E4F0E5' },
  pageBannerError: { backgroundColor: '#F6E7E2' },
  pageBannerText: { flex: 1, color: '#315B47', fontFamily: 'Geist_500Medium', fontSize: 10.5 },
  loadingScreen: { flex: 1, justifyContent: 'center', padding: 20 },
  loadingWrap: { width: '100%', maxWidth: 720, alignSelf: 'center', gap: 15 },
  skeletonTitle: { height: 38, width: '40%', borderRadius: 10, backgroundColor: '#E5E6D9' },
  skeletonLine: { height: 13, width: '65%', borderRadius: 8, backgroundColor: '#E9E9DE' },
  skeletonRow: { flexDirection: 'row', gap: 14, marginTop: 8 },
  skeletonCard: { flex: 1, height: 210, borderRadius: 20, backgroundColor: '#E9E9DE' },
  errorScreen: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 12, backgroundColor: C.background },
  errorScreenTitle: { color: C.foreground, fontFamily: 'InstrumentSerif_400Regular', fontSize: 38, marginTop: 8 },
  floatingRun: { position: 'absolute', bottom: 22, right: 28, minHeight: 45, paddingHorizontal: 13, borderRadius: 14, backgroundColor: C.pine, flexDirection: 'row', alignItems: 'center', gap: 9, shadowColor: C.pine, shadowOpacity: 0.16, shadowRadius: 12, shadowOffset: { width: 0, height: 5 } },
  floatingRunText: { color: '#F5F4E9', fontFamily: 'Geist_500Medium', fontSize: 10.5 },
  failureDemoChip: { position: 'absolute', bottom: 20, left: 260, minHeight: 32, paddingHorizontal: 10, borderRadius: 10, backgroundColor: '#F7EED7', flexDirection: 'row', alignItems: 'center', gap: 6 },
  failureDemoChipText: { color: '#76591E', fontFamily: 'Geist_600SemiBold', fontSize: 9 },
  overlay: { ...StyleSheet.absoluteFill, zIndex: 20, alignItems: 'center', justifyContent: 'center', padding: 16 },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(18, 42, 33, 0.42)' },
  editorShell: { width: '100%', maxWidth: 660, maxHeight: '92%', backgroundColor: C.background, borderRadius: 23, overflow: 'hidden', borderWidth: 1, borderColor: '#E1E0D7' },
  editorScroll: { flexShrink: 1 },
  editorHeader: { minHeight: 77, paddingHorizontal: 20, borderBottomWidth: 1, borderBottomColor: C.border, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  editorTitle: { color: C.foreground, fontFamily: 'InstrumentSerif_400Regular', fontSize: 29, lineHeight: 32, marginTop: 2 },
  editorContent: { padding: 20, paddingBottom: 28, gap: 13 },
  formIntro: { color: C.mutedForeground, fontFamily: 'Geist_400Regular', fontSize: 11.5, lineHeight: 17 },
  formField: { gap: 6, flex: 1 },
  formTextArea: { minHeight: 110 },
  formRow: { flexDirection: 'row', gap: 10 },
  formHalf: { flex: 1, minWidth: 0 },
  statusWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  statusChoice: { minHeight: 33, paddingHorizontal: 10, borderWidth: 1, borderColor: C.border, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  statusChoiceSelected: { backgroundColor: C.mint, borderColor: '#A7C79E' },
  statusChoiceText: { color: C.mutedForeground, fontFamily: 'Geist_500Medium', fontSize: 9.5 },
  statusChoiceTextSelected: { color: C.pine, fontFamily: 'Geist_600SemiBold' },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 6, flexWrap: 'wrap' },
  permissionList: { gap: 7 },
  permissionRow: { minHeight: 60, padding: 10, borderRadius: 12, borderWidth: 1, borderColor: C.border, flexDirection: 'row', alignItems: 'flex-start', gap: 9 },
  permissionSelected: { backgroundColor: '#EEF6EF', borderColor: '#B8D6BB' },
  radio: { width: 17, height: 17, borderRadius: 9, borderWidth: 1, borderColor: '#A1ABA3', alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  radioSelected: { borderColor: '#5C9471' },
  radioDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#5C9471' },
  permissionCopy: { flex: 1, gap: 3 },
  permissionTitle: { color: C.foreground, fontFamily: 'Geist_600SemiBold', fontSize: 11 },
  confirmCard: { width: '100%', maxWidth: 410, backgroundColor: C.panel, borderRadius: 20, padding: 22, gap: 12, borderWidth: 1, borderColor: C.border },
  confirmIcon: { width: 39, height: 39, borderRadius: 13, backgroundColor: C.rose, alignItems: 'center', justifyContent: 'center' },
  confirmTitle: { color: C.foreground, fontFamily: 'InstrumentSerif_400Regular', fontSize: 27, lineHeight: 30 },
});
