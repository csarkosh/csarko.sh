---
description: A walk down one rainy street shows how a browser horror game can hide a town in moving fog and still tell you where it is safe to put your feet.
published: 2026-12-16
categories: Rendering, Game design
project: ascent-from-darkness
pill: See the fog in Ascent
project-line: I tested this idea in The Ascent from Darkness, a short browser horror game about finding your way home. The pictures compare a baseline and an experimental build on Dec. 16, 2026. The Play link opens the released game.
closing: Start at the dock and follow the lights home. At the first safe light, stop and look down the road. How far can you trace its edge before you lose it in the rain?
asks: How can fog hide the town and still show you the way home?
related: photorealistic-rain-for-browser-games, atmosphere-and-dread-shaders
---
# How do you make a wall of fog feel alive?

**Question:** How can a horror game hide everything beyond a street without making the fog look like a fence?

**Short answer:** Give the fog a moving edge and a dependable interior. Let wisps cross the curb, then make the air thick enough to swallow a building a few steps farther out. For each point on the screen, add up how much light reaches the player through the mist. Stop at the nearest solid surface. The near end of a parked car can stay clear while the far end disappears.

**What that leaves open:** In this game, stepping too far into the fog kills you. If the mist changes shape, how do you know which step counts? Look at the red light across the road just beyond the first checkpoint, then at the trees to its left.

![A red shaft cuts diagonally through blue fog above a wet road, with a pale car on the right.](street.png "The fog hides the trees on the left. The red crossing ahead stays visible, along with the car at the edge of the road.")

**In short:**

