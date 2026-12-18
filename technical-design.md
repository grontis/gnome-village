# Gnome Village: technical design

Status: draft · Last updated 2026-12-17

## Summary

Gnome Village is an accessible learning game for elementary students with significant support needs, built as a web app that runs on any classroom tablet or Chromebook. This document records the technical design agreed so far and the work still open. It is a first draft for review by the engineer and the special education teacher behind the concept.

The design rests on four choices:

- **A DOM-first web client** in React and TypeScript, because real HTML elements work with switch access and screen readers without an extra layer.
- **An engine kept apart from the game**, so the learning logic can later serve other lessons with different content.
- **A trial log as the core record**, because progress data for IEP meetings is what a district would pay for.
- **A local-only prototype first**, with an AWS serverless backend (ASP.NET Core and DynamoDB) added once the core loop works on classroom devices.

One choice is still open: whether prompts use pre-recorded audio or browser speech. The decisions table marks it.

## Goals and constraints

Six goals shape every choice below. The first four come from the engineer's brief and the last two from the teacher's concept document.

| Goal | What it means for the design |
| --- | --- |
| Runs on low-spec devices on any platform | A browser app installable as a PWA, with no app-store install and a small download |
| Touch and other accessibility input devices | Input handled as intents, so touch, keyboard and switches are interchangeable |
| Reusable beyond this one game | Learning logic, activity mechanics and game presentation in separate layers, with content as data |
| Privacy and security from day one | The system holds as little student data as possible, and no real student data during development |
| Evidence that the intervention works | Every trial is logged, with separate baseline, probe and play modes |
| Usable in a classroom | Works offline, and a teacher can pause and resume a session at any point |

The long-term aim is a small engine for educational content that non-technical teachers can build lessons on. The prototype serves one game, but its structure lays out that engine.

## Decisions at a glance

Nine choices are decided and one is open. Each row names what was set aside and the reason for the choice.

| Area | Choice | Set aside | Reason | Status |
| --- | --- | --- | --- | --- |
| Student client | DOM-first web app, installable as a PWA | Canvas game engines, Flutter, Godot, Unity | Native elements work with assistive technology | Decided |
| Framework | React with TypeScript | Svelte, Solid | The engineer knows it, and it has the largest hiring pool | Decided |
| Input | Intent-based adapters; untimed, turn-based play | Touch-only handlers | Switch access can be added without rework | Decided |
| Code structure | Learning core, activity templates, game layer | A full engine or authoring tool up front | Keeps reuse possible without building it early | Decided |
| Prototype data | Local only: outbox plus CSV export | A backend from day one | No privacy exposure, and the fastest path to classroom testing | Decided |
| Backend | AWS serverless, C# with ASP.NET Core | Hosted backend services | The engineer's strongest stack, with little to operate | Decided |
| Database | DynamoDB | Postgres | Fits Lambda and append-only writes; costs little when idle | Decided |
| Sync | Two one-way streams: trials up, config down | Online-only; general sync engines | One writer per record, so nothing to merge | Decided |
| Privacy | Coded IDs, no student logins, no third-party SDKs | Named student accounts | Data the system never holds cannot leak | Decided |
| Audio | Pre-recorded clips | Browser speech synthesis | The same voice on every device | Open |

## System architecture

A session runs entirely on the classroom device, and the backend only stores trials and serves configuration.

```mermaid
flowchart LR
  subgraph device["Classroom device (built in prototype zero)"]
    game["Game layer<br/>Gnome village, lanterns, rewards and story"]
    templates["Activity templates<br/>Pick one of N, filled by content, driven by intents"]
    core["Learning core<br/>Skills, items, mastery, session modes, trial log"]
    input["Input adapters<br/>Touch and keyboard now, switch and others later"]
    outbox["Trial outbox<br/>Append-only log in IndexedDB, CSV export"]
    cache["Config cache<br/>Goals, profiles, content, read-only on the device"]
    game --> templates --> core
    input --> templates
    core --> outbox
    cache --> core
  end
  subgraph backend["AWS backend (later)"]
    api["API<br/>ASP.NET Core on Lambda"]
    events[("Event store<br/>DynamoDB")]
    config[("Config store<br/>DynamoDB, set from the teacher dashboard")]
    api --> events
    config --> api
  end
  outbox -. trials up .-> api
  api -. config down .-> cache
```

The device holds every layer the game needs, so a session works with no network. Solid arrows show which part depends on which. The dashed arrows are the two sync streams that arrive with the backend: trials go up through the API, and configuration comes down. Later sections cover each part.

