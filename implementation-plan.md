# Closing the gaps with the teacher's concept document

Status: built · 2026-12-16 · Extends [technical-spec.md](technical-spec.md)

The first prototype covered the concept document's learning and data side but not its battle loop, baseline length or progress graph. This plan added them in four steps. The three decisions below were approved as recommended.

**Changed since:** the student now chooses the hero's move, so decision 1 and the parts of step 1 about moves happening by themselves describe only what the setting "They happen by themselves" does. [The battle](technical-spec.md#the-battle) in the spec is up to date.

## What gets built

| Concept document | Plan | Step |
| --- | --- | --- |
| Short battle loop; correct answers charge the hero's action | Hero, charge meter and a fog creature, in play only | 1 |
| Baseline of [10] items per letter | Baseline gets its own length, default 10 | 2 |
| Student sees the letter and hears it | Letter shown in play, with a setting; probes stay audio only | 2 |
| Graph against the IEP criterion | Graph for each student and goal on the Sessions screen | 3 |
| Time on task | Active minutes per session, on screen and in `sessions.csv` | 3 |

Left for later:

- **EEO standard on a goal.** It is one optional field, but there is nothing to put in it until the teacher supplies a verified code.
- **PDF export.** The document asks for PDF *or* CSV, and CSV exists.
- **Weekly probe reminders and picture choices.** Neither is needed to try out the core loop.
- **Everything in the document's own section 8,** such as creatures, loot and the home space.

## Decisions

1. **Does the hero's move happen by itself, or does the student pick one?** Recommended: by itself. Picking adds a screen that isn't a letter question, and more scanning for switch users. The teacher's wider vision does mention choosing moves, so it is the natural next addition.
2. **Is the default baseline really 10 per letter?** Recommended: yes, because it is the teacher's number. It means 40 questions for four letters, and 130 for the A–M set the document suggests. The teacher should see those totals before settling on it.
3. **Is the letter shown in play by default?** Recommended: yes, as the document says. The catch is that lanterns can then be lit by matching shapes rather than knowing the letter. Only probes count toward the goal, so the IEP measure is unaffected.

## Step 1: the battle

### How it plays

A sleepy fog creature sits on the mushroom house. The gnome is the hero.

1. Each question finished adds one spark to the hero's charge meter, however many tries it took.
2. When the meter is full, the hero lifts a lantern staff and a beam of light pushes the creature back. It shrinks, and the fog over the village thins.
3. The last question always completes the last move. The creature drifts off and the house windows light up.

A wrong answer changes nothing: no damage, no lost sparks, no counter-attack. There is no way to lose and no timer.

Each reward then has one meaning: a **spark** for an answer, **thinner fog** for a move, a **lantern** for a letter. At present the fog thins on every answer, so that moves to the hero's move.

### Where the state lives

Nowhere new. The battle is a pure function of two props that the game already receives, `done` and `total`:

```ts
// src/games/gnome-village/battle.ts
interface Battle {
  moves: number;      // in the whole session
  movesDone: number;
  charge: number;     // sparks toward the next move
  needed: number;     // sparks the next move takes: 2 or 3
}
export function battleAt(done: number, total: number): Battle;
```

- `moves = ceil(total / 3)`, and move `i` (from 0) ends at question `floor((i + 1) * total / moves)`.
- Every allowed play length (4 to 30) gives moves of 2 or 3 sparks, ending exactly on the last question. The default 8 questions gives moves after questions 2, 5 and 8.

This has three useful results:

- **No change to `core`, `input`, the log or `GameProps`.** The battle cannot affect scoring, and the layer rule holds.
- **Interrupted sessions work without extra code.** The battle is recalculated from the restored session.
- **Baseline and probe are untouched,** because they always use the plain game.

The hero is making a move when the feedback is "correct" and `charge` is 0. This must not use `lastSignal`: when an answer also lights a lantern, the controller keeps only the `item_lit` signal, so a "correct" signal would be missed.

### Components and art

| Piece | Change |
| --- | --- |
| `battle.ts` | New: the function above |
| `ChargeMeter.tsx` | New: 2 or 3 sparks above the hero. Full and empty differ in shape as well as color |
| `GnomeVillage.tsx` | Shows the meter and the creature, which scales with the moves left, and bases the fog on moves instead of questions |
| `themes/gnome-village/` | New SVGs: `gnome.casting`, `creature.sleepy`, `creature.pushed`, `spark.full`, `spark.empty`, `beam`, `house.lit`. Each goes in the manifest and license ledger |

### Constraints

- **Space.** At 1024×600 there are about 185 px on each side of the choices. The hero and meter go on the left and the creature on the right, over the house. In portrait they share the strip below the choices. The choices do not move or shrink.
- **Time.** The move plays once, within 1.2 seconds, during the existing feedback pause. It adds no waiting and never runs into the next prompt. A shorter pause setting cuts it short.
- **Motion.** Nothing loops or flashes. With reduced motion, the poses and sizes simply change.
- **Screen readers.** The art is hidden, with one plain sentence such as "2 of 3 sparks. 1 of 3 moves made." It is not announced on every answer.
- **Sound.** No new sounds.
- **Settings.** None. The existing Plain game is the way to turn the battle off.

