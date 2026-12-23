# RecruitFlow

[Open the live app](https://recruitflow.replit.app/) · [Try the Figma prototype](https://www.figma.com/proto/diljYcTRSWghDLdETmJlqj/RecruitFlow?node-id=2-334) · [Follow the FigJam workflow](https://www.figma.com/board/QeXhKiYae9Mw3YMpyL4Qv3) · [Read the project brief](docs/submission/RecruitFlow%20-%20Project%20brief.pdf)

I’m Olaoluwa. For Replit’s **Build an App that Shows Its Work** design challenge, we were asked to automate a task we usually do manually. I chose what I do after I apply for a role.

One thing I’ve noticed when my friends and I are recruiting is how much time we spend figuring out who to reach out to. LinkedIn helps me find people, but it doesn’t really keep me accountable for reaching out. I can find someone I’d like to talk to today, tell myself I’ll reach out later and end up never sending the message.

Most times, by the time I’m ready to send a message, I’ve gone back to read the job description, looked through the person’s profile and tried to figure out which of my experiences would be relevant to them.

That’s why I built **RecruitFlow**. I wanted to open the app in the morning, see who I could reach out to and why, and have a personalized email or LinkedIn message ready for me to review.

![Six RecruitFlow designs covering the morning queue, applications, story permissions, channel drafts, workflow and recovery](docs/submission/02%20-%20App%20images/Galleries/RecruitFlow-Gallery.jpg)

## What you can try right now

[Open the demo](https://recruitflow.replit.app/). I used fictional people and applications so you can try the whole process without signing in, uploading your résumé or messaging anyone. The app actually ranks the roles and saves the drafts. Live contact discovery and email sending are still on my list.

One thing you’ll notice is that the app stops after saving **7 of 9 messages**. I did that on purpose. If I’ve already worked on seven messages and something goes wrong with the eighth, why should I have to start all over?

1. On **How it works**, refresh the page once you see seven saved messages. If you’ve already completed the run, click **Try recovery scenario** first.
2. Click **Recover 2 missing messages**. You should still have the first seven, plus the two that were missing.
3. Check **Save queue**. You’ll see nine saved messages, no duplicates and no messages sent.
4. Open **Morning queue** and look for Jordan Ellis. You can see the email draft and the experience the app used to write it.

| Before recovery · Replit preview | After recovery · live deployment |
| --- | --- |
| [![Interrupted run with seven saved drafts and an option to recover two](docs/screens/browser-interrupted-desktop.jpg)](docs/screens/browser-interrupted-desktop.jpg) | [![Completed seven-step workflow showing nine messages saved for six people](docs/submission/01%20-%20Live%20demo/How-It-Works-Live.jpg)](docs/submission/01%20-%20Live%20demo/How-It-Works-Live.jpg) |

## What I mean by personalized

Take Jordan, for example. Jordan is a frontend engineer at Cedar Health who works on accessibility. Of the three experiences Avery gave the app permission to mention, it picked the one about keyboard navigation. Here’s the actual email draft from the demo.

> Hi Jordan,
>
> I rebuilt the keyboard navigation in a campus volunteering app using React and TypeScript.
>
> I'm exploring patient experience at Cedar Health. How does your team approach accessibility in day-to-day work?
>
> Thank you,<br>
> Avery Morgan

Jordan only has an email address in the demo, so that’s the only draft you’ll see. Even when someone has both channels, I don’t want an email saying “I reached out to you on LinkedIn” just because I opened their profile. That’s why I made opening a profile and confirming I reached out two separate actions.

## Why there are nine messages for six people

I set a daily limit of **10 new people**. If I have both your email and your LinkedIn profile, you’re still one person. Here’s what happens in the sample run.

| Step in the app | What happened |
| --- | --- |
| Load context | The app found three profile facts and three stories it could mention. It left out private stories and samples meant only to show how I write. |
| Rank roles | It compared the skills in the profile with three job descriptions. I can also include companies I’m interested in even if I haven’t applied yet. |
| Find people | Nine sample records matched the job titles I selected. |
| Remove duplicates | Two records belonged to the same person. Combining their contact details left eight people. |
| Check channels | One person’s details conflicted and another had no usable contact information. That left six people and four spots for the day. |
| Draft messages | Three people had both channels, two had email only and one had LinkedIn only. That gave me five emails and four LinkedIn notes. |
| Save queue | The app saved all nine drafts for review and kept the history of both attempts. |

## How I built it

I started by mapping out what I usually do manually in FigJam. At first, I was thinking about who to reach out to and what to say. Once I started designing the screens, I had to answer a few more questions. What if two profiles look like the same person but the details don’t match? What if I’m comfortable sharing an experience today and change my mind tomorrow?

I worked through those cases in [16 Figma screens](https://www.figma.com/design/diljYcTRSWghDLdETmJlqj/RecruitFlow). You can follow the interruption and recovery in frames 8 through 11.

| [Morning queue](https://www.figma.com/design/diljYcTRSWghDLdETmJlqj/RecruitFlow?node-id=2-334) | [Applications](https://www.figma.com/design/diljYcTRSWghDLdETmJlqj/RecruitFlow?node-id=2-338) | [Profile](https://www.figma.com/design/diljYcTRSWghDLdETmJlqj/RecruitFlow?node-id=2-340) |
| --- | --- | --- |
| ![Queue with a selected person and draft](docs/submission/02%20-%20App%20images/Portraits/RecruitFlow-01-Morning-Queue.png) | ![Ranked applications and interests](docs/submission/02%20-%20App%20images/Portraits/RecruitFlow-02-Applications.png) | ![Personal stories with permission choices](docs/submission/02%20-%20App%20images/Portraits/RecruitFlow-03-Your-Stories.png) |

I made the gallery and phone previews with screenshots from my earlier local build. The two recovery screenshots above show the Replit version. You’ll also see a few things in the Figma prototype, like approving an email for delivery, that I haven’t enabled in the public app yet.

[All screen links](docs/submission/03%20-%20Design/Figma%20links.txt) · [Offline FigJam diagram and screen index](docs/submission/03%20-%20Design/Figma%20and%20FigJam.pdf) · [Mobile profile](docs/screens/browser-phone-profile.jpg) · [Mobile recovery](docs/screens/demo-phone.jpg) · [Full image collection](docs/submission/02%20-%20App%20images)

I used Replit Agent to build the interface and the API. I started with SQLite locally so I could run the same examples over and over. Once I could refresh the page and recover my drafts, I wanted to see what would happen if the server itself restarted. For the deployed app, I moved the demo sessions to Neon PostgreSQL.

At some point, the app worked in Replit’s preview, but every time I opened the published link, it said **“The desk didn’t open.”** I’d set `channel_binding` to `verify-full` when I meant to set `sslmode` to `verify-full`. The server rejected the connection and returned HTTP 503. Once I fixed that, I tried the same recovery test on the published app.

## System architecture

The app asks the server to move the run forward one step at a time. The server saves the result of each step, which is what you see on **How it works**. The timings there measure how long the server spent on the logic for each step. They exclude network and database commit time.

~~~mermaid
flowchart TB
    UI["Expo and React Native<br/>Queue, profile, applications, run history"]
    Client["TanStack Query<br/>Generated OpenAPI client"]
    API["Express API<br/>Session checks and Zod validation"]
    Engine["Workflow engine<br/>Ranking, identity checks and drafts"]
    Store{"Session storage"}
    PG[("Neon PostgreSQL<br/>Deployed demo")]
    SQ[("SQLite<br/>Local development")]
    Job["Scheduled GitHub Actions job"]
    UI <--> Client
    Client <-->|"Requests and workspace revisions"| API
    API -->|"Advance or retry"| Engine
    Engine <-->|"Save progress and events"| Store
    Store -->|"Reviewed runtime"| PG
    Store -->|"Development only"| SQ
    Job -.->|"Authenticated expiry cleanup"| API
    classDef pine fill:#153c34,color:#ffffff,stroke:#153c34
    classDef mint fill:#dfefe4,color:#143b33,stroke:#698b78
    class UI,Engine pine
    class Client,API,PG,SQ,Store,Job mint
~~~

### What happens if I click retry twice?

The [workflow engine](artifacts/api-server/src/recruitflow/engine.ts) checks which step and attempt the request belongs to. If the run has already moved on, it ignores the old request. PostgreSQL locks that session’s row while the server updates it, so two requests can’t change the same saved state at once.

Before creating a draft, the app checks whether it already has one for that person, on that channel, in that run. That’s how it can keep the seven messages I already have and finish the other two.

~~~mermaid
sequenceDiagram
    actor User as Reviewer
    participant App as RecruitFlow
    participant API as Workflow API
    participant DB as Demo store
    App->>API: Advance run on attempt 1
    API->>DB: Save each of the first seven drafts
    API->>DB: Record simulated timeout
    API-->>App: Paused with 7 of 9
    User->>App: Refresh
    App->>API: Read saved workspace
    API->>DB: Load run and draft plan
    API-->>App: Same run, seven saved
    User->>App: Recover two missing messages
    App->>API: Retry the same run
    API->>DB: Begin attempt 2
    loop Each remaining draft
        App->>API: Advance with expected step and attempt
        API->>DB: Check existing draft and save progress together
    end
    API-->>App: Complete with nine unique drafts
~~~

There’s a similar issue when I have the app open on two devices. If I change a story on my phone while my laptop is still loading an older version, the [app keeps the newer version](artifacts/mobile/lib/workspaceState.ts). If I withdraw permission to use that story, the server also blocks me from copying an outdated draft. My edits to unrelated drafts stay intact.

## Tech stack and trade-offs

| What I used | Why I chose it | What I had to consider |
| --- | --- | --- |
| Expo, React Native, Expo Router and TypeScript | I wanted to review a draft on my phone and see the whole queue on my laptop. | A layout that fits a phone-sized browser still needs testing on physical devices. |
| Node.js 24, Express, OpenAPI, Orval, Zod and TanStack Query | I could describe an API request once and generate the client and validation code from it. | When I change the API, I need to regenerate the code and check both sides. |
| Skill matching and templates | I wanted to be able to point to the exact story behind a sentence. The demo can do that without calling a model. | Two people can describe the same skill differently, and a keyword match can miss that. The drafts can also get repetitive. |
| SQLite locally and PostgreSQL JSONB on Neon | I can save a draft and its progress together in one transaction. | As the history grows, rewriting the whole session gets expensive. I’d move drafts and events into separate tables. |
| Fictional contacts | I found out that the Apollo people search endpoint I wanted required a paid plan. Using sample data also lets everyone try the same failure without spending credits. | I still need to test how accurately the app finds real people and verifies their contact details. |

## How I used MCP and managed secrets

I used Model Context Protocol (MCP) connections while building RecruitFlow to inspect my Figma designs, review the Replit project and check which Neon branch and database role I was working with. When you open the demo, the app talks directly to its own API. You don’t need any of my MCP connections.

The main thing I wanted to avoid was having someone open the public link and see my personal information. Here’s how I handled that.

- I gave the demo its own database and a restricted role. The [Neon adapter](artifacts/api-server/src/recruitflow/neon-store.ts) checks the host, TLS settings, database marker, schema version and role permissions. It also performs a test write and rolls it back. If any check fails, the demo stops without trying a private database.
- I kept the connection string in Replit Secrets. A scheduled GitHub Actions job uses a separate secret to ask the API to clean up expired sessions. That way, the job never needs the database password.
- Each visitor gets a random session token. The server stores a hash of it. The [storage policy](artifacts/api-server/src/recruitflow/storage-policy.ts) allows up to 200 sessions, each limited to 256 KiB. Sessions expire after 24 hours of inactivity or seven days total.
- The [public API](artifacts/api-server/src/routes/recruitflow.ts) only accepts predefined sample edits. Even if someone skips the interface and calls the API directly, they can’t upload a private résumé or send an email through the demo.

## What I tested

I wanted to know if the seven drafts would survive a refresh, if two retries could create duplicates and if someone else opening the link could see my queue. I also tested what happens when I change my story permissions or reach my daily limit. All **29 [core tests](artifacts/api-server/tests/recruitflow.test.ts)** passed when I checked the submission.

To run them yourself, use Node.js 24 and the pnpm version in [package.json](package.json). You can run the core tests locally without any provider keys.

~~~sh
pnpm install --frozen-lockfile
pnpm --filter @workspace/api-server test
pnpm run typecheck
~~~

<details>
<summary>Replit preview and integration tests</summary>

In a Replit development workspace, install dependencies and run the **Project** workflow. The mobile service serves the Expo interface at the root and the API service handles `/api`. The local demo uses SQLite when the dedicated Neon URL is absent. Keep the private workspace disabled. The [migration proposals](docs/migrations) are for review and the isolated database test. The app does not apply them on startup.

With PostgreSQL’s `initdb`, `pg_ctl` and `psql` on your path, run the database suite as a non-root user. It starts a disposable local cluster.

~~~sh
pnpm --filter @workspace/api-server test:postgres
~~~

With the development preview running and Chromium available, run the browser checks. The accessibility script expects the Replit Expo preview domain and its bundled Chromium. The main browser suite also accepts `RECRUITFLOW_TEST_URL` and `CHROMIUM_PATH` overrides.

~~~sh
pnpm --filter @workspace/scripts test:recruitflow
pnpm --filter @workspace/scripts test:recruitflow:a11y
~~~

</details>

## What’s next?

Now, I know there are already a lot of tools out there for recruiting. Most of the ones I’ve tried still leave me to figure out who to contact and what to say after I apply. That’s the part I want RecruitFlow to handle for me.

My goal is to be able to reach out to the right person in **two clicks** (at least in the final product). I’d like to see why the app picked that person, review the message and decide whether to send it. Hopefully, that also increases my chances of hearing back.

Next, I’ll add verified contact discovery in a private workspace and let users approve the exact message and recipient before sending through a connected email account. If my email provider times out, there’s a chance the message already went through. I’ll need to check that before offering to send it again.

So far, feedback from my friends has been good.

Thank you to Replit and Replit Core!

Olaoluwa
