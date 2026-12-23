# Rally Stages

A 3D rally driving game that runs in the browser. Ten roads through forest, snow, coast, desert and moor, five cars that drive differently, and a co-driver who tells you what is round the next corner.

**Play: https://zach-shirley.github.io/rally-stages/**

![The Kestrel in the autumn forest](docs/forest.jpg)

![Above the sea on Vellamar Corniche](docs/coast.jpg)

![The Bruin on Ochre Flats](docs/desert.jpg)

Status: playable and complete. Ten single stages with medals, a ten-stage championship, ghosts, replays and photo mode.

## How to play

| | Keyboard | Gamepad |
|---|---|---|
| Steer | A D or left, right | Left stick |
| Throttle, brake | W S or up, down | Right trigger, left trigger |
| Handbrake | Space | A |
| Back on the road (+5 s) | R | B |
| Restart | Backspace | Back |
| Gears, if manual | E up, Q down | RB up, LB down |
| View, photo, mute, pause | C, F, M, Esc | Y for view, Start for pause |

Phones get a steering bar and pedals.

The arrows at the top of the screen are the co-driver. The number is how fast the corner is, from 1 (very slow) to 6 (nearly flat out). HP is a hairpin. "Into" means the next corner follows straight on.

Driving help can be full, partial or off. Full help catches slides and stops the wheels from locking or spinning. With it off, the rear-drive Harrow on snow is a real handful.

## What is inside

- **A car model with weight.** Each wheel has its own spring, load, grip and spin, updated 240 times a second. Braking pushes the nose down and gives the front tyres more to work with. Lifting off or pulling the handbrake brings the back round. Tarmac, gravel, snow, ice, mud and sand all grip differently.
- **Roads written by hand, land grown around them.** Each stage is a short line of straights and corners. The ground, ditches, trees and walls are then built to fit it.
- **A co-driver that cannot be wrong.** Icons and spoken notes are worked out from the shape of the road itself. A check compares every note with the road.
- **Damage that matters.** Hits dent the shell and wear the engine, steering and suspension. In the championship you have 20 minutes at service to choose what to mend. If the car is beyond driving, you can retire from the stage and carry on.
- **Seven rivals.** Their times come from a computer driver on the same road in the same class of car, adjusted for each rival's good and bad surfaces.
- **Everything is made in code.** Cars, trees, scenery, engine sounds and music. The only outside pieces are the drawing library and the font, listed in [third-party.txt](public/third-party.txt).

## Run it

Needs Node 24.

```
npm install
npm run dev            # play locally
npm run build
npm test               # driving rules, notes, season, saves (about 10 seconds)
npm run test:stages    # checks every road, then drives every stage
npm run test:browser   # needs Chrome and a build
node tests/browser.ts champion   # a full championship in real time, about 30 minutes
node tools/pace.ts     # frame rate in real play on every stage
node tools/soak.ts     # looks for memory growth, about 35 minutes
```

The driving code (`src/sim`) never touches the drawing code, so a whole stage can be driven in about a second for testing.

## What was tested

The same drive gives exactly the same result from 20 to 240 frames a second, and with uneven frames.

Computer drivers use the same wheel and pedals as the player. Four kinds drive every stage in every car: a slow and unsteady one, a middling one, a quick one, and one that can only tap keys. In the last full run all 200 drives finished with help on, none needing to be put back on the road, and all 200 finished with help off, three of them after being put back on the road.

A fresh AI tester then played it from key presses alone. It found that recovering on a steep snowy climb could leave the car spinning in place, that the first minute never named the keys, and that damage built up too fast. All three are fixed. A second fresh AI tester started a championship cold. It found that the title screen led away from a running season, that retiring could beat a slow finish, that service took on jobs it had no time for, and that the camera could end up inside a tree. Those are fixed too.

They also found real faults, now fixed: steep downhill corners that threw everyone off, blind crests on Cairn Road that landed in a bend, and cars that could not be caught once they slid.

In a real browser, a test drives a whole stage with key presses, plays a full championship, and checks the menus, gamepad, touch controls, replay, photo mode and recovery from a lost graphics card.

A separate run plays all ten championship stages in real time with key presses only, menus included. It crashes on purpose, mends the car, retires from one stage, and reloads the page both at service and in the middle of a stage.

A soak test repeats stage loads, restarts, replays, photos and garage visits and measures memory and graphics objects. Nothing kept growing.

With the computer driver driving live at 1920 by 1080 on built-in Intel UHD graphics, Auto graphics averaged about 40 to 60 frames a second across the ten stages while the computer was otherwise quiet. The autumn forests are the slowest. With other programs using the graphics chip, it fell to 20 to 50. Auto draws a smaller picture first, and removes detail only when that is not enough. Single frames can be slower than the average. `node tools/pace.ts` repeats this. In the opening forest, the far landscape used to be drawn whole even behind the camera, and distant trees had more triangles than they needed. Fixing both cut the graphics chip's work there from about 19 to 16 milliseconds a frame (`node tools/gpu.ts`), and the start now holds about 40 frames a second at High detail, where it used to run at 38 and drop detail.

None of these testers are people. How the cars feel, and how hard the championship is, still need human opinions.

## Credits

Made by Zach Shirley with Claude (Anthropic) doing the design, code and testing work. All cars, roads, scenery, textures, sounds and names are made for this game; there are no outside art or audio files. Drawing uses [three.js](https://threejs.org) (MIT) and the lettering is [Barlow Condensed](https://github.com/jpt/barlow) (Open Font License), with notices in [third-party.txt](public/third-party.txt).

All rights reserved; source is public to read.