### Tests

- `battleAt` for every total from 4 to 30: moves of 2 or 3 sparks, and the last one ending on the last question.
- Component: the hero acts on the right answers only, including when a lantern lights on the same answer. A wrong answer changes no art.
- Browser: pictures of a part-full meter, a move and the final move, at all three sizes. The 100 ms tap test still passes.

## Step 2: baseline length and the visible letter

Both change the stored configuration, so they go in together with a single format change.

### Configuration

| Setting | Values | Default | In panel |
| --- | --- | --- | --- |
| `baseline.trials_per_item` | 1 to 10 | 10 | Yes, showing the resulting number of questions |
| `play.show_letter` | on, off | on | Yes |

- `buildQuestions` uses the baseline's own length. Probe length, form and scoring do not change.
- **Goals already met stay met.** Goal status compares probe settings and ignores both new ones. Version hashes will change, but goal status does not read them. (At first it read their `custom-` prefix, which made sessions stop counting after unrelated settings were reset. The code review removed that.)

### Showing the letter

- `pickOneView` fills `visualPrompt` when audio is off, **or** in play with `show_letter` on.
- The view gets a separate `canReplay` flag. The template currently hides "Hear it again" whenever there is a written prompt, which would now be wrong.
- `prompt_modality` gains `both`, for a letter that was seen and heard. Goal status requires `audio`, so `both` can never count toward a goal.
- `applyTrial` must treat `both` as heard, or a restored session would log the next answer wrongly.

### Old sessions

The log is append-only and is not checked when read, so existing sessions lack the new fields. Continuing an interrupted baseline would crash.

- `SCHEMA_VERSION` becomes 2.
- A small pure function, `core/upgrade.ts`, fills in version 1 sessions as they are read. The baseline length is copied from the probe length, and `show_letter` is off, which is how those sessions really ran.
- Stored events are never rewritten.

### Tests

- An interrupted version 1 baseline continues with its original 8 questions.
- Changing the baseline length leaves goal status alone.
- Probes never show the letter, whatever the setting.
- Existing browser tests that expect an 8-question baseline are updated.

## Step 3: the graph and time on task

### Data

`goalStatus` already returns the probes that count. It gains `baselines`: completed, not voided, all spoken, and with the same letters, wrong choices and number of choices. Baseline length is not compared. The graph therefore cannot disagree with the "goal met" line beside it.

### Graph

`src/app/ProgressGraph.tsx` goes under each goal on the Sessions screen. It is hand-written SVG, because the app has 28 KB of its script budget left and a chart library could use most of it.

- **Vertical axis:** accuracy, 0 to 100%. **Goal line:** dashed and labeled with the goal's own value, such as "Goal 80%."
- **Horizontal axis:** sessions in order, evenly spaced and labeled with dates. A true time scale would stack a demo's sessions on top of each other.
- **Baseline and probes:** different marker shapes, a vertical line between the phases, and no line joining points across it. This is the usual layout for intervention graphs, so it should look familiar to the teacher.
- **Accessibility:** a one-sentence summary as the image's label, and a "Show as table" section with the same numbers.
- **Left out:** voided, unfinished and unspoken sessions. A line under the graph says so.

### Time on task

`SessionSummary` gains `active_ms`, added up from the log's existing timestamps. Only time that leads up to an answer or a pause counts, so breaks and closed apps are left out. Hiding the page pauses the session, which the code review added. (The first version of this rule would have counted the days before an interrupted session was stopped.) It appears as "Active minutes" in the table and `sessions.csv`.

### Tests

- Which sessions appear for voided, stopped, unspoken and custom cases.
- A passing probe sits on or above the goal line.
- Active time with pauses, and with the app closed partway through.
- Browser: pictures with no data, a baseline only, and 3 and 20 probes, plus the accessibility check.

## Step 4: documents and final check

- **`technical-spec.md`:** the battle, new settings, format version 2, graph and active time. It also corrects two things: the baseline length is wrongly described as a starting guess, and the missing battle and visible letter are never listed as departures from the concept document.
- **`playbook.md`:** new walkthrough steps, and a tip to lower the baseline length for a demo.
- **`technical-design.md`:** not edited, as it is yours. Its "minimal game layer" line no longer matches, so you may want to change it.
- **Full check:** `npm run check`, regenerated schemas, and a run through the playbook in the real app, which has not been done yet.

## Risks

| Risk | Response |
| --- | --- |
| The battle distracts from the letters | It moves only during feedback, and Plain can be set for each student |
| The creature frightens or upsets a student | It is drawn sleepy, never attacks and leaves unharmed. Ask the teacher before any student sees it |
| My SVG art looks rough | It is a replaceable theme pack. Review the pictures after step 1 |
| A 40-question baseline is too long | It can be paused and continued later, and the length is a setting |

## Questions this adds for the teacher

1. Should the student choose the hero's move, or is watching it enough?
2. Is a sleepy fog creature right for these students, or should it be fog with no face?
3. With 10 questions per letter, is a baseline of 40 (A–D) or 130 (A–M) realistic, and over how many sittings?
4. Should the letter be visible in play, given that this makes it a matching task?
