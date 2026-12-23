import { useMemo, useState } from "react";
import {
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Check,
  ChevronDown,
  CircleHelp,
  Clock3,
  Briefcase,
  Mail,
  ShieldCheck,
  Target,
  X,
} from "lucide-react";
import "./review-deck.css";

type Candidate = {
  name: string;
  initials: string;
  role: string;
  company: string;
  location: string;
  skill: string;
  whyApproach: string;
  aboutFact: string;
  outreachFact: string;
  question: string;
  accent: string;
};

const candidates: Candidate[] = [
  {
    name: "Maya Chen",
    initials: "MC",
    role: "Software Engineer",
    company: "Northstar Labs",
    location: "Developer platform",
    skill: "React · TypeScript",
    whyApproach: "You’re applying for a new-grad role at Northstar Labs. Maya’s software engineering role on its developer platform makes her a relevant person to ask about the team.",
    aboutFact: "I rebuilt keyboard navigation in a campus volunteering app with React and TypeScript, then tested it with two classmates.",
    outreachFact: "I rebuilt keyboard navigation in a campus volunteering app with React and TypeScript, then tested it with two classmates.",
    question: "What skills does your developer platform team look for in new grads?",
    accent: "sage",
  },
  {
    name: "Theo Brooks",
    initials: "TB",
    role: "Engineering Manager",
    company: "Northstar Labs",
    location: "Developer platform",
    skill: "Engineering leadership",
    whyApproach: "You’re applying for a new-grad role at Northstar Labs. Theo is an Engineering Manager on its developer platform—a relevant person to ask about early-career expectations.",
    aboutFact: "I added retry-safe writes to a PostgreSQL API in a course project. I used transaction boundaries and a request key to avoid creating duplicate records when a request was retried.",
    outreachFact: "I added retry-safe writes to a PostgreSQL API in a course project.",
    question: "What would you advise a new grad to focus on when joining a platform team?",
    accent: "clay",
  },
  {
    name: "Elena Rivera",
    initials: "ER",
    role: "University Recruiter",
    company: "Northstar Labs",
    location: "Early careers",
    skill: "New-grad applications",
    whyApproach: "You’re applying for a new-grad role at Northstar Labs. Elena is a University Recruiter in Early Careers—a relevant person to ask about the application process.",
    aboutFact: "I wrote and revised a TypeScript setup guide for my student developer club after watching a new member use it.",
    outreachFact: "I wrote a setup guide for my student developer club’s TypeScript starter project and revised it after watching a new member use it.",
    question: "What details are most useful to include when describing a student software project?",
    accent: "blue",
  },
];

type Shelf = "review" | "saved" | "done";

