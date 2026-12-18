# Gnome Village: technical spec for prototype zero

Status: draft 6 · Last updated 2026-12-16 · Builds on [technical-design.md](technical-design.md)

## Scope

This spec covers prototype zero: a static web app that runs complete letter-recognition sessions on one device, and logs every response. It is detailed enough to build from.

The backend, sync, sign-in and dashboard are not specified here. Where a prototype choice would be expensive to undo once they exist, such as the event format, the spec follows the design's long-term rules now.

The first version runs locally on the engineer's computer. Hosting, offline install and tablet testing come in the last step of the [build order](#build-order).

The prototype also has a small [settings panel](#settings-panel), so the teacher can try different values while playing. It is a convenience and not a requirement, so it stays small and is the first thing to cut if it slows the build.

## Where this spec settles or changes the design

Turning the design into something buildable exposed gaps and a few contradictions. Each has a default below, so none blocks work. **T** marks a default the teacher should confirm.

| # | Issue in the design | Default in this spec | |
| --- | --- | --- | --- |
| 1 | "Mastered" is defined on probes for a whole goal, but lanterns relight per letter during play | Two separate ideas. A letter is **lit** by play and is only a game reward. A goal is **met** by probes and is the only IEP measure | T |
| 2 | It is unclear whether a retried question is one trial or several. One row per question would always end "correct" and lose the wrong picks | One event per response. `presentation_index` groups the responses to one question | |
| 3 | `choices_shown` is in the goal and "number of choices" is in the student profile | The goal decides in baseline and probe; the profile decides in play | T |
| 4 | Baseline and probe have "no hints," but feedback and retries are not mentioned | One response per question, the same neutral acknowledgment whether right or wrong, no retry | T |
| 5 | Replaying the prompt is an accessibility feature, but `prompt_level` 1 is "read-aloud repeated," which is a hint | A replay the student asks for is allowed in every mode and counted in `replay_count`. Level 1 means the game repeated it after a wrong answer | T |
| 6 | With audio off, the prompt has to show the letter, which turns recognition into matching | Prompt and feedback audio are separate settings. `prompt_modality` is logged, and visually prompted probes do not count toward the goal | T |
| 7 | Sessions must be "identical each time," which lets a student memorize the order | One fixed form per goal, as designed. The format allows several equivalent forms later | T |
| 8 | Voids are events, but the log only defines trials | The log holds six event types, with trials as one of them | |
| 9 | A switch interface that sends key presses looks the same as a keyboard | The profile declares switch use; key input from that student is logged as `switch`. `mouse` is added to the enum | |
| 10 | The draft sort key uses device time, but ISO timestamps with offsets do not sort as text | Timestamps are UTC. The local offset is stored once per session | |
| 11 | The device never changes configuration, but the settings panel does | Panel settings are local overrides. They produce a `custom-` configuration version, so sessions run with them can always be told apart | |
| 12 | The concept document has a battle loop where correct answers charge the hero's action. The design reduced it to lanterns | A battle in the gnome village, worked out from the questions finished, in which the student chooses the moves. See [The battle](#the-battle) | T |
| 13 | The concept document gives the baseline 10 items per letter, and gives no length for a probe | Baseline and probe have separate lengths: 10 and 2 | T |
| 14 | In the concept document the student sees the letter as well as hearing it, which makes the task matching | The letter is shown in play, with a setting to turn that off. Baseline and probe only say it | T |

## Stack

| Concern | Choice | Note |
| --- | --- | --- |
| Build | Vite, TypeScript in strict mode | Static output only |
| UI | React, CSS Modules | No component library and no animation library |
| State | A plain reducer in the core, read through `useSyncExternalStore` | No state library |
| Validation | Zod, with JSON Schema generated from it | The generated files become the shared contract for the C# backend |
| Storage | IndexedDB through `idb` | |
| Offline | `vite-plugin-pwa` | Added in step 5. Precaches the app, content and fonts |
| Tests | Vitest, Playwright, axe | |

Versions are the current stable releases at scaffold time, pinned by the lockfile.

The app makes no network requests except to its own origin.

## Code structure

One package in the `prototype/` folder, with the layers as folders. Paths in this spec are relative to it. A lint rule fails the build when a layer imports something it should not.

```text
src/
  core/        Learning core. Pure TypeScript: no React, DOM, storage, clock or Math.random
  templates/   Activity templates: pick-one/, and pick-any/ for choices with no wrong answer
  games/       gnome-village/ and plain/
  input/       Touch, mouse and keyboard adapters
  platform/    IndexedDB, audio, clock, IDs, export
  settings/    Settings panel
  app/         Screens, routing, wiring
content/       Skills, goals, profiles (JSON)
themes/        Art packs and the license ledger
schemas/       Generated JSON Schema
```

| Folder | May import |
| --- | --- |
| `core` | Nothing else in `src` |
| `templates` | `core` |
| `games` | `templates`, `core` types |
| `input`, `platform` | `core` types |
| `settings`, `app` | Everything |

`games/plain` is an undecorated version of the same activity. It proves the layers are really separate, and it gives baseline and probe sessions a screen with no distractions.

## Learning core

### Interface

The core is a state machine. It receives commands, and returns the new state, events to store, and signals for the game layer.

```ts
function startSession(config: ResolvedConfig, start: SessionStart, ctx: Ctx): StepResult;
function step(state: SessionState, command: Command, ctx: Ctx): StepResult;
function restoreSession(events: LogEvent[], prior: PlayProgress): SessionState;

interface StepResult {
  state: SessionState;
  events: LogEvent[];   // stored, in order
  signals: Signal[];    // for the game layer, never stored
}

interface Ctx {
  wallTime: string;     // UTC ISO 8601
  monotonicMs: number;  // for response_ms
  newId: () => string;
  appVersion: string;
}

type Command =
  | { type: "prompt_finished"; heard: boolean }   // heard: a spoken prompt played to its end
  | { type: "select"; choiceIndex: number; modality: Modality }
  | { type: "replay_prompt" }
  | { type: "advance" }   // feedback has finished
  | { type: "pause" }
  | { type: "resume" }
  | { type: "end" };

type Signal =
  | { type: "prompt"; itemId: string; level: 0 | 1 | 2 }
  | { type: "response_recorded" }                        // baseline and probe
  | { type: "correct"; itemId: string }                  // play only
  | { type: "incorrect"; itemId: string }                // play only
  | { type: "item_lit"; itemId: string }                 // play only
  | { type: "session_finished"; sessionType: SessionType };
```

`prior` is the student's play progress from other sessions: correct answers counted for each letter, and the letters already lit. It is passed in when a session starts (inside `SessionStart`) and when one is restored, because lit letters depend on events outside the session.

Baseline and probe never emit `correct` or `incorrect`, so a game layer cannot reveal an answer by mistake.

### States

```mermaid
stateDiagram-v2
  [*] --> prompting
  prompting --> awaiting: prompt_finished
  awaiting --> prompting: replay_prompt
  awaiting --> feedback: select
  feedback --> prompting: advance (next question or retry)
  feedback --> ended: advance (last question done)
  ended --> [*]
```

- `pause` is accepted in any state except `ended`. `resume` replays the current prompt.
- `end` is accepted in any state and stops the session early.
- A command that does not apply to the current state is ignored. This is what absorbs a double tap.
- Choices become selectable when the prompt finishes. If speech fails or never reports that it ended, `prompt_finished` is sent anyway with `heard: false`, so a student is never stuck.

### Session rules

| | Baseline | Probe | Play |
| --- | --- | --- | --- |
| Questions | Every item × `baseline.trials_per_item` | Every item × `probe.trials_per_item` | `play.questions_per_session` |
| Order, distractors, positions | Fixed by `probe.form_seed` | Fixed by `probe.form_seed` | New random seed each session |
| Prompt | Spoken | Spoken | Spoken, and written if `play.show_letter` is on |
| Hints | None | None | Hint ladder |
| Retries | None | None | Until correct |
| Feedback | Neutral | Neutral | Correct or try again |
| Counts toward the goal | No | Yes, when completed | No |
| Can light a letter | No | No | Yes |

**Building the question list.** Questions come in blocks, each containing every item once in shuffled order. The same item never appears twice in a row, where the item set allows it. The correct answer's position is balanced across the list, so each position is right equally often, give or take one. Distractors come from `distractor_pool`, which defaults to the goal's own items. All randomness comes from a seeded generator inside the core, so a seed always gives the same list.

**Hint ladder (play).** After `play.hint_1_after` wrong answers on a question, the game repeats the prompt (level 1). After `play.hint_2_after`, it also highlights the right answer (level 2).

### Computed results

All of these are pure functions over the event log and are never stored.

- **Session accuracy:** correct first responses at prompt level 0, divided by questions answered.
- **Lit:** a letter is lit after `play.light_after` correct first responses without a hint, counted across all play sessions. It never goes out again.
- **Goal met:** the latest `mastery.consecutive_probes` probes each reached `mastery.accuracy`. Only probes that were completed, not voided, prompted by audio and run with the same probe settings count.
- **Baselines to compare with:** those that were completed, not voided, prompted by audio and asked for the same letters in the same way. Their length does not matter.
- **Active time:** the time that led up to each answer or pause. Pauses are left out, and so is time with the page hidden or the app closed.

The number of questions in a probe matters more than it looks. The table shows how often a student who is purely guessing would pass a single probe at 80%:

| Questions | Needed to pass | 3 choices | 2 choices |
| --- | --- | --- | --- |
| 4 | 4 | 1.2% | 6.3% |
| 5 | 4 | 4.5% | 18.8% |
| 8 | 7 | 0.3% | 3.5% |

Requiring three passes in a row makes a false "met" very unlikely in every case. The default is 8 questions: four letters, twice each.

## Event log

The format is at version 3. Version 1 had no `baseline` or `play.show_letter` in a session's settings, and no `both` in `prompt_modality`. Version 2 had no `play.choose_move`. Older events are brought up to date in memory when they are read, and the stored ones are never changed.

### Event types

| Type | When | Extra fields |
| --- | --- | --- |
| `session_started` | Session begins | `goal_id`, `seed`, `utc_offset_minutes`, `config` (full resolved copy) |
| `trial` | Each response | See below |
| `session_paused` | Pause, including when the page is hidden | None |
| `session_resumed` | Resume, including after a crash | None |
| `session_ended` | Session ends | `reason`: `completed` or `stopped` |
| `session_voided` | Teacher voids a session | `reason`: `wrong_student`, `interrupted`, `helped` or `other` |

Reasons are fixed lists and never free text, so nobody can type a student's name into the log.

Every event carries `event_id`, `event_type`, `schema_version`, `student_code`, `session_id`, `session_type`, `seq`, `timestamp`, `app_version` and `config_version`. `seq` counts all events in a session, not only trials.

### Trial fields

| Field | Definition |
| --- | --- |
| `skill_id`, `item_id` | As in the design |
| `presentation_index` | Which question this responds to, from 0. **New** |
| `choices_shown` | Item IDs in display order |
| `response` | Item ID selected |
| `correct` | `response === item_id` |
| `correct_position` | Index in `choices_shown`, from 0 |
| `prompt_level` | Highest hint given on this question before this response |
| `retry_count` | Wrong responses on this question before this one |
| `replay_count` | Student-requested replays before this response. **New** |
| `response_ms` | Time from choices becoming selectable to selection, less time paused. After a replay it restarts |
| `prompt_modality` | `audio`, `visual`, `both` when the letter was shown and heard, or `none` when a spoken prompt could not be played. **New** |
| `input_modality` | `touch`, `mouse`, `keyboard` or `switch` |

The design's `trial_id` is the trial's `event_id`, and the CSV export uses the name `trial_id`. `received_at` is added by the future server.

### Storage

- One IndexedDB database with an `events` store, keyed by `event_id` and indexed on `[session_id, seq]`.
- The storage module exposes `append` and `read` only. The single exception is "Delete all data" on the Sessions screen, which clears everything.
- Feedback shows immediately, but the next question waits until the trial is safely written.
- If a write fails, the session pauses, a message tells the teacher, and unsaved events stay in memory and can still be exported.
- The app calls `navigator.storage.persist()` at first start.

### Interrupted sessions

A session with no `session_ended` event was interrupted. On the next start, the app offers the teacher "Continue" or "Stop this session" (asks to confirm). Continue rebuilds the session from its events, which works because the seed and configuration are in `session_started`.

### CSV export

Two files, readable in Excel and Google Sheets without cleanup:

- **`sessions.csv`**: one row per session, with student code, local date, type, goal, questions answered, number correct, accuracy, active minutes, completed, voided and configuration version. This is the one for IEP review.
- **`trials.csv`**: one row per trial, with every field. Lists are joined with `|`.

## Configuration

Content files are validated at startup. A bad file shows a message naming the file and field, never a blank screen.

```json
{
  "goal_id": "g-001",
  "skill_id": "letter-recognition-uppercase",
  "items": ["A", "B", "C", "D"],
  "distractor_pool": null,
  "choices_shown": 3,
  "baseline": { "trials_per_item": 10 },
  "probe": { "trials_per_item": 2, "form_seed": 1 },
  "mastery": { "accuracy": 0.8, "consecutive_probes": 3 }
}
```

```json
{
  "student_code": "S-001",
  "goal_ids": ["g-001"],
  "input": { "uses_switch": false, "repeat_guard_ms": 300 },
  "display": { "choices": 3, "target_size": "large", "motion": "full" },
  "audio": { "prompts": true, "feedback": true, "volume": 1.0 }
}
```

Settings resolve in this order, with later ones winning: built-in defaults, goal, profile, settings panel. The exception is the number of choices in baseline and probe, which the profile cannot change but the panel can.

`config_version` is a short hash of the resolved configuration, so identical settings always share a version. Any change made in the settings panel adds the `custom-` prefix.

Student codes come from the bundled profiles and must match `S-` plus three digits. There is no field to type one into.

## Settings panel

A single form, opened from the start screen, with a plain-language label for each setting and one "Reset to defaults" button. Changes are saved in the browser and apply to the next session. A session already running keeps the settings it started with.

The panel shows the settings most likely to change how the game feels. The rest have the same effect but are edited in the JSON files. Moving one into the panel later means adding one form field.

The mastery values, the number of choices, the baseline length and showing the letter in play come from the concept document. The other defaults are starting guesses.

| Parameter | Default | Range | What it changes | In panel |
| --- | --- | --- | --- | --- |
| `items` | A, B, C, D | 2 to 26 letters | Letters being practiced | Yes |
| `choices_shown`, `display.choices` | 3 | 2 or 3 | Number of choices; one control sets both | Yes |
| `baseline.trials_per_item` | 10 | 1 to 10 | Baseline length | Yes |
| `probe.trials_per_item` | 2 | 1 to 5 | Probe length | Yes |
| `play.questions_per_session` | 8 | 4 to 30 | Play length | Yes |
| `play.hint_1_after` | 1 | 1 to 5, or off | Wrong answers before the prompt repeats | Yes |
| `play.hint_2_after` | 2 | 1 to 5, or off | Wrong answers before the highlight | Yes |
| `play.light_after` | 3 | 1 to 10 | Correct answers to light a lantern | Yes |
| `play.show_letter` | On | On, off | Whether play also shows the letter to find | Yes |
| `play.choose_move` | On | On, off | Whether the student chooses the hero's moves, in the gnome village | Yes |
| `feedback.pause_ms` | 1500 | 500 to 5000 | Wait before the next question | Yes |
| `display.target_size` | Large | Standard, large | Size of choices | Yes |
| `game` | Gnome village | Gnome village, plain | Presentation, from step 4 | Yes |
| `feedback.advance` | Automatic | Automatic or on tap | How the next question starts | No |
| `mastery.accuracy` | 0.8 | 0.5 to 1.0 | Score a probe needs | No |
| `mastery.consecutive_probes` | 3 | 1 to 5 | Passing probes in a row | No |
| `display.motion` | Full | Full, reduced | Animation | No |
| `audio.prompts` | On | On, off | Spoken prompts | No |
| `audio.feedback` | On | On, off | Feedback sounds | No |
| `input.repeat_guard_ms` | 300 | 0 to 2000 | Ignores accidental repeat taps, and answers this soon after the choices open. Pause is exempt | No |

If there are fewer letters than choices, the panel says so and will not save.

## Screens

| Screen | Contents |
| --- | --- |
| Start | Choose sample student, goal and session type. Links to Settings and Sessions. Says "Sample data only. Do not enter student information." |
| Session | Choices, replay button, pause button |
| Paused | Resume, or end the session (asks to confirm) |
| Finished | A celebration that does not depend on the score, then back to Start |
| Settings | As above |
| Sessions | Goal status with a progress graph, past sessions with accuracy and active minutes, CSV export, void a session, delete all data |

The teacher's tap on Start also unlocks audio, because browsers block sound until someone interacts with the page.

**Gnome village layout.** A row of lanterns in fog, one per letter in the goal, above a village with a fog creature asleep on its largest house. Lighting a letter lights its lantern. A wrong answer takes nothing away. Baseline and probe always use the plain game, whatever the `game` setting says.

### The battle

Each question finished gives the hero one spark, however many tries it took. When the charge is full, the student chooses the hero's move from big picture buttons: light beam, wind gust or star shower. The move pushes the creature back, it shrinks, and the fog thins. The last question always completes the last move. The creature drifts off and the house lights up.

- **There is no way to lose.** Every move does the same, the creature never attacks, and nothing is on a clock.
- **Choosing is the size of an answer.** The moves take the place of the letters, at the same size, and there are as many of them as `display.choices`, always in the same order. The game says and shows "Choose a move!"
- **Choosing can be turned off,** for everyone in the settings panel or for one student in the profile (`play.choose_move`). Moves then happen by themselves as soon as the answer is given.
- **A choice is not logged.** It says nothing about learning. The time it takes is never part of `response_ms`, but it does count as active time, except after the last answer.
- **It has no state of its own.** `battleAt(done, total)` in `games/gnome-village` works it out from the questions finished, so it cannot affect scoring. The session controller holds back the next question until a move is chosen, and the core does not know about moves. A choice that was open when the app closed is offered again.
- **Moves take 2 or 3 sparks.** A session of `total` questions has `ceil(total / 3)` moves, spread evenly. Eight questions give moves after questions 2, 5 and 8.
- **A move lasts at most 1.2 seconds.** When it happens by itself, that is inside the pause after an answer and adds no waiting. When it is chosen, the next question comes 1.8 seconds after the choice. With reduced motion the poses change and nothing moves.
- **With `feedback.advance` on tap,** choosing a move stands in for pressing Next, so a switch user makes no extra press.

### Progress graph

Each goal on the Sessions screen has a graph of accuracy in its baselines and probes, with a line at the accuracy the goal needs. It shows exactly the sessions that goal status uses, so the two cannot disagree.

- Sessions are evenly spaced in the order they were run, and labeled with dates.
- Baseline and probe have different marker shapes. A vertical line divides them, and no line joins them.
- The same numbers are available as a table.

## Input and accessibility

- Choices are native `<button>` elements, triggered by `click`. That covers touch, mouse, Enter, Space and most switch interfaces, and lets a student slide off a button to cancel.
- Tab moves between controls in this order: choices (letters or moves), replay, pause. Escape pauses.
- There are no single-letter or number shortcuts, because WCAG 2.1.4 requires a way to turn those off.
- When a question appears, focus moves to the group of choices and not to the first choice, so a stray key press does not answer.
- Choices are at least 120 CSS px (standard) or 200 px (large), with at least 24 px between them. In a window less than 600 px high, such as a zoomed one, large choices shrink so that all of them stay in view, but never below 120 px.
- Motion is reduced if either the profile or the device setting asks for it.
- Correct, incorrect and hint states never rely on color alone.

**Where accessibility and measurement conflict.** Two usual accessibility practices would give away the answer:

- A screen reader would announce the button as "B." Choices are therefore named "Choice 1" and so on.
- A written version of the prompt would show the letter. The prompt is therefore audio only, unless the profile turns prompt audio off.

WCAG 1.1.1 has an exception for tests, but it does not clearly extend to the rules on matching a button's name to its label (2.5.3) or text alternatives for audio (1.2.1). Both are recorded as known deviations for an accessibility reviewer to look at before any district review.

## Audio

**The prototype uses browser speech.** Nothing has to be recorded before the build starts. The design's choice between recorded clips and browser speech stays open for the pilot, when a consistent voice on every device matters more.

- Speech sits behind a small interface in `platform` (`speak`, `stop`), so clips can replace it without touching the core, templates or games.
- Only voices the browser reports as on-device are used, so prompts are not sent to a speech service. If there are none, the start screen says so.
- Each item has a `spoken` field for its prompt. Speech engines can misread a lone letter, such as "A" as "uh," so every letter is checked by ear and respelled where needed.
- Only one sound plays at a time. Pausing or selecting stops it.
- Voices differ between computers, so the prototype is not evidence about how prompts will sound in a classroom.

## Art

- A theme is a folder with a manifest mapping asset names, such as `lantern.lit`, to files. A missing asset shows a labeled placeholder.
- `themes/LICENSES.md` lists each asset's source and license. A test fails if a file is not listed.
- Letters are live text in self-hosted Andika, pending the teacher's review.

## Quality bar

| Area | Target |
| --- | --- |
| Browser | Current stable Chrome on ChromeOS, Windows and Android |
| Screen | 1024 × 600 and up, landscape and portrait, no scrolling during a session |
| Download | JavaScript at most 150 KB compressed; whole app at most 5 MB |
| Response | Visible reaction within 100 ms of a tap, with Chrome's CPU slowed 4× |
| Offline (step 5) | After one visit, a full session works with the network off |

Until step 5 the app runs with `npm run dev` and opens at `localhost`. Browsers treat `localhost` as secure, so everything works there. A tablet opening the computer's network address over plain HTTP would lose ID generation and offline support, so tablet testing waits for HTTPS hosting in step 5.

### Tests

- **Core:** unit tests for every session rule. Generated-input tests check that position stays balanced, that a seed always gives the same list, and that restoring from events at any point gives the same state as never stopping.
- **End to end:** a full session of each type by keyboard alone, one with touch, and one reloaded halfway. Step 5 adds one with the network off.
- **Accessibility:** axe on every screen, plus a manual keyboard pass.

## Build order

Each step ends with something that runs. Steps 1 to 4 are local only.

| Step | Deliverable | Done when |
| --- | --- | --- |
| 1. Core | Scaffold, schemas, state machine, computed results | All session rules pass tests with no UI |
| 2. Playable | Plain game, touch and keyboard, browser speech, event storage | All three session types run at `localhost`, and a reload can be continued |
| 3. Settings and data | Settings panel, Sessions screen, CSV export | A changed setting shows up in the next session, and both CSV files open cleanly in Excel |
| 4. Gnome village | Fog, lanterns and battle, theme pack | The game can be switched with no change to `core` or `templates` |
| 5. Classroom-ready | HTTPS hosting, offline install, accessibility pass, device testing | The four proofs in the design are met |

The teacher can try it on the engineer's computer from step 3. Step 4 is the better first showing if the gnome theme matters to their reaction.

## Settled during the build

The spec left these open. They follow the closest rule above and are easy to change.

**Sessions**

- **Retry without a hint.** Until a hint level is reached, "try again" leads straight back to the choices with no spoken prompt. Repeating the prompt would be a level 1 hint that the log did not record. From level 1 on, each retry repeats the prompt.
- **Retry layout.** A retry shows the same choices in the same places, and wrong choices stay available.
- **Ending after the last answer.** If every question has been answered, ending the session counts as `completed`, even if the last feedback was still showing.
- **Hiding the page.** Switching tabs, minimizing the browser or locking the device pauses the session. Otherwise the time away would count in `response_ms` and active time. Whether every device reports being put to sleep has not been tested.
- **Resuming.** Resuming while a question is open repeats its prompt. Resuming during feedback moves on.
- **What an interruption loses.** The log holds responses and not prompts, so replays asked for since the last response are lost if the app is closed. Nothing else is.
- **`replay_count`** counts replays on the current question so far, across retries, as `retry_count` does.

- **A prompt that cannot be played.** The choices open anyway. Unless a replay is heard, the answer is logged with `prompt_modality` `none`, so that probe does not count. After a pause, only the repeated prompt counts.
- **One tab.** The app runs in one tab at a time. A second tab says that the app is already open, and does not start.

**Lit letters**

- A letter lights when its count reaches the `play.light_after` in force for that session, or at the start of the session if it already has. Raising the setting later does not put it out. Voided sessions are left out.
- Progress belongs to a student and a skill, so a letter that appears in two goals lights in both.

**Goal status**

- Status is worked out against the settings now in force: the same letters, distractors, number of choices and `probe` block.
- The `custom-` mark plays no part in this. A probe run while only other settings were changed, such as the baseline length or a play setting, is the same test and counts.
- A finished baseline or probe in which some prompt was not spoken says on the Sessions screen that it does not count, and why.

**Configuration**

- `config_version` is `cfg-` plus the hash, or `custom-` plus the hash when the settings panel made a difference. The plain prefix also stops Excel reading a hash such as `12e4567` as a number. The student code is not part of the hash.
- Settings that are in neither the goal nor the profile come from `content/defaults.json`. A goal or profile may override any of them that concern it.
- If the device has no on-device voice, sessions run as if prompt audio were off, so those probes are logged as `visual` and do not count. This also holds for the rest of a session that was started with a voice and is continued without one. Its logged configuration does not change.
- Changed settings that one goal cannot use, such as a letter its skill does not have, are kept. The start screen says what is wrong and does not start that goal until they are changed.
- Changing the letters in the settings panel also makes those letters the source of wrong choices.

**Offline and hosting.** The parts of step 5 that work locally are built: offline install, the offline test and the accessibility checks. Hosting and tablet testing are not.

## Questions for the teacher

Defaults are in place, so these can be answered while the build is under way.

1. The student now chooses the hero's move. Does that add to the game, or is it one step too many for some students?
2. Is a sleepy fog creature right for these students, or should it be fog with no face?
3. With 10 questions per letter, a baseline has 40 questions for A–D and 130 for A–M. Is that realistic, and over how many sittings?
4. Should the letter be visible in play, given that this makes it a matching task and lets lanterns light from matching?
5. Should a lantern light from practice during play, or only once the letter is proven in a probe?
6. During a probe, should the student see whether they were right? The draft shows the same neutral response either way.
7. May a student ask to hear the prompt again during a probe without it counting as help?
8. Should every probe ask the same questions in the same order, or rotate between a few equivalent versions?
9. How many questions can a student comfortably answer in a probe? The draft has 8.
10. If a student needs two choices in play, should their probes also have two?
11. Do any students play without sound? If so, how do you ask "which one is B?" today?
12. Should the wrong choices be deliberately similar letters (E and F, M and W) or clearly different ones?

The design's open questions on devices, switch and AAC use, and goal wording also still stand.

## Engineering decisions

Settled on 2026-12-16:

- **Audio:** browser speech for the prototype.
- **Hosting:** local only for the first version. A host is chosen at step 5.
- **Packaging:** one package, with layers enforced by lint.
- **Tuning:** a small settings panel, as a convenience.
