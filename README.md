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
- **Damage that matters.** Hits dent the shell and wear the engine, steering and suspension. In the championship you have 20 minutes at service to choose what to mend.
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
```

The driving code (`src/sim`) never touches the drawing code, so a whole stage can be driven in about a second for testing.

## What was tested

The same drive gives exactly the same result from 20 to 240 frames a second, and with uneven frames.

Computer drivers use the same wheel and pedals as the player. Four kinds drive every stage in every car: a slow and unsteady one, a middling one, a quick one, and one that can only tap keys. In the last full run all 200 drives finished with help on, none needing to be put back on the road, and all 200 finished with help off, though the Harrow on snow and moor often needed several recoveries.

A fresh AI tester then played it from key presses alone. It found that recovering on a steep snowy climb could leave the car spinning in place, that the first minute never named the keys, and that damage built up too fast. All three are fixed.

They also found real faults, now fixed: steep downhill corners that threw everyone off, blind crests on Cairn Road that landed in a bend, and cars that could not be caught once they slid.

In a real browser, a test drives a whole stage with key presses, plays a full championship, and checks the menus, gamepad, touch controls, replay, photo mode and recovery from a lost graphics card.

None of these testers are people. How the cars feel, and how hard the championship is, still need human opinions.

## Credits

Made by Zach Shirley with Claude (Anthropic) doing the design, code and testing work. All cars, roads, scenery, textures, sounds and names are made for this game; there are no outside art or audio files. Drawing uses [three.js](https://threejs.org) (MIT) and the lettering is [Barlow Condensed](https://github.com/jpt/barlow) (Open Font License), with notices in [third-party.txt](public/third-party.txt).

All rights reserved; source is public to read.
