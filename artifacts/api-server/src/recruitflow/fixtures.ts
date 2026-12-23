import type { Application, Person, Story, Workspace } from "@workspace/api-zod";
import { emptyEfficiency } from "./efficiency";

// Synthetic inputs, not copies of any real person's employment or contact data.
// .example domains cannot deliver email or route to real LinkedIn profiles.
const companyData = [
  ["Northstar Labs", "Software Engineer, New Grad", "Developer platform", "Developer tools", "TypeScript React PostgreSQL accessible developer tools", "interviewing"],
  ["Cedar Health", "Frontend Engineer", "Patient experience", "Care navigation", "React accessibility testing accessible patient experiences", "applied"],
  ["Orbit Works", "Backend Engineer", "Data infrastructure", "Event platform", "TypeScript PostgreSQL reliable API database migrations", "applied"],
] as const;

export const storyData: Omit<Story, "id" | "version">[] = [
  {
    title: "Making a campus tool more accessible",
    body: "I rebuilt the keyboard navigation in a campus volunteering app using React and TypeScript. I tested the sign-up flow with two classmates who use keyboard navigation and documented the issues we found. I learned to ask users to try the rough version early, rather than assume an interface was clear.",
    tags: ["React", "TypeScript", "accessibility", "user research"],
    permission: "mentionable",
  },
  {
    title: "A more reliable course-project API",
    body: "I added retry-safe writes to a PostgreSQL API in a course project. I used transaction boundaries and a request key to avoid creating duplicate records when a request was retried. The project taught me to test interrupted work, not only the happy path.",
    tags: ["PostgreSQL", "API", "reliability", "TypeScript"],
    permission: "mentionable",
  },
  {
    title: "Learning through developer documentation",
    body: "I wrote a setup guide for our student developer club's TypeScript starter project. I watched a new member follow it and rewrote the steps where they got stuck. It reminded me that good developer tools should make the first small success easy.",
    tags: ["TypeScript", "developer tools", "documentation"],
    permission: "mentionable",
  },
  {
    title: "How I sound in an email",
    body: "I prefer short sentences, an honest question, and a warm but direct sign-off. I would rather name a small real piece of work than describe myself with grand claims.",
    tags: ["writing sample", "tone"],
    permission: "tone_only",
  },
  {
    title: "A personal turning point",
    body: "This fictional personal reflection is private and must never appear in a networking draft.",
    tags: ["reflection"],
    permission: "private",
  },
];

const candidateData = [
  ["Maya Chen", "Software Engineer", "Northstar Labs", "Developer platform", "TypeScript", "both"],
  ["Theo Brooks", "Engineering Manager", "Northstar Labs", "Developer platform", "developer tools", "both"],
  ["Elena Rivera", "University Recruiter", "Northstar Labs", "Early careers", "TypeScript", "both"],
  ["Jordan Ellis", "Frontend Engineer", "Cedar Health", "Patient experience", "accessibility", "email"],
  ["Nina Patel", "Engineering Manager", "Cedar Health", "Care navigation", "React", "linkedin"],
  ["Sam Okafor", "Technical Recruiter", "Cedar Health", "Early careers", "React", "email"],
  ["Arlo Kim", "Backend Engineer", "Orbit Works", "Data infrastructure", "PostgreSQL", "both"],
  ["Priya Shah", "Engineering Manager", "Orbit Works", "Event platform", "API", "both"],
  ["Leo Martin", "Software Engineer", "Paperplane Studio", "Developer experience", "TypeScript", "both"],
  ["Ada Wells", "Technical Recruiter", "Fieldnote Systems", "Engineering hiring", "documentation", "both"],
  ["Alex Taylor", "Software Engineer", "Northstar Labs", "Developer platform", "TypeScript", "held"],
  ["Casey Stone", "Engineering Manager", "Orbit Works", "Data infrastructure", "PostgreSQL", "none"],
] as const;