## Student client

The student client is a static single-page app in React and TypeScript that installs as a PWA. One codebase covers Chromebooks, iPads and Android tablets, and nothing goes through an app store.

The pilot loop is "hear a prompt, tap one of two or three large targets, get feedback." That is closer to an accessible interface than to a game, which is why the client renders with HTML elements instead of a canvas engine.

Rules for the client:

- **Every interactive element is a native, focusable HTML element.** Switch scanning and screen readers find a real button without extra work.
- **Animation uses CSS and SVG.** A canvas may be added later for decoration only, hidden from assistive technology.
- **No server rendering.** The app is static files, which suits offline use and keeps hosting simple.
- **The learning core imports nothing from React.** React renders what the core decides.
- **The app works offline.** A service worker caches the app and its content, and trials are written to IndexedDB on the device.

### Audio (undecided)

The proposal is that prompts and feedback play from pre-recorded clips, and it is not yet decided. Browser speech synthesis uses different voices on different devices, and a consistent voice matters for these students. Clips stay short and can be interrupted or muted, so they do not talk over a student's communication device.

### Art and visual assets

The prototype uses simple AI-generated art, and the design keeps all art replaceable. The team has no artist, so custom art waits until the core loop is proven with students.

- **Art is content, not code.** The game layer asks for an asset by name, such as "lantern lit," and a theme pack maps each name to a file. An artist can later deliver a replacement pack with no code changes.
- **A flat vector style.** SVG shapes scale to any screen, stay small and animate with CSS.
- **AI-generated art for the prototype.** The prototype's SVG art was generated with AI for this project, instead of coming from a public-domain pack such as [Kenney's game assets](https://kenney.nl/support). Copyright in AI-generated art is unsettled, so this art is a placeholder until an artist replaces it.
- **A license ledger from the first asset.** One file lists each asset, its source and its license. Assets licensed for non-commercial use only are excluded, because the product is meant to be sold.
- **The letterforms matter most.** In a letter-recognition pilot the font is the main visual asset. [Andika](https://fontsource.org/fonts/andika/about) was designed for beginning readers and carries the SIL Open Font License, so it is a candidate for the teacher to review. The app serves its own font files.

## Accessibility and input

The client targets WCAG 2.1 Level AA and is built so that accessibility input devices can be added without changing the activities. WCAG 2.1 AA is also the standard school districts must meet under the ADA Title II web rule, so procurement will ask for it.

### Input as intents

Activities never handle raw touch events. They receive intents such as "select choice 2," "repeat the prompt" and "pause." An input adapter turns a device's signals into those intents.

- **Built in the prototype:** touch and keyboard adapters.
- **Added later:** switch-specific behavior, eye gaze and other devices, each as a new adapter.

Many switch interfaces send keyboard keys, so solid keyboard support covers much of switch access.

### Design rules that follow

- **Nothing runs on a clock.** No prompt expires, advances or scores by time. Any delay is a per-student setting.
- **No action needs a gesture.** Drag, swipe, long-press and hover always have a single-select equivalent.
- **Few focusable elements, in a sensible order.** Each extra button is another scan step for a switch user.
- **Every game mechanic is turn-based.** The teacher's turn-based battle idea fits this rule.
- **Responses are selections only.** The game never requires speech or typing.

### Accessibility profile

Each student has a profile, stored as data, that the activities read. It turns "accessibility changes gameplay" into configuration of one game.

| Setting | Example values |
| --- | --- |
| Input modality | Touch, keyboard, switch |
| Number of choices | 2 or 3 |
| Target size | Standard, large |
| Audio | On, off, repeat on request |
| Motion | Full, reduced |

### Students who use AAC devices

Some students communicate through a tablet app that speaks symbols they tap. If that tablet is locked to the communication app, the game needs a second device. The game's tap-one-of-N interaction mirrors what these students already do all day.

The game measures receptive identification ("tap the B") and cannot measure expressive identification ("what letter is this?"). An IEP goal written expressively is not directly evidenced by the game's data.

## Learning core and content model

The code is split into three layers so that the learning logic outlives any one game. Each layer may depend only on the one below it.

| Layer | Owns | Knows nothing about |
| --- | --- | --- |
| Game layer | The gnome village, lanterns, rewards and story | How a trial is scored or what counts as mastery |
| Activity templates | A mechanic such as "pick one of N," filled entirely by content | Which game it is running inside |
| Learning core | Skills, items, prompt levels, session modes, mastery rules and the trial log | Any user interface |

The game layer only listens for events from the core, such as "trial correct" and "skill mastered." A mastered letter relighting a lantern is a game-layer reaction to a core event.

### Session modes

The core runs three kinds of session, as the concept document defines them:

- **Baseline:** a fixed set of items with no hints, before any play.
- **Probe:** a short, unhinted check, repeated on a schedule and graphed against the IEP criterion.
- **Play:** the game itself, with hints and unlimited retries.

Baseline and probe sessions must be identical each time they run, so their logic lives in the core and the game layer cannot change it.

### Content as data

Skills, items and goals are validated JSON, loaded at runtime. An IEP goal becomes a small configuration record: a skill, an item set and a mastery criterion. The sketch below is illustrative, and its numbers are the draft values from the concept document.

```json
{
  "goal_id": "g-001",
  "skill_id": "letter-recognition-uppercase",
  "items": ["A", "B", "C", "D"],
  "choices_shown": 3,
  "mastery": { "accuracy": 0.8, "consecutive_probes": 3 }
}
```

The pilot ships one template (pick one of N) and one skill (uppercase letter recognition). A later authoring tool for teachers is a form that writes this same JSON, and it waits until a second game proves which parts are truly shared.

## Trial event log

Every response a student makes is stored as one immutable event, and this log is the system's core record. Progress graphs, mastery status and game progress are all computed from it.

### Rules

- **Append-only.** The device never edits or deletes a trial.
- **Client-generated IDs.** Each trial gets a UUID on the device, which makes re-sending safe.
- **Corrections are new events.** A teacher voiding a session adds an event that refers to the trials it voids.
- **Derived data is recomputable.** If a mastery rule changes, results are rebuilt from the raw events.
- **Versioned.** Each event records the schema, app and configuration versions that produced it.

### Fields

The first fourteen fields come from the concept document. The last six are additions from this design.

| Field | Type | Notes |
| --- | --- | --- |
| `trial_id` | UUID | Unique per trial, generated on the device |
| `student_code` | string | Coded ID, never a name |
| `session_id` | string | One per sitting |
| `session_type` | enum | baseline, probe or play |
| `skill_id` | string | Maps to the skill taxonomy |
| `item_id` | string | Which item was shown |
| `choices_shown` | array | The options presented, in display order |
| `response` | string | What the student selected |
| `correct` | boolean | Computed by the learning core |
| `prompt_level` | integer | 0 none, 1 read-aloud repeated, 2 visual cue |
| `retry_count` | integer | Wrong selections before the correct one |
| `response_ms` | integer | Time from prompt to selection |
| `timestamp` | ISO 8601 | Device time |
| `app_version` | string | Which build produced the event |
| `seq` | integer | Order of the trial within its session |
| `correct_position` | integer | Where the right answer sat, to detect position bias |
| `input_modality` | enum | touch, keyboard or switch |
| `config_version` | string | The goal and profile configuration in force |
| `schema_version` | integer | Version of this event format |
| `received_at` | ISO 8601 | Server time, added on ingest |

Two fields need care when read. `response_ms` for a switch user mostly measures scan timing, so reports must not mix modalities. Device clocks drift, so `timestamp` orders trials within a session and `received_at` orders them across devices.

## Data flow and sync

Data stays on the device in the prototype, and sync is added later as two one-way streams. The prototype is built so that adding sync changes nothing in the game.

### Prototype: local only (decided)

- Trials are written to an outbox in IndexedDB.
- Configuration loads from a JSON file bundled with the app.
- A CSV export reads from the outbox, so a teacher can review a session's data.

### Later: two one-way streams (decided)

Every record has exactly one writer. The device is the only writer of trials and the server is the only writer of configuration, so the two sides never edit the same record and nothing needs merging.

Trials flow up:

1. The game writes each trial to the outbox first and never waits on the network.
2. When online, a background task posts unsent trials in batches.
3. The server ignores any `trial_id` it already holds, so a retry cannot create duplicates.
4. The server returns the IDs it now holds, and the device marks them as synced.

Configuration flows down:

- The device fetches the current snapshot of goals, accessibility profiles and content when online, and caches it.
- The device never changes configuration.
- A session keeps the configuration version it started with.

### Edge cases

| Case | Handling |
| --- | --- |
| A goal changes while a device is offline | The student plays the old goal until the next fetch; each trial records the version used |
| A student switches devices | The server sends a progress summary down with the configuration |
| The browser evicts local storage | Sync at every opportunity, request persistent storage, and show teachers an "unsynced sessions" indicator |
| A device clock is wrong | Device time orders trials within a session; server time is added on ingest |

## Backend

The backend is an ASP.NET Core application in C#, hosted on AWS Lambda, with DynamoDB for storage. It is not part of the prototype and is built once the core loop is proven on classroom devices.

### Hosting

- **An ordinary ASP.NET Core app.** Hosting it on Lambda keeps the code portable to a container later.
- **Runtime.** Lambda has supported .NET 10 as a managed runtime since January 8, 2026 ([AWS announcement](https://aws.amazon.com/about-aws/whats-new/2026/01/aws-lambda-dot-net-10/)).
- **Cold starts.** These are the known cost of .NET on Lambda. Lambda SnapStart is the first mitigation to test.
- **Why serverless.** Even a full district is light traffic. The gain is near-zero cost when school is out and little to operate for a solo developer.

### DynamoDB

DynamoDB fits the write side well: a conditional write on the trial's key gives duplicate-free ingest, there are no connection pools to manage from Lambda, and on-demand billing costs little when idle.

Its cost is on the read side, because it only answers queries its keys were designed for. The access patterns below and the key design are settled in the implementation plan that follows this document.

| Access pattern | Used by |
| --- | --- |
| One student's trials for a skill, in time order | Progress graph |
| A classroom's students with current status per goal | Teacher dashboard |
| The current configuration snapshot for a device | Config fetch |
| Everything held for one student | Export and deletion requests |
| Everything held for one district | Contract end, district data requests |

A draft key design to carry into that plan:

- **Partition key:** district ID plus student code, so one student's data is a single partition.
- **Sort key for trials:** device timestamp plus `trial_id`, so a retried write lands on the same key and is rejected as a duplicate.

Cross-student analysis, such as average gain by skill for the pilot's efficacy evidence, does not suit DynamoDB. The route is [exporting the table to Amazon S3](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/S3DataExport.HowItWorks.html) and querying it with SQL in Athena. At pilot scale a CSV export is enough.

### Shared contract

The client is TypeScript and the backend is C#, so the trial event and configuration formats are defined once, in JSON Schema or OpenAPI. Types for both languages are generated from that definition.

### Teacher dashboard and district integration

The teacher dashboard is a separate, ordinary web app on the same API. Districts will later expect sign-in through their Google or Microsoft accounts and class lists imported from a rostering service. Neither is built yet, and the API leaves room for both. How teachers sign in before then is not yet designed.

## Privacy and security

The strongest protection is to hold as little student data as possible, and the design starts from that. This section is an engineering reading of the rules, not legal advice. District counsel reviews the system before any real student uses it.

### Data minimization (decided)

- **No student identity on the server.** Students are coded IDs, and the teacher keeps the key that maps codes to names.
- **No student logins.** A teacher starts each session on the device.
- **No third-party SDKs.** No analytics, hosted fonts, ad code or crash reporters run in the student client.
- **Sample data in development.** Real student data enters only after district approval.

### Rules that apply

| Rule | What it requires here | Design response |
| --- | --- | --- |
| FERPA | The concept document treats trial logs tied to a student as education records | Coded IDs; the district controls the data under a contract |
| [COPPA, amended rule](https://www.federalregister.gov/documents/2025/04/22/2025-05904/childrens-online-privacy-protection-rule) | Compliance has been required since April 22, 2026. The FTC did not finalize its ed tech amendments and enforces under existing guidance | No data collected beyond the educational purpose; no third-party code in the client |
| [Colorado Student Data Transparency and Security Act](https://www.cde.state.co.us/node/48832) | Use student data only as the contract allows; no selling, targeted advertising or profiling; a published plain-language list of data collected; a comprehensive security program; destruction on request and at contract end; prompt notice of misuse; the same terms for subcontractors | A short, documented data list; per-student deletion; AWS as the only subprocessor |
| [ADA Title II web rule](https://www.govinfo.gov/content/pkg/FR-2026-04-20/html/2026-07663.htm) | Districts must meet WCAG 2.1 AA by April 26, 2027 (population of 50,000 or more) or April 26, 2028 (smaller entities) | WCAG 2.1 AA as the client's baseline |

### Security controls

- **Encryption** in transit and at rest for everything the backend stores.
- **Tenant isolation.** Every key starts with the district ID, and access policies are scoped to that prefix.
- **Least-privilege device credentials.** A classroom device can write its own trials and read its own configuration, and nothing else.
- **Deletion and export by design.** One student's data sits under one key, so a destruction request is a single operation.
- **Audit logging** of every read and change to student data on the backend.
- **Minimal data on shared devices.** A device holds coded IDs only and clears synced trials.

## Prototype zero

Prototype zero is a static web app with no backend that runs one complete letter-recognition session on a real classroom device. It carries no privacy exposure, because it uses sample data and stores everything locally. The current plan is to support Chrome only at first, with Safari on iPad and other browsers added once the loop works.

### In scope

- A React and TypeScript PWA, served as static files and tested on Chrome.
- The three-layer split: learning core, one activity template (pick one of N), and a minimal game layer with the fog-and-lantern loop.
- Uppercase letter recognition content, loaded from JSON.
- Baseline, probe and play session modes.
- Touch and keyboard input through the intent model.
- An accessibility profile read from bundled configuration.
- The trial outbox in IndexedDB, with CSV export.
- Audio prompts, in whichever form is chosen.

### Out of scope

- The backend, sync, accounts and the teacher dashboard.
- Game systems beyond the lantern loop: creatures, gear, loot and the home space.
- Hands-on testing with switch hardware, and any in-app scanning.
- Real student data.

### What it must prove

1. The core loop runs end to end on the classroom's actual devices.
2. The teacher can read the exported data and finds the fields he needs for an IEP review.
3. The layer split holds: the game layer can be swapped without touching the learning core.
4. A session can be completed with the keyboard alone, which stands in for switch access.

## Phases after the prototype

Four phases follow in order, and each has a gate that must be passed before the next begins. No dates are set yet.

1. **Prototype zero.** Gate: the teacher runs a full session on classroom devices and confirms the data is usable.
2. **Pilot-ready build.** The backend, two-stream sync and a teacher dashboard with a progress graph against the IEP criterion. Gate: a signed district data agreement, district counsel review and research approval.
3. **Pilot with students.** Baseline, then regular probes, with real students under the district's approval. Gate: measurable change against baseline and teacher sign-off on the workflow.
4. **Platform.** More activity templates and skills, a teacher authoring tool, a parent view, district sign-on and rostering.

## Open questions and risks

Four questions need the teacher, and four need the engineer. Until the teacher's answers arrive, the design assumes any platform and no fixed pilot district.

### For the teacher

- [ ] Which devices will pilot students use? Until this is known, the client stays platform agnostic.
- [ ] Do any pilot students use switch access or AAC devices?
- [ ] Are the letter-recognition goals written receptively or expressively?
- [ ] Which district and school will host the pilot, and who approves research there? None is set yet.

### For the engineer

- [ ] Decide the audio approach: pre-recorded clips or browser speech synthesis.
- [ ] Settle the DynamoDB access patterns and key design in the implementation plan.
- [ ] Design teacher sign-in; the authentication approach is not yet chosen.
- [ ] Choose the symbol and art sources, and check their licenses for commercial use.

### Risks

| Risk | Mitigation |
| --- | --- |
| Scope creep from the larger game vision | Hold to the one-skill slice until the pilot is complete |
| No artist on the team, and game art takes more effort than code | AI-generated art in the prototype, loaded as a replaceable theme pack; commission an artist after the loop is proven |
| Unsynced data lost from a device | Local-only prototype uses sample data; later, sync often and show unsynced sessions |
| The game's data does not match how a goal is written | Confirm receptive or expressive wording before the pilot |
| District approval takes longer than the build | Start the district conversation during prototype zero |
| Reporting needs outgrow DynamoDB | Design access patterns first; use the S3 export for analysis |

## Sources

- [Children's Online Privacy Protection Rule, final amendments](https://www.federalregister.gov/documents/2025/04/22/2025-05904/childrens-online-privacy-protection-rule), Federal Register, April 22, 2025
- [School Service Contract Providers' obligations under the Student Data Transparency and Security Act](https://www.cde.state.co.us/node/48832), Colorado Department of Education
- [ADA Title II web and mobile accessibility rule, extension of compliance dates](https://www.govinfo.gov/content/pkg/FR-2026-04-20/html/2026-07663.htm), Federal Register, April 20, 2026
- [AWS Lambda adds support for .NET 10](https://aws.amazon.com/about-aws/whats-new/2026/01/aws-lambda-dot-net-10/), AWS, January 8, 2026
- [DynamoDB data export to Amazon S3: how it works](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/S3DataExport.HowItWorks.html), AWS documentation
- Special Education Game Design, the teacher's concept document (PDF shared with the engineer)
