# RecruitFlow

[Open the live app](https://recruitflow.replit.app/) · [Try the Figma prototype](https://www.figma.com/proto/diljYcTRSWghDLdETmJlqj/RecruitFlow?node-id=2-334) · [Follow the FigJam workflow](https://www.figma.com/board/QeXhKiYae9Mw3YMpyL4Qv3) · [Read the project brief](docs/submission/RecruitFlow%20-%20Project%20brief.pdf)

**RecruitFlow recommends people to reach out to after you apply for a job.** It shows which role, team or product led to each recommendation and helps you decide what to say.

I’m Olaoluwa. I built RecruitFlow for Replit’s **Build an App that Shows Its Work** design challenge, which asked us to automate a task we usually do by hand.

When my friends and I are recruiting, we’ll often find someone on LinkedIn and tell ourselves we’ll reach out later. Sometimes we never get around to it. Other times, we end up rereading the job description and going through the person’s profile all over again just to figure out what to say.

![Six RecruitFlow designs covering the morning queue, applications, story permissions, channel drafts, workflow and recovery](docs/submission/02%20-%20App%20images/Galleries/RecruitFlow-Gallery.jpg)

[Try the public demo](https://recruitflow.replit.app/) with fictional applications and people. You can review the recommendations, read the drafts and see how the app recovers from a failed run. There’s no sign-in, and nothing gets sent.

For recommendations based on **your own applications**, follow the [optional Apollo setup](setup.md) in a private copy of the project. Apollo may require a paid plan for People Search.

## Building RecruitFlow on Replit

Two questions shaped the build. **Why did this person come up?** And **where did that sentence about my experience come from?**

### From the design to a working app

The [FigJam workflow](https://www.figma.com/board/QeXhKiYae9Mw3YMpyL4Qv3) maps out the steps between applying for a job and reaching out. The [16 Figma screens](https://www.figma.com/design/diljYcTRSWghDLdETmJlqj/RecruitFlow) show what happens along the way, including a failed run and its recovery in frames 8 through 11.

**Replit Agent** helped turn those designs into an Expo and React Native interface and an Express API. One example is the **Why this person** section in the morning queue. The server compares the person’s work with the application and records what matched. The interface shows that explanation next to the draft and the experience it draws from. That gives the reviewer enough context to decide whether the message makes sense.

| [Morning queue](https://www.figma.com/design/diljYcTRSWghDLdETmJlqj/RecruitFlow?node-id=2-334) | [Applications](https://www.figma.com/design/diljYcTRSWghDLdETmJlqj/RecruitFlow?node-id=2-338) | [Profile](https://www.figma.com/design/diljYcTRSWghDLdETmJlqj/RecruitFlow?node-id=2-340) |
| --- | --- | --- |
| ![Queue with a selected person and draft](docs/submission/02%20-%20App%20images/Portraits/RecruitFlow-01-Morning-Queue.png) | ![Ranked applications and interests](docs/submission/02%20-%20App%20images/Portraits/RecruitFlow-02-Applications.png) | ![Personal stories with permission choices](docs/submission/02%20-%20App%20images/Portraits/RecruitFlow-03-Your-Stories.png) |

The phone previews and gallery use screenshots from an earlier local build. The recovery screenshots below show Replit Preview and the published app. The Figma prototype also explores email approval, which is still a planned feature.

[All screen links](docs/submission/03%20-%20Design/Figma%20links.txt) · [Offline FigJam diagram and screen index](docs/submission/03%20-%20Design/Figma%20and%20FigJam.pdf) · [Mobile profile](docs/screens/browser-phone-profile.jpg) · [Mobile recovery](docs/screens/demo-phone.jpg) · [Full image collection](docs/submission/02%20-%20App%20images)

### Running both services in one workspace

The [Replit project](.replit) uses a pnpm workspace. Pressing **Run** starts the **Project** workflow. Replit routes requests to two services so the same preview can display a draft and show the server events behind it.

| Service | What runs on Replit |
| --- | --- |
| [Mobile and web interface](artifacts/mobile/.replit-artifact/artifact.toml) | Expo serves the app at `/`. The morning queue, applications, profile and workflow history share the same React Native components across screen sizes. |
| [API server](artifacts/api-server/.replit-artifact/artifact.toml) | Node.js 24 and Express handle `/api`. The server ranks applications, checks identities and saves each draft with the progress of the run. Replit checks `/api/healthz` at startup in the published deployment. |

**Replit Preview** made it possible to check the whole workflow in one place. The most useful test was to edit a saved draft, refresh during an interruption and see whether the edit survived recovery. The [browser test](scripts/src/test-recruitflow-browser.mjs) repeats that check and compares all seven original drafts after the retry.

### What changed when the app went live

Local development uses SQLite so contributors can run the fictional examples without setting up a database. The published app uses **Replit Autoscale** with a dedicated Neon PostgreSQL database. Saving the run in Neon lets a new server instance pick up where the previous one left off.

The first published version showed **“The desk didn’t open”** even though the app worked in Preview. The deployed API returned HTTP 503 because the connection string had `verify-full` on the wrong setting. Setting `sslmode=verify-full` in **Replit Secrets** allowed the server to verify the database connection. The same recovery test then worked on the [published app](https://recruitflow.replit.app/).

## Try the recovery scenario

The public demo includes a simulated timeout after **7 of 9 drafts**. It’s a way to check whether the app can finish the work without losing edits or creating duplicates.

1. Go to **How it works**. If the run has finished, choose **Try recovery scenario**.
2. Once seven drafts are saved, refresh the page. The same seven should still be there.
3. Select **Recover 2 missing messages**. Check **Save queue** for nine drafts, zero duplicates and zero sends.
4. Open **Morning queue** and select Jordan Ellis to see the email and the experience behind it.

| Before recovery · Replit preview | After recovery · live deployment |
| --- | --- |
| [![Interrupted run with seven saved drafts and an option to recover two](docs/screens/browser-interrupted-desktop.jpg)](docs/screens/browser-interrupted-desktop.jpg) | [![Completed seven-step workflow showing nine messages saved for six people](docs/submission/01%20-%20Live%20demo/How-It-Works-Live.jpg)](docs/submission/01%20-%20Live%20demo/How-It-Works-Live.jpg) |

## How the recommendations work

Take the sample frontend role at Cedar Health. The job is on the **Patient Experience** team, working on **Care Navigation**. Two people come up for different reasons.

- **Jordan Ellis** is a frontend engineer on Patient Experience. Both the role and the team match.
- **Nina Patel** is an engineering manager whose team is listed as Care Navigation. That matches the product in the job description.

The [matching code](artifacts/api-server/src/recruitflow/recommendations.ts) checks every active application at the same company. Recent applications get a small boost, so a closer team or product match can still put an older application first. The demo also considers approved experience and companies saved as interests. Rejected and withdrawn applications no longer count toward a recommendation.

### How a match becomes a draft

Jordan works on accessibility. Of the three stories Avery Morgan approved for use in messages, the closest match was about keyboard navigation. Here’s the resulting email from the demo.

> Hi Jordan,
>
> I rebuilt the keyboard navigation in a campus volunteering app using React and TypeScript.
>
> I'm exploring patient experience at Cedar Health. How does your team approach accessibility in day-to-day work?
>
> Thank you,<br>
> Avery Morgan

Jordan’s sample record has an email address only. When both channels are available, RecruitFlow prepares separate drafts. Opening a LinkedIn profile and confirming that a message was sent are separate actions, so an email won’t claim a conversation happened just because someone opened a profile.

### Why six people get nine drafts

The demo’s daily limit is **10 new people**. Someone with both email and LinkedIn counts once. The **How it works** screen shows how the sample run gets from nine records to six people and nine messages.

| Step | What happened in the sample run |
| --- | --- |
| Load context | Three profile facts and three approved stories were available. Private stories and writing samples used only for tone stayed out of the drafts. |
| Rank roles | RecruitFlow compared three job descriptions with the approved experience. |
| Find people | Nine fictional records matched the selected companies and job titles. |
| Remove duplicates | Two records described the same person. Combining their contact details left eight people. |
| Check channels | One person had conflicting details and another had no usable contact information. Six people qualified, leaving four spots for the day. |
| Draft messages | Three people had both channels, two had email only and one had LinkedIn only. That gave the reviewer five emails and four LinkedIn notes. |
| Save queue | The server saved all nine drafts and kept the history of both attempts. |

## System architecture

Each request advances the run by one step. The server records the outcome and timing for **How it works**. Timings cover the server logic for that step and exclude network latency and database commit time.

~~~mermaid
flowchart TB
    UI["Expo and React Native on Replit"]
    Client["TanStack Query and OpenAPI client"]
    API["Express API on Replit"]
    Engine["Ranking, identity checks and drafts"]
    Store{"Session storage"}
    PG[("Neon PostgreSQL")]
    SQ[("SQLite")]
    Job["Scheduled GitHub Actions job"]
    UI <--> Client
    Client <-->|"Requests and workspace revisions"| API
    API -->|"Advance or retry"| Engine
    Engine <-->|"Save progress and events"| Store
    Store -->|"Published demo"| PG
    Store -->|"Development only"| SQ
    Job -.->|"Authenticated expiry cleanup"| API
    classDef pine fill:#153c34,color:#ffffff,stroke:#153c34
    classDef mint fill:#dfefe4,color:#143b33,stroke:#698b78
    class UI,Engine pine
    class Client,API,PG,SQ,Store,Job mint
~~~

### What happens if someone clicks retry twice?

The [workflow engine](artifacts/api-server/src/recruitflow/engine.ts) checks the step and attempt number on each request. PostgreSQL locks the session row during the update. If another request arrives for a step that already finished, the server skips it.

Before creating a draft, the engine checks for an existing draft for the same person, channel and run. That’s how the first seven drafts survive a retry, including any edits made before the interruption.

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

If a phone and laptop load different versions of the same session, the [app keeps the newer version](artifacts/mobile/lib/workspaceState.ts). Withdrawing permission to use a story blocks outdated drafts that relied on it. Edits to unrelated drafts stay intact.

### Where Apollo fits in

In a [private copy](setup.md), enter up to five active applications, choose job titles and tap **Recommend people**. Clerk identifies the signed-in owner. The [server](artifacts/api-server/src/recruitflow/apollo.ts) sends Apollo the selected domains and search titles, checks current employers, removes duplicate IDs and ranks up to ten recommendations. A product name in someone’s title is a clue worth checking, especially when their team isn’t listed.

The [private screen](artifacts/mobile/app/private.tsx) keeps applications and results in memory. They stay out of the public demo database and draft queue. Private search doesn’t import application history, look up email addresses or send messages.

## Technology choices and trade-offs

| Technology | What it makes possible | Trade-off |
| --- | --- | --- |
| Replit Agent, Preview and Autoscale | Build and test the interface and API together, then publish them behind one URL. | A working preview can still miss deployment issues. The published app needs its own storage and recovery checks. |
| Expo, React Native, Expo Router and TypeScript | Review a draft on a phone or browse the full queue on a laptop. | A phone-sized browser preview still needs follow-up testing on physical devices. |
| Express, OpenAPI, Orval, Zod and TanStack Query | Generate client and validation code from a shared API definition. | Changes to the API require regenerating and checking both sides. |
| Keyword matching and templates | Trace a sentence back to an approved story without a model call. | Different wording can hide a good match, and repeated templates can sound similar. |
| SQLite and Neon PostgreSQL | Save drafts and progress together in one transaction. | Rewriting a whole session as JSON gets more expensive as the history grows. Separate draft and event tables would help. |
| Clerk and Apollo People Search | Restrict live searches to the owner of each private copy. | Account eligibility varies. Masked names and employer name differences can make matches harder to verify. |

## MCP, secrets and privacy

During development, Model Context Protocol (MCP) connections helped inspect the Figma screens, review the Replit project and verify the Neon branch and role permissions. Visitors only need the published Replit link. The app uses its own API at runtime.

- The server reads the demo database connection string from **Replit Secrets**. A scheduled GitHub Actions job uses a separate shared secret to request cleanup through the API, so the job never needs the database password.
- The [Neon adapter](artifacts/api-server/src/recruitflow/neon-store.ts) verifies the host, TLS settings, database marker, schema version and restricted role. It runs a test write and rolls it back. If a check fails, the demo stops without trying a private database.
- Each visitor gets a random token. The server stores its hash. The [storage policy](artifacts/api-server/src/recruitflow/storage-policy.ts) allows up to 200 sessions of 256 KiB each. Sessions expire after 24 hours of inactivity or seven days total.
- The [demo API](artifacts/api-server/src/routes/recruitflow.ts) accepts predefined sample edits. Visitors can’t upload a résumé or send an email through the demo.

## Running the tests

The [core tests](artifacts/api-server/tests/recruitflow.test.ts) cover recovery, duplicate requests, session isolation, story permissions and daily limits. The [recommendation tests](artifacts/api-server/tests/recommendations.test.ts) use simulated Apollo responses to check employer changes, access restrictions and rate limits.

Use Node.js 24 and the pnpm version in [package.json](package.json). You can run the core tests locally without any provider keys.

~~~sh
pnpm install --frozen-lockfile
pnpm --filter @workspace/api-server test
pnpm run typecheck
~~~

<details>
<summary>Replit preview and integration tests</summary>

In a Replit development workspace, install dependencies and run the **Project** workflow. The mobile service serves the Expo interface at the root and the API service handles `/api`. The local demo uses SQLite when the dedicated Neon URL is absent. For the public demo, leave private access off. The [migration proposals](docs/migrations) are for review and the isolated database test. The app does not apply them on startup.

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

The goal is to make reaching out possible in **two clicks**. Choose a recommended person, then review and approve the exact message and recipient. The next steps are verifying contact details and connecting an email account. If a provider times out, RecruitFlow will need to check whether the message went through before offering to send it again.

## Community contributions

RecruitFlow is open to community contributions. A good place to start is a recommendation that feels off, a screen that’s hard to use on your phone or a recovery case the tests missed.

[Open an issue](https://github.com/jamesolaoluwa/RecruitFlow/issues) or [submit a pull request](https://github.com/jamesolaoluwa/RecruitFlow/pulls). A short example of what you expected and what happened helps a lot. Please use fictional data in examples and screenshots. I’ll review contributions and share feedback where needed.

Thanks to Replit and Replit Core for the challenge!