- **Five metres** separated the old cloud centres. The eye could pick out the rhythm ([section 1](#why-the-old-banks-looked-solid)).
- **Eight metres** from the route is where the danger starts. The outer wisps can move independently ([section 2](#one-street-two-edges)).
- **24 distances** let a single view hold a clear foreground and an opaque background ([section 3](#the-car-is-a-depth-test)).

## 1. Why the old banks looked solid

Just past the first light, the town opens into a long, straight road. I could see a row of rounded tops on either side. Making them darker hid more of the trees. It also made the repeated shapes easier to count.

Look along the left curb in the earlier build. The bright patches along the top give away the spacing.

![An earlier view down the rainy street with regularly spaced dark humps on both verges.](before.png "The old renderer put overlapping clouds on a five-metre grid. The same soft outline repeats into the distance.")

Each cloud was a flattened sphere. The renderer measured the length of the line of sight inside it, then picked one point halfway along that line to decide how the cloud looked. A curling edge near the viewer and a dark fold farther away had to share that one sample.

The most useful direction came from the artists behind *Silent Hill 2*. In their account of building the town, they describe the way fog changes course as it moves through the streets and gathers around objects [1]. Try standing still and watching one lamppost. If every patch of mist rises and falls together, the whole street seems to be breathing in unison. I wanted the low mist to slip past the post while a heavier mass lingered behind it.

## 2. One street, two edges

The Ascent from Darkness gives the player a reason to care about that distinction. The way home runs between red windows. Cutting across a lawn would let you skip the danger. Step more than eight metres from the route and an exposure timer starts. Spend 1.35 uninterrupted seconds there from a fresh start and the fog takes you. Stepping back drains the accumulated exposure.

For the December 16 experiment, I drew a map with a number at every metre. Each number says how far that spot lies from the nearest point on the route, including a side path where one exists. The map also records the height of the street. At the dock this matters because the water can be well below your feet.

The same map gives the artist two edges to work with.

| What you see | What it does |
|---|---|
| A thin wisp crossing the pavement | Catches light and drifts into safe space. Touching a wisp alone costs nothing. |
| A dark bank behind it | Thickens rapidly around the eight-metre boundary. A minimum density keeps holes from opening at eye level. |
| A high, broken crest | Changes height from place to place so the skyline sometimes disappears. |

Guerrilla's Nubis work for *Horizon* treats the shape of a cloud and the way light travels inside it as separate problems [2]. Here the large shape comes from the street map and a slowly moving pattern. Smaller patterns break up the edge. They move with the same wind at different speeds. The folds stay in the town when you turn your head.

A map can say where mist belongs. It still has to explain why you can see the side of a car parked in front of it.

## 3. The car is a depth test

Imagine standing two metres from a car. Ten metres beyond it, the air is opaque. Applying the whole column of fog to the car would make it vanish. The useful question is how much mist lies between your eye and the door.

The team behind *The Last of Us Part II* stored accumulated fog at different depths so that surfaces could pick up the amount in front of them [3]. Bart Wronski's presentation on *Assassin's Creed IV* shows how to add light along a ray while keeping track of how much of the background can still get through [4].

In the browser experiment, a WebGPU compute shader follows rays in all directions and saves a running total at 24 distances along each one. It takes smaller steps close to the player. The final image looks up the distance to each visible surface and blends the two totals on either side of that distance. At the dock, a downward ray stops at the water as well, since the renderer draws the ripples separately.

One test broke that picture. Even when the fog calculation said the bank was opaque, a red shaft on the left still lit up a tree behind it. I coloured every pixel above 99 percent opacity blue. The red shaft showed up on top of the blue. That gave away the problem.

The graphics engine draws transparent objects in order of distance, using the position of each object as a shortcut. The lighting effects all shared one origin. The new fog followed the camera. As the view turned, the order could change. I gave the fog the same sorting origin as the lights and moved its drawing surface around the camera inside the shader. That let the fog cover distant shafts consistently.

For a sense of scale, suppose each metre of fog lets half the light through. Two metres pass a quarter. Five pass just over three percent. A small difference in the depth of a fold can erase a distant window while leaving a nearby silhouette sharp.

## 4. What changes under the lamp

At the first checkpoint, look at the trees above the centre of the street and the light along the sides.

![Amber shafts fall through the mist at a safe streetlight, with wet pavement and trees visible ahead.](shelter.png "The light changes the colour of the mist while the dark road still leads out of the shelter.")

The game is about walking home when you doubt anyone wants you there. The first time you stop under a lamp, I wanted the same weather that had been hemming you in to feel protective. The mist catches amber light on its exposed folds. The denser parts stay in place. You can rest without losing sight of the way out.

There is a cost to keeping that depth. The higher setting in this experiment stores 896 by 320 directions at 24 depths. Four bytes per entry take 26.25 MiB. A second copy smooths changes between frames while the player is nearly still. The low setting uses 576 by 192 directions and skips that second copy, bringing the total down to about 10.1 MiB. Those figures count storage for the fog totals and their history alone. They say nothing about frame rate on a particular phone.

A useful check is to turn around under the lamp, step out of it and walk back in. The colour should change. The curb should stay where you left it.

## Sources

1. Bloober Team, "The Town of Silent Hill," *Silent Hill 2* developer diaries, Konami, 2024, 4:18-5:05. Accessed: Dec. 16, 2026. [Online]. Available: https://www.youtube.com/watch?v=YWZLfauBUMw
2. A. Schneider, "Nubis³," Guerrilla Games, Aug. 5, 2023. Accessed: Dec. 16, 2026. [Online]. Available: https://www.guerrilla-games.com/read/nubis-cubed
3. A. Kovalovs, "Volumetric Effects of The Last of Us: Part Two," in *ACM SIGGRAPH 2020 Talks*, Aug. 2020. Accessed: Dec. 16, 2026. [Online]. Available: https://history.siggraph.org/wp-content/uploads/2022/08/2020-Talks-Kovalovs_Volumetric-Effects-of-The-Last-of-Us-Part-Two.pdf
4. B. Wronski, "Assassin's Creed 4: Road to Next Gen Graphics," Game Developers Conference, 2014, slides 29-38. Accessed: Dec. 16, 2026. [Online]. Available: https://bartwronski.com/wp-content/uploads/2014/03/ac4_gdc_notes.pdf
