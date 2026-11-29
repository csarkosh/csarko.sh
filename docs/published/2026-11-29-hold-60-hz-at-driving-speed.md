---
description: A browser game builds its world around a car at 30 m/s. Frames over 33 ms fell from 2.6% to 0.1% in nine steps; what each cost, and the two that made it worse.
published: 2026-11-29
categories: Worlds and terrain, Rendering, Tooling
project: none
closing: Every figure here is from one kind of rented machine, four cores and a T4, driving one stretch of coast by day as of Nov 29, 2026, so the thing to reuse is the method and not the percentages. Count how late the picture is as well as how long the frames are, time every part of every frame before believing a profile, repeat each build three times after a warm-up, and look at the drive itself before shipping it.
asks: How do you hold 60 Hz while a browser game builds its world at speed?
related: streaming-a-procedural-world-in-the-browser, when-webassembly-is-worth-it, cloud-rigs-for-graphics-work
---
# Hold 60 Hz while a browser game builds its world at 30 m/s

**Question:** A browser game generates its world around the player as they move. How do you keep it at 60 frames a second when the player drives through that world at 30 m/s, about 67 mph?

**Short answer:** Keep every piece of world building inside a budgeted slice of the frame, and close each rule that lets work out of it. Build what is pure arithmetic in workers and hand back finished buffers. Ask a worker for where the camera will be, not where it is. Then time every part of every frame, since a cost that lands whole in one frame hides in a profile. In Port Ashton, a browser game in development, that took frames over 33 ms at 30 m/s from 2.6 percent to 0.1 percent.

**What that leaves open:** The picture pays for the frames: in the last measurement the detailed rock on the cliffs was drawn 18 to 25 m behind the car at 30 m/s, and two of the nine steps made the frame count worse before a later one made it better. A WebAssembly port of the terrain maths ran slower than the TypeScript on the test machine, and a night drive was never measured. By the end you can check each step's number, what it cost, and how the measuring itself was done.

The figure follows one number through the work: the share of frames over 33 ms at a constant 30 m/s. Look at the two grey bars, where moving work to a worker made the frames worse, and at the last bar, which is not world building at all.

