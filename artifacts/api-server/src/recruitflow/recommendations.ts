type Interest = { company: string; team: string; product: string };
type Role = Interest & { role: string; status: string; date: string };
type Contact = { company: string; title: string; team?: string; skill?: string };
type Match = { score: number; matchReason: string };

export const companyKey = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");
const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}+#]+/gu) ?? [];
const modifiers = new Set(["junior", "senior", "sr", "jr", "new", "grad", "graduate", "intern", "i", "ii", "iii", "the", "of", "and"]);

// Whole phrases avoid treating "AI" in "Retail" as evidence of an AI team.
// A title mentioning a product is useful evidence, not proof of team membership.
function mentions(value: string, fields: string[]) {
  const phrase = words(value).join(" ");
  return !!phrase && fields.some(field => (" " + words(field).join(" ") + " ").includes(" " + phrase + " "));
}

export function buildMatcher(applications: Role[], interests: Interest[] = []) {
  const active = applications.filter(a => ["applied", "interviewing", "offer"].includes(a.status))
    .sort((a, b) => b.date.localeCompare(a.date) || a.role.localeCompare(b.role));
  // Compare application dates to one another so an old sample stays reproducible.
  const dates = [...new Set(active.map(a => a.date))];
  const targets: (Role | Interest)[] = [...active, ...interests];
  return (person: Contact, skills: string[] = []): Match => {
    const company = companyKey(person.company);
    const fields = [person.title, person.team ?? "", person.skill ?? ""];
    const title = new Set(words(person.title));
    let best: Match = { score: 0, matchReason: "No active application or saved interest at this company." };
    for (const target of targets) {
      if (!company || companyKey(target.company) !== company) continue;
      const application = "date" in target ? target : undefined;
      const evidence: string[] = [];
      let score = application ? 50 : 15;
      if (application) {
        score += Math.max(0, 6 - dates.indexOf(application.date));
        const terms = words(application.role).filter(t => !modifiers.has(t));
        if (terms.length && terms.every(t => title.has(t))) {
          score += 10;
          evidence.push("similar job title");
        }
      }
      if (mentions(target.team, fields)) {
        score += 14;
        evidence.push("team keyword “" + target.team + "”");
      }
      if (mentions(target.product, fields) && companyKey(target.product) !== companyKey(target.team)) {
        score += 12;
        evidence.push("product keyword “" + target.product + "”");
      }
      if (skills.length) {
        score += Math.min(6, skills.length * 3);
        evidence.push("approved experience in " + skills.slice(0, 2).join(" and "));
      }
      if (score <= best.score) continue;
      const source = application
        ? (application.role || "Application") + " at " + application.company + " (" + application.date + ")"
        : target.company + " is on your interest list";
      best = { score, matchReason: source + " · " + (evidence.join(", ") || "same company only") + "." };
    }
    return best;
  };
}
