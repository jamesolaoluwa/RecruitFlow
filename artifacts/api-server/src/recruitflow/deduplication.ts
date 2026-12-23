import type { Person } from "@workspace/api-zod";

const normalized = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");
export const canonicalPerson = (person: Person) => `${normalized(person.name)}@${normalized(person.company)}`;
const profile = (value: string | null) => {
  if (!value) return "";
  try { const url = new URL(value); return normalized(url.hostname + url.pathname).replace(/\/+$/, ""); }
  catch { return normalized(value).split(/[?#]/)[0].replace(/\/+$/, ""); }
};

export interface IdentityGroup { person: Person; memberIds: string[]; conflicted: boolean }

export function groupIdentities(records: Person[], knownIds = new Set<string>()): IdentityGroup[] {
  // Union the entire connected component first, including bridge duplicates.
  // Filtering first-wins would discard later held/conflicting evidence.
  const sorted = [...records].sort((a, b) => Number(knownIds.has(b.id)) - Number(knownIds.has(a.id)) || a.id.localeCompare(b.id));
  const parent = sorted.map((_, index) => index);
  const root = (index: number): number => parent[index] === index ? index : (parent[index] = root(parent[index]));
  const keys = new Map<string, number>();
  sorted.forEach((person, index) => {
    const identities = [`id:${person.id}`, `name:${canonicalPerson(person)}`];
    if (person.email) identities.push(`email:${normalized(person.email)}`);
    if (person.linkedinUrl) identities.push(`linkedin:${profile(person.linkedinUrl)}`);
    for (const key of identities) {
      const previous = keys.get(key);
      if (previous !== undefined) parent[root(index)] = root(previous);
      else keys.set(key, index);
    }
  });
  const groups = new Map<number, Person[]>();
  sorted.forEach((person, index) => groups.set(root(index), [...(groups.get(root(index)) ?? []), person]));
  return [...groups.values()].map(members => {
    const emails = [...new Set(members.map(p => p.email ? normalized(p.email) : "").filter(Boolean))];
    const profiles = [...new Set(members.map(p => profile(p.linkedinUrl)).filter(Boolean))];
    const conflicted = members.some(p => p.identityStatus === "held") ||
      new Set(members.map(canonicalPerson)).size > 1 || emails.length > 1 || profiles.length > 1;
    const base = members[0];
    const sources = members.flatMap(p => p.sources);
    if (conflicted && members.length > 1) {
      for (const member of members) sources.push({
        label: `Conflicting discovery record · ${member.id}`, employer: member.company,
        observedAt: member.sources[0]?.observedAt ?? new Date().toISOString(),
        detail: `${member.name} · ${member.title} · ${member.email ?? "no email"} · ${member.linkedinUrl ?? "no LinkedIn"}`,
      });
    }
    const uniqueSources = [...new Map(sources.map(source => [JSON.stringify(source), source])).values()]
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    return {
      memberIds: members.map(p => p.id), conflicted,
      person: { ...base, email: emails.length === 1 ? emails[0] : base.email,
        emailStatus: members.some(p => p.email && p.emailStatus === "bounced") ? "bounced" as const : emails.length ? "available" as const : "missing" as const,
        linkedinUrl: profiles.length === 1 ? members.find(p => p.linkedinUrl)!.linkedinUrl : base.linkedinUrl,
        identityStatus: conflicted ? "held" as const : "verified" as const, sources: uniqueSources },
    };
  }).sort((a, b) => a.person.id.localeCompare(b.person.id));
}