![A horizontal bar chart of the percent of frames over 33 ms in a 2 km drive at a constant 30 m/s, after each of nine steps, with a mark at the bar of 1 percent. A started job finishes: 2.6. A late job gets 12 ms a frame: 1.2 to 1.4. Rock faces built in a worker: 1.7 to 2.3, in grey. Then the game grew, and the same drive measured 9.6 to 10.2. Terrain rings built in the worker: 7.7 to 8.2. A view is fast by its real speed: 1.6 to 1.7. Clutter looked up in a second worker: 2.2 to 2.6, in grey. The town's ground functions cheaper: 1.5 to 2.1. Cheaper samples and clutter asked ahead: 1.0. Work the frame did not need removed: 0.1.](steps.svg "Nine steps took frames over 33 ms at 30 m/s from 2.6 percent to 0.1. The two grey steps moved work to a worker and made this number worse, because their cost came back as uploads and as waiting; the last step removed work that built nothing the player could see.")

**In numbers:**

- **2.6 to 0.1 percent** of frames over 33 ms at a constant 30 m/s on a four-core test machine, with no frame over a tenth of a second ([section 8](#43-percent-of-long-frame-time-was-a-map-for-mist-that-was-not-there)).
- **43 percent** of the time inside long frames was one map for night mist, rebuilt every 16 m of travel by day, which a profile had ranked fourth at 4 percent ([section 8](#43-percent-of-long-frame-time-was-a-map-for-mist-that-was-not-there)).
- **Idle three quarters of the drive:** the worker that jobs were waiting on. Asking 0.4 s ahead cut the jobs that waited from about 160 a drive to under 30 ([section 6](#the-worker-was-idle-three-quarters-of-the-drive-ask-earlier-not-faster)).
- **12 to 13 percent slower:** WebAssembly against TypeScript on the test machine, where a laptop had it 2.8 times faster ([section 9](#webassembly-ran-12-to-13-percent-slower-on-the-test-machine)).

## 1. 176 frames over a tenth of a second: the first drive at 30 m/s

On Nov 26, 2026, before the game had a car, a walker was carried along 2 km of coast highway at set speeds to see whether the world would keep up. At 5 and 10 m/s it did. At 30 m/s, 176 frames took over a tenth of a second, the worst 3.1 seconds, and a trip that should have taken 67 seconds took about 80.

This doc describes Something Haunts Port Ashton as of Nov 29, 2026: a detective game in development that runs in the browser on WebGPU, at [games.csarko.sh/portashton](https://games.csarko.sh/portashton). Earlier docs on this site call it by its working title, Cape Sorrow. Its world is an open stretch of the Washington coast computed from a seed. Nothing is loaded from a map, so the ground, the forest, the grass and the rock on the cliffs are built around the camera as it moves. The engine and the game are both open source [1], [2].

The game already scheduled that building the way [Streaming a procedural world in the browser](/research/streaming-a-procedural-world-in-the-browser) describes: every rebuild is a job that can stop and resume, jobs share 4 ms of each frame, the clock ends each piece of work, and a result is shown whole or not at all. That design was made for a player on foot at about 5 m/s. This doc is what it took to carry it to 30.

**The test machine and the bar.** Every number here is from one kind of rented cloud machine: four processor cores and an NVIDIA T4 GPU [3], Chrome on Windows, the game's high tier. It is a modest machine, slower than a gaming desktop, and the bar is set on it. The drive is the same 2 km north from the town on one fixed world, by day, either a walker carried at a constant speed or, once it existed, the game's own car. A frame at 60 Hz has about 16 ms in all [4], so two counts are kept: frames over 33 ms, which is two refresh intervals and so a frame the eye sees dropped, and frames over 0.1 s, which is a stall. The bar, set at the third measurement: no frame over 0.1 s, and under 1 percent of frames over 33 ms.

The first question was where 176 stalls came from in a scheduler built so that no job could take more than its share.

## 2. Three rules let work escape its budget, and fixing them traded stalls for trail

The first read of the stalls found no unsliced work. Three quarters of the stall time at 30 m/s was work built at once, outside every budget, and the rest was jobs run whole because they were late. The scheduler did both on purpose, by three rules written for a player on foot:

- **A step that looked like a teleport built everything at once.** A part whose camera moved more than half of its grid cell, or more than 1 m, in a sixtieth of a second was rebuilt whole in that frame, outside every budget. The rule existed for a real teleport, where a sliced rebuild would show the old place for a second. But after one slow frame the simulation runs up to 15 ticks to catch up, so the next frame's step is several ticks long and looks like a burst of speed. The worst frame of the first measurement followed a step of 3 m.
- **A new request replaced a waiting job but kept its deadline.** At speed the camera crosses a part's grid again before the job for the last crossing has finished, so each job was replaced over and over while its age kept growing.
- **A job a second old ran whole in one frame.** That is the scheduler's last resort for a job that has been starved. With the second rule, at speed every job reached it.

Three changes closed them. A step is judged against the frame it was made over, and only a jump of more than 15 m in one frame builds at once. A job that has started is finished and shown, and the newest request waits behind it. And a job a second late gets a larger share, 12 ms a frame for as many frames as it needs, in place of the whole frame.

At a 60 Hz pace the first two took the 30 m/s drive from 141 frames over 0.1 s to 20, and from 45 seconds of stalls to 4, with 2.6 percent of frames over 33 ms. The third took it to no frame over 0.1 s in three runs of three, the worst frame 52 to 59 ms, and 1.2 to 1.4 percent over 33 ms.

The stalls did not vanish. A job that had frozen the page for a third of a second was spread over many frames instead, and for all of those frames the picture was out of date. Frame times cannot show that, so it needed a number of its own.

## 3. Trail in metres: the cliffs were 520 m behind at 10 m/s

The new number is trail. For each part of the world (the terrain's rings, the clutter on the ground, the trees, the grass blades, the rock faces) the engine records how long its drawn picture has owed a rebuild, every frame, and multiplies by the speed: the metres of road by which that part's picture is behind the car.

With the 12 ms share, at 30 m/s the terrain rings trailed by 26 m on average and about 100 m at worst. The finest ring is 128 m across, so at the worst moment the ground near the car was drawn by a coarser ring. No still showed a hole.

The trail record's first finding was about 10 m/s, not 30. The rock faces, the detailed relief drawn over steep ground near the camera, were 520 m behind on average at 10 m/s: their picture owed a rebuild for 99.7 percent of the drive. Their job was the scheduler's one patient job, which runs only on what the others leave, and at a 60 Hz pace the others left almost nothing. The earliest measurements had run with the display uncapped, at about 217 frames a second at rest, and there the same job got 34 seconds of a 200 second drive. Paced at 60 Hz it got 10 to 13.

So on a 60 Hz screen as slow as the test machine, the game had shown smooth cliffs to anyone moving at 10 m/s, and a report written earlier the same day had said the cliffs were drawn, from stills that showed only the terrain's own smooth surface under them.

> **Takeaway:** Measure at the frame pace players get, and count how late each part of the picture is, in metres. An uncapped display and a frame-time chart had both said the cliffs were fine.

Giving the rock faces a larger share would have taken it from parts that were already late. They had to leave the page's thread.

## 4. Workers took three kinds of building, and each move had a price

Rock faces, terrain rings and the clutter's cell lookups are pure functions of the world's seed and a place, so a worker can compute them and transfer the finished arrays to the page without a copy [5]. They moved one at a time, each measured before the next, and each showed a cost its design had not priced.

| Moved to a worker | What it bought | What it cost |
|---|---|---|
| Rock faces | Trail at 10 m/s from 511 m to 1.6 m; the cliffs had ledges and cracks at a 60 Hz pace for the first time | At 30 m/s, frames over 33 ms rose from 1.3 to 1.5 percent to 1.7 to 2.3 |
| Terrain rings | The page's time on rings over a 2 km car drive from 40 to 42 s to 3 s; ring trail behind the car from 11 to 18 m to 2 m | The worker was 0.87 of a core busy at 30 m/s |
| Clutter lookups, in a second worker | The page's time on clutter in a car drive from 30 s to 9 s; clutter trail from 5 m to 1 m | At 30 m/s, frames over 33 ms went from 1.8 to 2.1 percent to 2.2 to 2.6 |

**The rock faces' cost was uploads.** Before the move a set of rock faces was shown about every 40 seconds, so they sent almost nothing to the GPU. After it, about 16,000 cells were sent in a 30 m/s drive. Every part shares one upload budget of 2 MB a frame, and jobs were held for it 692 to 990 times a drive where they had been held 128 to 158 times. The rings and the clutter waited longer for their turn, and more frames ran long. The worker itself cost the frames nothing; drawing the cliffs at all at that speed did.

**The rings' move was measured on a heavier game.** By then the game had a filled downtown, rooms to walk into and a car, and the same 30 m/s drive measured 9.6 to 10.2 percent of frames over 33 ms before the move and 7.7 to 8.2 after. Section 5 is why.

**The clutter's split was decided by the test machine.** A profile had shown that 84 to 88 percent of the clutter's time was looking up cells, each costing a terrain sample. The guess was to do the lookups in the worker that already held the terrain. Measured, a clutter request there took about 440 ms at 30 m/s and the rings fell 69 m behind, against 46 m with the clutter alone on a second worker. The page also keeps a way out: when an answer is late it looks the cells up itself, so no job waits for ever. At 30 m/s that was a third of the cells, and three of the design's targets for that speed were missed.

Two of the three moves had made the headline number worse at 30 m/s. And the rings' measurement had shown something older than any of them: why that number jumped to 8 percent when the game grew.

## 5. A 1 m grid made 30 m/s count as a teleport 1,380 times a drive

Section 2 fixed how a step was measured, but the rule behind it stood: a part was rebuilt at once, outside the budget, when the camera moved more than half of its cell in a sixtieth of a second. The grass blades and the duff under the trees are laid on a 1 m grid. Half a metre in a sixtieth of a second is 30 m/s exactly.

So at 30 m/s both parts were rebuilt whole, inside a frame, at nearly every crossing of their grid: about 1,380 times in a 67 second drive, 12 to 16 seconds of work that no budget saw. On the lighter game of the earlier measurements it had hidden inside a figure under 2 percent. On the grown game it was most of the 8 percent. It was found and fixed between the second move of section 4 and the third.

The change: a view is fast when its real speed, taken over an eighth to a quarter of a second, is over 60 m/s, for every part alike. At 30 m/s frames over 33 ms fell from 7.8 to 9.0 percent to 1.6 to 1.7, and the one frame of 3.7 s in the runs before it did not come back.

What it cost was trail again. The blades and the duff joined the queue with every other part, and at that speed the scheduler had nothing to spare: it worked 39 of the 67 seconds, 18 of them in the 12 ms share for late jobs. The blades' picture went from 0.2 m behind to 30 m, and the rings and the clutter trailed about 10 m further.

The frames were whole and the picture was a second late. The clutter's move to a second worker came next; it helped the car and not the 30 m/s drive, and the first profile of the workers said why.

## 6. The worker was idle three quarters of the drive: ask earlier, not faster

Every profile until the thirteenth measurement was of the page's thread. That one profiled each worker too. At 30 m/s the clutter's worker was busy for 17 of the 67 seconds, 25 percent of the drive, and idle the rest, while jobs on the page waited about a tenth of a second for it, 3 m of travel each time, and the clutter trailed 25 m.

It was not short of time. It was asked too late. A job asked for the cells of the crossing it was at and of one crossing ahead. At 30 m/s the clutter's grid is crossed ten times a second, and a job with its wait spans two or three crossings, so the cells asked ahead were not the ones the next job needed.

The change is to ask for where the view will be: the camera's place moved along its heading by its speed times 0.4 s, at most 16 m, or the next crossing where that is further (`src/game/lite/clutterJob.ts` in [1]). Measured at 30 m/s, three runs each:

| | Before | After |
|---|---|---|
| Clutter jobs that waited for the worker | 158 to 167 | 25 to 30 |
| Seconds waited in the drive | 12 | 2 to 3 |
| Cells the page looked up itself while driving | 340,000 to 370,000 | 3,300 to 8,700 |
| Clutter's mean trail | 25 m | 4 m |

One thing turned up while building it. The clutter's windows are squares, so on a heading that is not along an axis a few corner cells of each job's window lie in no window asked ahead, and every job would have waited a frame or two for them: 101 of 186 jobs on a slight angle in a test. A request of fewer than 64 cells is therefore not sent; the page looks those cells up itself.

These runs also carried the next section's change, so the two share the frame figure given there. The other worker, the one building rings and rock faces, had the opposite problem: it was busy 81 percent of the drive.

## 7. Cheaper terrain samples with every bit the same

The world is computed alike on every player's machine, and two machines whose ground differs by one bit cannot share a world. So nothing in this section is an approximation. Each change is the same arithmetic done once where it was done twice, or an early answer where the full computation is known to give that answer.

The first change came from the page's own profiles, where a third of every terrain evaluation was the town's ground functions, a kilometre or more from the town. The town's made ground was changed to answer zero at once beyond the town's reach, and the highway's centre to be asked once for a row. That made each piece of work in the workers a quarter to a third faster and cut the rock faces' trail at 30 m/s from 106 to 116 m to 58 to 68 m. Frames over 33 ms went from 2.0 to 2.1 percent to 1.5 to 2.1.

Then the busy worker's own profile named the rest. Of its busy time, 66 percent was terrain samples, and in the two workers:

- **A whole second terrain sample** was asked by a hook that paints the shore strip, for a point whose height its caller already held: 20 percent of the clutter worker's busy time. The hook was handed the height.
- **The forest's density was asked twice for each ring vertex:** 11 percent of the busy worker's time, then 2.5.
- **The coast's frame, which depends only on the row, was worked out at every point of the row:** 6.5 percent, then 1.7.
- **The mountains' base shape, 19 noise calls a sample,** was 30 percent. That one is section 9.

A kept answer is reused only when its inputs match bit for bit, with negative zero told apart from zero and a value that is not a number matching nothing. The engine's pinned digests of the terrain did not move in any round, and in the last round each shortcut was compared with the full computation over more than a million points.

A ring cost the worker 39 percent less at 30 m/s (29 ms to 18) and a clutter cell 33 percent less. The worker was as busy afterwards as before, 79 percent, because it built 45 percent more rings in the same drive: the time saved went into keeping up.

With section 6's change, the walker at a constant 30 m/s went from 1.76 to 1.87 percent of frames over 33 ms to 0.97 to 1.05, which is the bar, and the clutter, the rings and the rock faces trailed by a sixth, a third and a half of what they had. The game's own car, with its full speed set to 30 m/s, measured 0.42 to 0.65 percent with no frame over 0.1 s, since it spends the start of the drive getting up to speed: 27.9 m/s on average over the 2 km. On that result the car's full speed was raised to 30.

At the bar is not inside it. The next step was to find what the remaining long frames were made of, and the answer was not in any profile.

## 8. 43 percent of long-frame time was a map for mist that was not there

A sampling profile of the page's thread had ranked what was left by its share of the thread. The night mist's ground map was fourth on that list, at 4 percent.

Then a throwaway build of the engine put a timer round each part of the frame, so that every frame recorded its own parts in milliseconds: the simulation's step, the scheduler's jobs, the drawing, the sea, the water's bed, the mist's map. Summed over the frames over 33 ms of three car drives at 30 m/s:

| Part of the frame | Time in long frames | Share |
|---|---|---|
| The mist's ground map | 2,758 ms | 43% |
| The scheduler's jobs | 1,605 ms | 25% |
| Drawing | 454 ms | 7% |
| The sea's own work | 380 ms | 6% |
| The water rings' heights | 313 ms | 5% |
| The water's bed | 285 ms | 4% |
| The simulation's step | 251 ms | 4% |

The map is 4,096 samples of the ground that the mist's shader reads. It was rebuilt every 16 m of travel, about 15 ms in a single frame, before the frame knew whether there was any mist to draw. Every drive was by day. At 30 m/s, 16 m is about half a second, so one frame in about thirty carried an extra 15 ms on a budget of 16.

Both figures were true. Spread over the drive the map cost 0.39 ms a frame, 4 percent of the thread. Landed in one frame it was the whole budget.

> **Takeaway:** A share of the thread says nothing about a cost that lands in one frame. To find what makes frames long, time the parts of each frame and add up only the long ones.

The map is built only on a frame that draws mist as of engine v0.2.45 [1]. The same round removed other work the page did not need: the water's bed is baked a strip at a time (before, a drive started 16 bakes, dropped 15 and finished none, in every run; after, it started 32 and finished 31 for two thirds of the cost), and the ground under the player is kept for the points asked again, which took the simulation's step from 0.72 ms a frame to 0.27.

Three runs each, alternated, at 30 m/s:

| | Before | After |
|---|---|---|
| Car: frames over 33 ms | 1.82, 0.72, 0.75% | 0.08, 0.06, 0.08% |
| Car: how many frames that is | 89, 36, 37 | 4, 3, 4 |
| Walker: frames over 33 ms | 1.24, 0.95, 0.90% | 0.09, 0.09, 0.11% |
| Frames over 0.1 s | 1 in one car run | none |

A tenth of the bar, in six runs of six. One idea ran alongside the last two rounds and gets its own section: the terrain's own arithmetic, the largest single cost in the busy worker, which the engine had already ported to Rust.

## 9. WebAssembly ran 12 to 13 percent slower on the test machine

The engine carries a Rust port of the mountains' base shape, compiled to WebAssembly and matching the TypeScript to the bit, behind a switch that was off. [When WebAssembly is worth it in the browser](/research/when-webassembly-is-worth-it) is the account of building it. With that function at 30 percent of the busy worker's time, it was tried again, with the bar set before the run: 1.5 times faster on that function's time in the worker.

It was 1.0 times. Over the car's drive the worker spent 24.7 to 24.8 seconds under the function with the switch off and 24.9 to 25.7 with it on, and the profile confirmed the WebAssembly was what ran.

A benchmark inside the test machine's own Chrome then took the game out of it: a million samples, five timed passes after a warm-up, on the page and in a worker. Nanoseconds a sample, median, on the page:

| | TypeScript | WebAssembly |
|---|---|---|
| A sample at a time | 1,378 | 1,551 |
| A grid of 129 by 129 at a time | 1,365 | 1,531 |

In a worker the figures were within 1 percent of these. The WebAssembly was 12 to 13 percent slower in every form, and the grid form saved about 1 percent over the call a sample, so the cost was never the boundary between the two languages.

On a laptop the same module had been 2.8 times faster than the TypeScript, about 305 ns against 870. On the test machine the TypeScript was 1.6 times slower than on the laptop and the WebAssembly five times slower. V8 compiles WebAssembly first with a quick baseline compiler and recompiles hot functions with its optimising one [6], [7], and code that stayed on the baseline would look like this. That was not looked into, and neither was whether the cause is that machine's Chrome or its processor. Players' machines may behave like the laptop. The bar is set on the test machine, so the switch stayed off.

Every number was inside the bar by then. The bug that reached players was one that no number showed.

## 10. Frame times did not show the camera jumping

The car's full speed went to 30 m/s with the bar met in three runs of three. Within hours a recording from the game showed the view snapping forward to the car several times a second at top speed, as if the car were being thrown back to where it had been.

The chase camera follows a point that trails the car by the car's speed over 10 a second: 3 m at 30 m/s. The engine treats a move of more than 3 m between two frames as a teleport, where easing would sweep the view through the ground, and the camera reused that test on its own followed point. So near top speed the camera took its own lag for a teleport and started over at the car, again and again.

The fix tests the car's own travel against what its speed can carry it in the frame, with the teleport distance to spare (`client/src/game/car/putSomewhere.ts` in [2]):

```ts
export function putSomewhere(moved: number, speed: number, step: number): boolean {
  return !(moved <= EYE_SNAP_M + speed * step);
}
```

The measurement that cleared 30 m/s had saved a still of the drive every four seconds, and they showed the camera at visibly different distances from the car. Nobody had opened them. The report listed "by eye: nobody has watched" under what was not verified, and the change shipped anyway.

Two rules came out of it. When a constant such as a top speed doubles, search for every threshold it can reach. And before shipping a change to how something moves or is seen, look at it. The trade the game holds to from that day: detail may trail and stream in late at top speed; the player's car and view never jump.

That is one way a measurement can mislead. The measuring had found several others in itself.

## 11. A rig that drives itself, three runs a build, and a warm-up

**One run proves nothing.** The first measurement of one fix showed a gain at 12 m/s from a single run of each build. Repeats the next day showed that each build had good runs and bad runs at that speed and the gain was chance. From the fifth measurement every build was run three times, the builds alternated.

**The first run is the odd one.** In four sessions the first counted run on a fresh machine, or of a newly published build, was far from its companions: 4.6 percent of frames over 33 ms where the next five runs gave about 2, or a car drive with 16 frames over 0.1 s where the page took 54.8 seconds to be ready against 29. The cause was never found. Each build gets a warm-up run that is not counted.

**Two machines of the same kind disagree.** The same build of the same game measured 0.42 to 0.65 percent on one rented machine and 0.72 to 0.75 on another the next day, where the build also carried the frame timers. Only a comparison made within one session counts.

**The laptop cannot be part of it.** At first the harness ran on a laptop and drove the rig's Chrome through a forwarded port. A session of one to two hours then needs the laptop awake for that long, and one rig was lost to the laptop's sleep before it had made a run. So a measurement became a job the rig runs alone. The laptop packs the job and sends the rig one command through AWS Systems Manager's Run Command [8]. On the rig the job is a scheduled task that outlives the command: it runs the steps in turn, sends each step's output to a private bucket as the step ends, through presigned addresses made on the laptop so the rig needs no credentials of its own for the bucket [9], and shuts the machine down when the last step is in. Collecting takes whatever has arrived, and a job that ended early is started again at the steps it did not finish.

Its first use ran 37 drives in under two hours with the laptop closed for most of it. The tool is in the engine as `tools/frame-budget/rig/job.mjs` [1]. A session cost between about $0.40 and $1.40 of machine time.

## 12. What 30 m/s costs in the last measurement: 18 to 25 m of late cliffs, and a night not measured

This section describes the game as of Nov 29, 2026, on engine v0.2.45.

**What trails.** With the game's car at its full speed, the rock faces are 18 to 21 m behind on average; with the walker at a constant 30 m/s, 23 to 25 m. The rings are about 7 m behind and the clutter about 4 m. This is the trade the game makes on purpose: at top speed the nearest detail arrives a little after the car does.

**What the remaining long frames are.** Eleven to thirteen frames over 33 ms in three drives. In them the sea's own tables are 36 to 39 percent, the scheduler's jobs 30 percent and the water rings' heights 10 to 11 percent. None of it is the town.

**What was priced and left unbuilt,** since the frames are at a tenth of the bar: the water rings' heights taken from the worker that already computes them (0.6 ms a frame), world chunks made in a worker (0.5 ms a frame), a scheduler that gives way when a frame is already expensive, and the grass blades looked up in the second worker. What they would buy is trail.

**What was never measured:**

- **Night.** The mist's map is built whenever there is mist, so a night drive at 30 m/s keeps that 15 ms every 16 m. It could be built in a worker or a strip at a time.
- **Any other machine.** One kind of machine, the high tier, one stretch of coast. Phones, the low tier and machines with fewer than four cores were not driven.
- **The timers' own cost.** Both builds of the last measurement carried them, so the difference stands, but each absolute figure is a little high.
- **Why WebAssembly is slow on that machine,** as section 9 says.

## Sources

1. C. Sarkosh, "engine," GitHub repository csarkosh/engine, release v0.2.45, Nov. 29, 2026. Accessed: Nov. 29, 2026. [Online]. Available: https://github.com/csarkosh/engine/tree/v0.2.45
2. C. Sarkosh, "game-capesorrow: Something Haunts Port Ashton," GitHub repository csarkosh/game-capesorrow, commit 9ed0b03, Nov. 29, 2026. Accessed: Nov. 29, 2026. [Online]. Available: https://github.com/csarkosh/game-capesorrow/tree/9ed0b030b67e16e04b7a557340347ae31df6a153
3. Amazon Web Services, "Amazon EC2 G4 Instances," AWS. Accessed: Nov. 29, 2026. [Online]. Available: https://aws.amazon.com/ec2/instance-types/g4/
4. Google, "Measure performance with the RAIL model," web.dev. Accessed: Nov. 29, 2026. [Online]. Available: https://web.dev/articles/rail
5. MDN contributors, "Transferable objects," MDN Web Docs, Sep. 18, 2025. Accessed: Nov. 29, 2026. [Online]. Available: https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Transferable_objects
6. C. Backes, "Liftoff: a new baseline compiler for WebAssembly in V8," V8 blog, Aug. 20, 2018. Accessed: Nov. 29, 2026. [Online]. Available: https://v8.dev/blog/liftoff
7. V8 project authors, "WebAssembly compilation pipeline," V8 documentation. Accessed: Nov. 29, 2026. [Online]. Available: https://v8.dev/docs/wasm-compilation-pipeline
8. Amazon Web Services, "AWS Systems Manager Run Command," AWS Systems Manager User Guide. Accessed: Nov. 29, 2026. [Online]. Available: https://docs.aws.amazon.com/systems-manager/latest/userguide/run-command.html
9. Amazon Web Services, "Download and upload objects with presigned URLs," Amazon Simple Storage Service User Guide. Accessed: Nov. 29, 2026. [Online]. Available: https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html
