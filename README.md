# RecruitFlow

**A morning queue for the part of the job search that comes after “Apply.”**

[Open the live app](https://recruitflow.replit.app/) · [Try the Figma prototype](https://www.figma.com/proto/diljYcTRSWghDLdETmJlqj/RecruitFlow?node-id=2-334) · [Follow the FigJam workflow](https://www.figma.com/board/QeXhKiYae9Mw3YMpyL4Qv3) · [Read the project brief](docs/submission/RecruitFlow%20-%20Project%20brief.pdf)

![Six RecruitFlow designs covering the morning queue, applications, story permissions, channel drafts, workflow and recovery](docs/submission/02%20-%20App%20images/Galleries/RecruitFlow-Gallery.jpg)

I’m Olaoluwa. I built RecruitFlow for Replit’s **Build an App that Shows Its Work** design challenge. While applying for new grad software roles, I kept doing the same thing by hand. I’d reopen a job description, figure out whether to talk to a recruiter or an engineer, look for a project worth mentioning, then check whether I’d already reached out.

I wanted to open my laptop and see a short list of people, a reason for each choice and a first draft I could stand behind. I also wanted to know what got skipped. If the app stopped halfway through, I wanted to pick up where it left off.

**The public demo runs the workflow on fictional data.** It ranks applications, filters sample contacts and saves drafts for review. It makes no live contact lookups, model calls or message deliveries. You can try it without signing in or sharing a résumé.

## Try breaking it

1. Open [How it works](https://recruitflow.replit.app/). If a previous run is complete, choose **Try recovery scenario**.
2. A simulated timeout pauses drafting at **7 of 9**. Refresh the page. The same seven drafts should still be there.
3. Select **Recover 2 missing messages**. The second attempt finishes the original run. Check **Save queue** for nine saved messages, zero duplicates and zero sends.
4. Open **Morning queue**. Compare an email-only contact with someone who has both channels. Check which approved story supplied the opening line.

| Before recovery · Replit preview | After recovery · live deployment |
| --- | --- |
| [![Interrupted run with seven saved drafts and an option to recover two](docs/screens/browser-interrupted-desktop.jpg)](docs/screens/browser-interrupted-desktop.jpg) | [![Completed seven-step workflow showing nine messages saved for six people](docs/submission/01%20-%20Live%20demo/How-It-Works-Live.jpg)](docs/submission/01%20-%20Live%20demo/How-It-Works-Live.jpg) |

The timeout is deliberate. The server writes, reload and retry are real. Each step shows the outcome and time spent in server logic. That timing excludes network latency and the database commit.

## How nine records become six people and nine drafts

| Step | Decision in the sample run |
| --- | --- |
| 1 · Load context | Read three profile facts and three stories approved for mention. Keep private stories and writing samples out of drafts. |
| 2 · Rank roles | Compare documented skills with three applications. Keep companies of interest eligible without implying I applied. |
| 3 · Find people | Match the selected job titles against nine fictional records. |
| 4 · Remove duplicates | Combine two records for the same person, preserving compatible contact details. Eight people remain. |
| 5 · Check channels | Hold one conflicting identity and skip one unreachable person. Six people use six of ten daily spots. |
| 6 · Draft messages | Three people have both channels, two have email only and one has LinkedIn only. That yields five emails and four LinkedIn notes. |
| 7 · Save queue | Save each draft against its run, person and channel. Show both attempts in the run history. |

For example, Jordan is a fictional frontend engineer whose team works on accessibility. RecruitFlow picks the approved story about rebuilding keyboard navigation and asks how the team approaches accessibility in day-to-day work. Jordan has email only, so the app never suggests a previous LinkedIn conversation.

## From sketch to working app

I started in FigJam with the decisions I usually make in my head. What happens if two profiles disagree? What if I have only an email address? What if I change my mind about sharing a story? I turned those questions into [16 connected Figma screens](https://www.figma.com/design/diljYcTRSWghDLdETmJlqj/RecruitFlow), including the less convenient states.

| [Morning queue](https://www.figma.com/design/diljYcTRSWghDLdETmJlqj/RecruitFlow?node-id=2-334) | [Applications](https://www.figma.com/design/diljYcTRSWghDLdETmJlqj/RecruitFlow?node-id=2-338) | [Profile](https://www.figma.com/design/diljYcTRSWghDLdETmJlqj/RecruitFlow?node-id=2-340) |
| --- | --- | --- |
| ![Queue with a selected person and draft](docs/submission/02%20-%20App%20images/Portraits/RecruitFlow-01-Morning-Queue.png) | ![Ranked applications and interests](docs/submission/02%20-%20App%20images/Portraits/RecruitFlow-02-Applications.png) | ![Personal stories with permission choices](docs/submission/02%20-%20App%20images/Portraits/RecruitFlow-03-Your-Stories.png) |

The gallery and phone artwork use screenshots from my earlier local build. The screenshots above the workflow table show the Replit version. The original Figma design also explores future features, including email approval.

[All screen links](docs/submission/03%20-%20Design/Figma%20links.txt) · [Offline FigJam diagram and screen index](docs/submission/03%20-%20Design/Figma%20and%20FigJam.pdf) · [Mobile profile](docs/screens/browser-phone-profile.jpg) · [Mobile recovery](docs/screens/demo-phone.jpg) · [Full image collection](docs/submission/02%20-%20App%20images)

I used Replit Agent to build the interface and the server in stages. I started with a repeatable set of fictional people and a local SQLite store. Then I connected the screens to the same run history, added a timeout I could reproduce, and tested refreshing and retrying from different views. Once those worked, I moved demo sessions to Neon so the deployed app could keep progress across server restarts.

One deployment returned HTTP 503. The connection string had to satisfy the app’s host and TLS checks. I corrected the SSL mode to `verify-full`, kept the restricted database role and ran the recovery scenario again on the published site. The guard stayed in place.

## System architecture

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

The client requests one step at a time. The server owns the decisions and the saved state. On refresh, the client reads the current workspace revision. A delayed response cannot overwrite a newer one. The cleanup job runs separately from the app and can request removal of expired demo sessions.

### What happens on retry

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

Three rules make this work. PostgreSQL locks the session row while a change is applied. The [engine](artifacts/api-server/src/recruitflow/engine.ts) ignores stale step or attempt numbers. Before writing, it checks the combination of **run + person + channel**. A repeated request can reuse an existing draft without duplicating it.

## Stack and trade-offs

| Choice | Why I used it | Cost or limit |
| --- | --- | --- |
| Expo, React Native, Expo Router and TypeScript | One interface adapts to a desktop workspace and a phone’s list and detail views. | A phone-sized browser test cannot establish how the app feels on a physical device. |
| Node.js 24, Express, OpenAPI, Orval, Zod and TanStack Query | One contract describes the requests, generated client and server validation. | Contract changes require regenerating the types and checking both sides. |
| Skill overlap and rule-based drafting | I can explain every match and trace each opening sentence to an approved story. | Templates offer less variety and keyword matching can miss equivalent skills. |
| SQLite locally and PostgreSQL JSONB on Neon | A single transaction saves a session’s drafts, progress and events together. | A large history would make whole-session updates expensive. I would split durable records into separate tables. |
| Fictional contacts and explicit review | Apollo’s people search required a paid plan. Sample data lets every reviewer reproduce the same edge cases without spending credits or contacting anyone. | The demo cannot establish real contact accuracy or delivery rates. |

## How I used MCP and managed secrets

I used Model Context Protocol (MCP) connections during development to inspect the Figma design, review the Replit project and check the Neon branch and role permissions. I used GitHub for the scheduled cleanup workflow. These tools helped me verify the build. A visitor’s session runs through the app’s own API.

- **Separate credentials.** I kept the demo database URL in Replit Secrets. The cleanup job uses a separate secret shared through GitHub Actions and Replit. It can call the maintenance endpoint without holding the database password.
- **Separate data.** The [Neon adapter](artifacts/api-server/src/recruitflow/neon-store.ts) checks the reviewed pooled host, TLS mode, database marker, schema version and role privileges. It rolls back a test write before accepting sessions. If verification fails, the demo stops with a 503. It never falls back to private records.
- **Limited sessions.** Each visitor gets a random token. The server stores its hash. The [storage policy](artifacts/api-server/src/recruitflow/storage-policy.ts) limits sessions to 24 hours idle, seven days total, 256 KiB each and 200 active sessions.
- **Permission changes.** Withdrawing a story invalidates drafts that rely on it. A stale copy action is rejected even if another screen still has the old draft. Unrelated edits survive.
- **Public inputs.** The [demo routes](artifacts/api-server/src/routes/recruitflow.ts) restrict edits to sample choices. Private uploads and live sending stay disabled. Opening a profile and confirming contact are separate actions.

## Run the checks

Use Node.js 24 and the pnpm version pinned in [package.json](package.json). The core tests use fictional inputs and local storage. They require no provider keys.

~~~sh
pnpm install --frozen-lockfile
pnpm --filter @workspace/api-server test
pnpm run typecheck
~~~

The [core suite](artifacts/api-server/tests/recruitflow.test.ts) covers recovery, duplicate requests, story withdrawal, channel availability, session expiry and daily limits. All **29 tests** passed in the submission check.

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

## What I’ll build next

I’ll start with verified contact discovery in a private workspace. For each match, I want to show the source and let the user resolve conflicting evidence. Then I’ll add email through a connected account, with approval tied to the exact recipient and draft version. If a provider times out after accepting a message, I’ll check delivery status before allowing another send. Recovering a missing draft and resending an email carry very different risks.