export function fixtureWorkspace(): { workspace: Workspace; candidates: Person[] } {
  const date = "2026-12-18";
  const applications: Application[] = companyData.map(([company, role, team, product, description, status], i) => ({
    id: `application-${i + 1}`, version: 1, company, role, team, product, description,
    status, date: ["2026-12-18", "2026-12-17", "2026-12-15"][i], url: "", matchReason: "", score: 0,
  }));
  const people: Person[] = candidateData.map<Person>(([name, title, company, team, skill, channel], i) => ({
    id: `person-${i + 1}`,
    name, title, company, team, skill, score: 0, matchReason: "",
    initials: name.split(" ").map((part) => part[0]).join(""),
    email: channel === "linkedin" || channel === "none" ? null : `${name.toLowerCase().replaceAll(" ", ".")}@${company.toLowerCase().replaceAll(" ", "")}.example`,
    emailStatus: channel === "linkedin" || channel === "none" ? "missing" : "available",
    linkedinUrl: channel === "email" || channel === "none" ? null : `https://linkedin.example/in/${name.toLowerCase().replaceAll(" ", "-")}`,
    identityStatus: channel === "held" ? "held" : "verified",
    sources: channel === "held"
      ? [
          { label: "Sample discovery record", employer: company, observedAt: "2026-12-16", detail: "Software engineer on the developer platform team." },
          { label: "Sample profile snapshot", employer: "Willow Research", observedAt: "2026-12-19", detail: "Same name, different employer. Identity is not confirmed." },
        ]
      : [{ label: "Fictional fixture", employer: company, observedAt: date, detail: "Synthetic contact; no paid lookup was performed." }],
  })).filter(person => !["person-7", "person-8", "person-9", "person-10"].includes(person.id));
  return {
    candidates: [
      ...people.map(person => person.id === "person-1" ? { ...person, linkedinUrl: null } : person),
      { ...people[0], id: "duplicate-person-1", email: null, emailStatus: "missing", sources: [...people[0].sources] },
    ],
    workspace: {
      inputPolicy: "sample_only",
      revision: 0,
      efficiency: emptyEfficiency(),
      contactHistory: [],
      mode: "demo",
      sampleData: true,
      storage: "Isolated development sandbox · saved on this preview server",
      notice: "Fictional choices only. Six eligible people, nine separate channel messages. No uploads, private access, external sends, AI or paid lookups.",
      profile: {
        version: 1,
        name: "Avery Morgan",
        headline: "New-grad software engineer · thoughtful interfaces, reliable systems",
        facts: ["Built a campus volunteering app with React and TypeScript.", "Added retry-safe writes to a PostgreSQL course-project API.", "Wrote setup documentation for a student developer club."],
        roles: ["Recruiter", "Engineer", "Manager"],
        runTime: "07:00", timezone: "America/Chicago", dailyMax: 10, channels: "both",
        resumeName: "Avery_Morgan_sample_resume.pdf",
        linkedinName: "Avery_Morgan_sample_linkedin.pdf",
      },
      stories: storyData.map((story, i) => ({ ...story, tags: [...story.tags], id: `story-${i + 1}`, version: 1 })),
      applications: applications.map(application => ({ ...application, version: 1 })),
      interests: [
        { id: "interest-1", version: 1, company: "Paperplane Studio", team: "Developer experience", product: "Collaboration tools", notes: "Interested in documentation and developer tools. No active application." },
        { id: "interest-2", version: 1, company: "Fieldnote Systems", team: "Engineering", product: "Research workspace", notes: "A company to learn more about. No active application." },
      ],
      people, drafts: [], runs: [],
      daily: { date: "", count: 0, remaining: 10, maximum: 10 },
      integrations: [
        { name: "Neon runtime", status: "pending", detail: "Production writes locked. Verified pooled connection, migration review, read and rollback test still required." },
        { name: "Apollo", status: "disabled", detail: "Fictional discovery inputs only. Zero paid lookups." },
        { name: "Bright Data", status: "disabled", detail: "Fictional channel checks only. No external profile requests." },
        { name: "Email account", status: "disabled", detail: "No sender connected. Approval and sending are disabled." },
        { name: "Morning scheduler", status: "pending", detail: "Run preferences are saved. A durable scheduler is not connected; use Run now." },
      ],
    },
  };
}