export default function ReviewDeck() {
  const [shelf, setShelf] = useState<Shelf>("review");
  const [index, setIndex] = useState(0);
  const [saved, setSaved] = useState<string[]>([]);
  const [done, setDone] = useState<string[]>([]);
  const [held, setHeld] = useState<string[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [notice, setNotice] = useState("");

  const visible = useMemo(() => {
    if (shelf === "review") return candidates.filter((person) => !done.includes(person.name) && !held.includes(person.name));
    if (shelf === "saved") return candidates.filter((person) => saved.includes(person.name));
    return candidates.filter((person) => done.includes(person.name) || held.includes(person.name));
  }, [shelf, saved, done, held]);
  const person = visible[index];

  function switchShelf(next: Shelf) {
    setShelf(next);
    setIndex(0);
    setExpanded(false);
    setNotice("");
  }

  function step() {
    setIndex((current) => visible.length ? (current + 1) % visible.length : 0);
    setExpanded(false);
    setNotice("");
  }

  function markDone() {
    if (!person) return;
    setDone((current) => current.includes(person.name) ? current : [...current, person.name]);
    setHeld((current) => current.filter((name) => name !== person.name));
    setNotice(`${person.name} marked reviewed.`);
    setIndex((current) => Math.min(current, Math.max(visible.length - 2, 0)));
    setExpanded(false);
  }

  function holdPerson() {
    if (!person) return;
    setHeld((current) => current.includes(person.name) ? current : [...current, person.name]);
    setDone((current) => current.filter((name) => name !== person.name));
    setNotice(`${person.name} set aside from outreach review.`);
    setIndex((current) => Math.min(current, Math.max(visible.length - 2, 0)));
    setExpanded(false);
  }

  function toggleSaved() {
    if (!person) return;
    setSaved((current) => current.includes(person.name) ? current.filter((name) => name !== person.name) : [...current, person.name]);
    setNotice(saved.includes(person.name) ? "Removed from your saved shortlist." : "Saved to your shortlist.");
  }

  return (
    <main className="rf-deck">
      <header className="rf-topbar">
        <div className="rf-brand">
          <div className="rf-mark" aria-hidden="true"><ArrowRight size={19} strokeWidth={2.8} /></div>
          <div>
            <div className="rf-brand-name">RecruitFlow</div>
            <div className="rf-brand-sub">A PERSONAL OUTREACH DESK</div>
          </div>
        </div>
        <div className="rf-demo-chip"><span /> FICTIONAL · LOCAL ONLY</div>
      </header>

      <section className="rf-intro">
        <div className="rf-intro-kicker"><span>WEDNESDAY, MAY 21</span><span className="rf-kicker-line" /> <span>YOUR DAILY BRIEF</span></div>
        <h1>Good work<br /><em>starts with</em> a person.</h1>
        <p>Review a sample contact, keep what feels right, and leave the rest. Actions stay local to this mockup only.</p>
      </section>

      <nav className="rf-shelves" aria-label="Outreach people review">
        <button className={shelf === "review" ? "active" : ""} onClick={() => switchShelf("review")}>
          <span>To review</span><b>{candidates.length - done.length - held.length}</b>
        </button>
        <button className={shelf === "saved" ? "active" : ""} onClick={() => switchShelf("saved")}>
          <span>Shortlist</span><b>{saved.length}</b>
        </button>
        <button className={shelf === "done" ? "active" : ""} onClick={() => switchShelf("done")}>
          <span>Reviewed</span><b>{done.length + held.length}</b>
        </button>
      </nav>

      <section className="rf-review-area" aria-live="polite">
        <div className="rf-review-meta">
          <div className="rf-meta-label"><span className="rf-pulse" /> {shelf === "review" ? "PEOPLE TO REACH" : shelf === "saved" ? "YOUR SHORTLIST" : "REVIEWED PEOPLE"}</div>
          {person && <div className="rf-counter"><strong>{String(index + 1).padStart(2, "0")}</strong><span> / {String(visible.length).padStart(2, "0")}</span></div>}
        </div>

        {person ? (
          <article className="rf-card" key={`${shelf}-${person.name}`}>
            <div className={`rf-card-top rf-${person.accent}`}>
              <div className="rf-card-ornament" aria-hidden="true"><span /><span /><span /></div>
              <div className="rf-card-topline">
                <span className="rf-fit-label"><Target size={13} /> RELEVANT CONTACT</span>
                <button className={`rf-save ${saved.includes(person.name) ? "saved" : ""}`} aria-label={saved.includes(person.name) ? "Remove person from shortlist" : "Save person to shortlist"} onClick={toggleSaved}>
                  <Bookmark size={17} fill={saved.includes(person.name) ? "currentColor" : "none"} />
                </button>
              </div>
              <div className="rf-person-ident">
                <div className="rf-avatar">{person.initials}</div>
                <div className="rf-person-title">
                  <h2>{person.name}</h2>
                  <p>{person.role}</p>
                </div>
                <div className="rf-to-reach">TO<br />ASK</div>
              </div>
              <div className="rf-company-line"><span>{person.company}</span><i /> <span><Briefcase size={12} />{person.location}</span></div>
            </div>

            <div className="rf-card-content">
              <div className="rf-match-label"><span>01</span> WHY REACH OUT</div>
              <p className="rf-why">{person.whyApproach}</p>
              <div className="rf-skill-row">
                <div className="rf-skill-icon"><ArrowDownRight size={16} /></div>
                <div><span>RELEVANT TO ASK ABOUT</span><b>{person.skill}</b></div>
                <div className="rf-skill-rule" />
              </div>
              <div className="rf-source">
                <div className="rf-source-head"><span className="rf-source-icon"><ShieldCheck size={15} /></span><span>YOUR APPROVED ABOUT ME FACT</span><span className="rf-source-check">SAMPLE-APPROVED</span></div>
                <div className="rf-source-title">{person.aboutFact}</div>
                <div className="rf-source-meta">Fictional sample · approved for mention · no external lookup</div>
              </div>

              {expanded && (
                <div className="rf-expanded">
                  <div className="rf-expand-heading"><span>02</span> A NOTE FROM AVERY</div>
                  <p>Hi {person.name.split(" ")[0]}, I’m Avery, a new-grad software engineer applying to Northstar Labs. {person.outreachFact} {person.question}</p>
                  <div className="rf-channel"><Mail size={14} /><span>Sample message · no recipient lookup</span></div>
                  <div className="rf-safety-note"><ShieldCheck size={14} /> Fictional preview only. Nothing is sent or saved to a backend.</div>
                </div>
              )}

              <button className="rf-expand-button" onClick={() => setExpanded((value) => !value)}>
                {expanded ? "Close message preview" : "See message preview"} <ChevronDown size={15} className={expanded ? "rf-chevron-open" : ""} />
              </button>
            </div>
            <div className="rf-card-footer">
              <button className="rf-pass" onClick={holdPerson} aria-label={`Set aside ${person.name} from outreach review`}><X size={16} /><span>Set aside</span></button>
              <button className="rf-approve" onClick={markDone}><span>Mark reviewed</span><Check size={16} /></button>
            </div>
          </article>
        ) : (
          <div className="rf-empty">
            <div className="rf-empty-mark"><Check size={20} /></div>
            <h2>{shelf === "review" ? "You’re all caught up." : shelf === "saved" ? "Your shortlist is open." : "Your review is clear."}</h2>
            <p>{shelf === "review" ? "You’ve reviewed the people in this sample brief." : shelf === "saved" ? "Save someone from outreach review and they’ll be waiting here." : "People you set aside or mark reviewed will collect here."}</p>
            {shelf !== "review" && <button onClick={() => switchShelf("review")}>Back to people review <ArrowRight size={15} /></button>}
          </div>
        )}

        {notice && <div className="rf-notice" role="status"><Check size={14} />{notice}<button onClick={() => setNotice("")} aria-label="Dismiss message"><X size={13} /></button></div>}

        {person && visible.length > 1 && (
          <div className="rf-next-row">
            <button onClick={() => { setIndex((current) => (current - 1 + visible.length) % visible.length); setExpanded(false); }} aria-label="Previous person"><ArrowLeft size={15} /></button>
            <div className="rf-progress">{visible.map((entry, i) => <button key={entry.name} aria-label={`Show ${entry.name}`} className={index === i ? "current" : ""} onClick={() => { setIndex(i); setExpanded(false); }} />)}</div>
            <button onClick={step} aria-label="Next person"><ArrowRight size={15} /></button>
          </div>
        )}
      </section>

      <footer className="rf-footer">
        <div className="rf-daily"><Clock3 size={14} /><span>3 fictional contacts in sample brief</span><div className="rf-daily-bar"><i style={{ width: "30%" }} /></div></div>
        <button className="rf-footer-help" onClick={() => setNotice("All people are fictional. Actions stay in this browser session; no lookup, backend save, or message send occurs.")}><CircleHelp size={15} /> About this preview</button>
      </footer>
    </main>
  );
}
