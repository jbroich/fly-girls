# Fly Girls

A party game for up to 24 pilots in the browser, everybody against everybody. Little pilots with goggles, scarves and folding canvas wings spend a day above the clouds. The world, characters, levels, sounds and music are original and made from code. The only picture is an atlas of eight clouds, which a tool in this repository grows and lights.

## A flight day

Three rounds from sunrise into the night. Every round brings feathers by place, the last one twice as many, and nobody drops out in between. The best so far start the final with a spare parachute. Whoever has the most feathers in the end wears golden wings until the next day is over.

Bots fill the free places, 16 pilots by default. People take the place of bots. The host can also choose a single level.

### Morgenflug: who is first at the finish?

| Section | What happens |
|---|---|
| Propellergasse | Rotating propellers, jump over the blades |
| Gepäckband | Conveyor belts pull to the side, suitcases push |
| Wolkenkissen | Every cushion only carries for a moment and comes back later |
| Zugbrücke | It comes out and goes back in by itself, everybody wants to be in the first row |
| Postsäcke | Heavy mailbags swing across the bridge |
| Windgasse | Narrow beams with gusts from the side |
| Reifenhang | Tyres roll down the slope |

Yellow springs throw pilots over the first belt and onto the slope. All obstacles speed up during the first two minutes. Whoever falls comes back at the last checkpoint with a parachute. Once half of the pilots have arrived, the others have 25 seconds left.

### Abendpost: who delivers most?

Parcels sail down onto the square of a small town. The beam of the lighthouse and a green light show which of the four mailboxes is open, and it changes every 13 seconds. The ways there are different: belts, drums, a windmill and two beams with a mailbag. Whoever carries a parcel is slower and cannot shove. A shove makes her drop it, and then it belongs to whoever picks it up. Big parcels count three times but are heavy.

### Gewitternacht: who stays up longest?

A raft hangs under an airship in a thunderstorm. It leans to where most pilots stand. Mats light up before lightning strikes them, and then they are gone. Whoever falls off sits on a cloud and blows gusts across the raft, which the others can jump over. The last one on the raft wins.

## Controls

| | Keyboard | Touch | Gamepad |
|---|---|---|---|
| Run | WASD or arrows | left stick | left stick |
| Jump, hold in the air to glide | Space | Sprung | A |
| Shove | E, F or mouse click | Schubs | B or right trigger |
| Blow from the cloud | Space | Pusten | A |
| Dive | Shift | Hecht | X |
| Look around | mouse | swipe | right stick |

Pilots are slow and heavy on purpose. They wobble, bump into each other and need a moment to turn. A shove makes others stagger, a dive into somebody knocks her over, and landing on a helmet throws you up.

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
| Look at any place of a level | `npx vite`, open `/tools/preview.html`, call `view({ level: 'evening', eye: [15, 13, 24], target: [0, 0, 0] })` in the console |
| Bake the clouds again | `python3 tools/bake-clouds.py`, needs numpy and Pillow, takes about 40 seconds |
| Render the music to samples | `npx vite`, open `/tools/listen.html`, call `await render('run', -7, 31)` |
| Let bots play without a browser | `node tools/probe.ts day 16` |
| Play through a running server | `node tools/autopilot.ts http://localhost:8081/play/1 http://localhost:8081/play/2` |

- `src/shared`: levels, physics, bots, room. Runs in the server and in the browser. Moving obstacles are functions of the time since the start, so nothing about them has to be sent.
  - `level.ts`: what a level is for physics, bots and picture. `LevelState` holds the little that players change: touched cushions, parcels, the tilt of the raft.
  - `levels/`, `bots/`, `rules/`: one file per level each, for its shape, for how bots play it and for how the room judges it.
  - `ranking.ts`: places and feathers.
- `src/server`: HTTP, WebSocket and the connection to the hub.
- `src/client`: picture, sound, controls.
  - `world/`: `world.ts` is the scene with light and sky, `place.ts` what all levels have in common, and then one file per level.
  - `sky.ts`: a `Weather` holds the colors of sky, sun, haze and clouds, so every level has its own time of day. Every cloud in the atlas is lit from six sides, and the shader mixes them for any position of the sun.
  - `materials.ts`: one lacquer for everything. `paint` in `shapes.ts` gives every part its color and its finish, such as metal, leather or grass.
  - `picture.ts`: glow and resolution. On a slow device it first draws fewer pixels and then leaves out the glow.

Browsers move their own pilot themselves, which makes the controls immediate. The server checks speed, arrival, parcels and who has fallen, but it does not recompute every step, so a modified browser could cheat within these limits.
