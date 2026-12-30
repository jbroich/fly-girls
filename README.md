# Fly Girls

A party game for up to 100 pilots in the browser, everybody against everybody. Little pilots with goggles, scarves and folding canvas wings spend a day above the clouds. The world, characters, levels and sounds are original and made from code. The only picture is an atlas of eight clouds, which a tool in this repository grows and lights. The three pieces of music are recordings that follow the rounds: bass and drums come in with the start signal.

## A flight day

Four rounds from sunrise into the night. After each of them, a part of the pilots has to leave, until one wins: 100 start, then 60, 36 and 20 are left, and the last one in the final gets golden wings until the next day is over. Smaller groups shrink in the same proportion.

| Round | Game |
|---|---|
| 1 | Morgenflug |
| 2 | Luftschraube or Rollfeld |
| 3 | Sperrgepäck or Funkzeichen |
| 4 | Gewitternacht |

Whoever has arrived stops behind the finish and watches the others, and so does whoever is out. In the final they sit on clouds and blow gusts across the raft instead. Once only bots are left, the host can start a new flight day right away.

Bots fill the free places, 100 pilots by default. People take the place of bots, and whoever comes during a flight day watches until the next one. The host can also choose a single game. For the evening, every pilot counts whom somebody has left behind.

### Morgenflug: a race to the finish

| Section | What happens |
|---|---|
| Propellergasse | Rotating propellers, jump over the blades |
| Hangartore | Three walls full of doors, but only some of them open |
| Gepäckband | Conveyor belts pull to the side, suitcases push |
| Wolkenkissen | Every cushion only carries for a moment and comes back later |
| Stempelwerk | Giant stamps come down on their marks |
| Zugbrücken | Three bridges come out and go back in, with mailbags swinging across |
| Windgasse | Narrow beams with gusts from the side |
| Reifenhang | Tyres roll down the slope |
| Katapulte | One jump over the last gap |

Springs at the edges are a shortcut. All obstacles speed up during the first two minutes. Whoever falls comes back at the last checkpoint with a parachute. The round is over when all places are taken. Once half of them are, the others have 25 seconds left.

### The other games: a fall is the end

- **Luftschraube:** a giant airscrew sweeps across a round platform. Jump over the lower blade, stay below the upper one. The outer rings drop one after the other.
- **Rollfeld:** six drums turn against each other, faster and faster. Run against them and jump over the bars.
- **Funkzeichen:** the tower calls a sign, and shortly afterwards all other tiles fall. Later, the signs are covered when the call comes.
- **Sperrgepäck:** walls of luggage come out of the scanner. Find the gap or jump over the flat suitcases.
- **Gewitternacht:** a raft hangs under an airship in a thunderstorm. It leans to where most pilots stand. Mats light up before lightning strikes them, and then they are gone. The last one on the raft wins.

## Controls

| | Keyboard | Touch | Gamepad |
|---|---|---|---|
| Run | WASD or arrows | left stick | left stick |
| Jump, hold in the air to glide | Space | Sprung | A |
| Shove | E, F or mouse click | Schubs | B or right trigger |
| Blow from the cloud | Space | Pusten | A |
| Dive | Shift | Hecht | X |
| Look around | mouse | swipe | right stick |
| Watch somebody else | A and D or arrows | the buttons at the bottom | |

Pilots are slow and heavy on purpose. They wobble, bump into each other and need a moment to turn. A shove makes others stagger, and then the arms need four seconds. A dive into somebody knocks her over, and landing on a helmet throws you up.

## Start

Needs Node 22.18 or newer.

```sh
npm ci
npm run build
npm start
```

Everybody who opens http://localhost:8080, or the address of this computer in the same network, is in the same group.

`npm run build:solo` builds `dist-solo`, a version without a server where one person practices with bots.

## With the GameHub

With the environment variables of the hub, the server follows the Game Contract v1: one container per group.

Every push to `main` brings out a new image as `latest`: the workflow runs the tests, plays a session in the finished image against the mock hub and publishes it for both platforms. If an admin has turned on automatic updates for the game, the next session uses it.

Submit `manifest.json` in the hub under "My games" when something in it changes, such as the number of players, and raise `version` there and in `package.json` before. Without automatic updates, every new image needs that, and an admin approves it.

The package has to be public, because the hub pulls images without credentials.

## Development

| Purpose | Command |
|---|---|
| Types and tests | `npm test` |
| Look at any place of a level | `npx vite`, open `/tools/preview.html`, call `view({ level: 'rotor', eye: [0, 17, 27], target: [0, 0, 0], grid: 60 })` in the console |
| Bake the clouds again | `python3 tools/bake-clouds.py`, needs numpy and Pillow, takes about 40 seconds |
| Cut a piece of music to a loop | `python3 tools/cut-music.py`, needs numpy and ffmpeg, the bars of the current pieces are in the file |
| Let bots play without a browser | `node tools/probe.ts day 100`, also shows how much CPU the room needs |
| Play through a running server | `node tools/autopilot.ts http://localhost:8081/play/1 http://localhost:8081/play/2` |
| Join a running server without a hub 50 times | `HOSTS=1 COPIES=50 node tools/autopilot.ts http://localhost:8080` |

- `src/shared`: levels, physics, bots, room. Runs in the server and in the browser. Moving obstacles are functions of the time since the start, so nothing about them has to be sent.
  - `level.ts`: what a level is for physics, bots and picture. `LevelState` holds the little that players change: cushions and doors, the tilt of the raft, gusts.
  - `levels/`, `bots/`: one file per level each, for its shape and for how bots play it.
  - `rules/`: how the room judges a race and a game in which a fall is the end, and what is special about the storm.
  - `ranking.ts`: places, and how many get further.
  - `flock.ts`: moves all bots. Everybody only looks at those in the cells around her, and a third of the bots thinks in every step.
  - `change.ts`, `wire.ts`: the room is sent once and then only its differences, and movements travel as bytes.
- `src/server`: HTTP, WebSocket and the connection to the hub.
- `src/client`: picture, sound, controls.
  - `crew.ts`: where all pilots are and who is drawn. `pilot.ts` moves the limbs of one, `figure.ts` has the shapes.
  - `crowd.ts`: draws all pilots together, one call per part of the body. The closest ones have all details.
  - `camera.ts`: follows the own pilot or the one she watches.
  - `world/`: `world.ts` is the scene with light and sky, `place.ts` what all levels have in common, and then one file per level. `arena.ts` surrounds the round ones.
  - `sky.ts`: a `Weather` holds the colors of sky, sun, haze and clouds, so every level has its own time of day. Every cloud in the atlas is lit from six sides, and the shader mixes them for any position of the sun.
  - `materials.ts`: one lacquer for everything. `paint` in `shapes.ts` gives every part its color and its finish, such as metal, leather or grass.
  - `picture.ts`: glow and resolution. On a slow device it first draws fewer pixels and then leaves out the glow.

Browsers move their own pilot themselves, which makes the controls immediate. The server checks speed, arrival and who has fallen, but it does not recompute every step, so a modified browser could cheat within these limits.
