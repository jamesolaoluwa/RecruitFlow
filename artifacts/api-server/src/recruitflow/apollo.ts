import { z } from "zod/v4";
import { FlowError } from "./errors";
import { buildMatcher } from "./recommendations";

const application = z.strictObject({
  company: z.string().trim().min(1).max(100),
  domain: z.string().trim().toLowerCase().max(253).regex(/^(?!www\.)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/),
  role: z.string().trim().min(1).max(100),
  date: z.iso.date(),
  team: z.string().trim().max(100).default(""),
  product: z.string().trim().max(100).default(""),
});
const requestSchema = z.strictObject({
  applications: z.array(application).min(1).max(5),
  titles: z.array(z.string().trim().min(1).max(80)).min(1).max(5),
});
const recordSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
  first_name: z.string().trim().min(1).max(100),
  last_name_obfuscated: z.string().max(100).nullish(),
  title: z.string().trim().min(1).max(300),
  organization: z.object({ name: z.string().trim().min(1).max(200) }),
});
type Config = { APOLLO_API_KEY?: string; RECRUITFLOW_APOLLO_USER_ID?: string };

export function canSearch(userId: string | null, config: Config) {
  return !!userId && userId === config.RECRUITFLOW_APOLLO_USER_ID?.trim() && !!config.APOLLO_API_KEY?.trim();
}

// One deployment, one Clerk owner. No shared demo session, database or background retries.
export function createDiscovery(request: typeof fetch, now = Date.now) {
  let nextSearch = 0;
  return async (userId: string | null, config: Config, body: unknown) => {
    if (!canSearch(userId, config)) throw new FlowError(403, "Apollo search is unavailable for this account.");
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) throw new FlowError(400, "Check the company, domain, job title, date and search titles. Use a domain like example.com and a date like 2026-12-18.");
    const { applications, titles } = parsed.data;
    const time = now();
    if (time < nextSearch) throw new FlowError(429, "Wait a few seconds before searching again.");
    nextSearch = time + 10_000;

    const url = new URL("https://api.apollo.io/api/v1/mixed_people/api_search");
    for (const domain of new Set(applications.map(a => a.domain))) url.searchParams.append("q_organization_domains_list[]", domain);
    for (const title of new Set(titles)) url.searchParams.append("person_titles[]", title);
    url.searchParams.set("page", "1");
    url.searchParams.set("per_page", "100");

    try {
      const response = await request(url, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(12_000),
        headers: { "x-api-key": config.APOLLO_API_KEY!.trim(), "Content-Type": "application/json", Accept: "application/json" },
      });
      if (response.status === 401) throw new FlowError(502, "Apollo rejected the key. Check APOLLO_API_KEY on the server.");
      if (response.status === 403) throw new FlowError(403, "Check People Search access on your Apollo key and plan. A paid plan may be required.");
      if (response.status === 429) throw new FlowError(429, "Apollo reached its request limit. Try again later.");
      if (!response.ok) throw new FlowError(502, "Apollo could not run this search. Check your filters and try again.");
      const { people } = z.object({ people: z.array(z.unknown()).max(100) }).parse(await response.json());
      // Domain filters can include past employers. Require a current company name match.
      const match = buildMatcher(applications.map(a => ({ ...a, status: "applied" })));
      const seen = new Set<string>();
      const results = people.flatMap(raw => {
        const record = recordSchema.safeParse(raw);
        if (!record.success || seen.has(record.data.id)) return [];
        const { id, first_name, last_name_obfuscated, title, organization } = record.data;
        const company = organization.name;
        const recommendation = match({ company, title });
        if (!recommendation.score) return [];
        seen.add(id);
        return [{ id, name: [first_name, last_name_obfuscated].filter(Boolean).join(" "), title, company, ...recommendation }];
      });
      return results.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)).slice(0, 10);
    } catch (error) {
      if (error instanceof FlowError) throw error;
      throw new FlowError(502, "Apollo did not return a usable response. Try again later.");
    }
  };
}
