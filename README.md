# Fly Girls

A party obstacle run for 2 to 12 pilots, in the browser. Little pilots with goggles, scarves and folding canvas wings cross an airfield above the clouds. The world, characters, level, sounds and music are original and made from code. The only picture is an atlas of eight clouds, which a tool in this repository grows and lights.

This is a prototype with one level, "Morgenflug".

## The level

| Section | What happens |
|---|---|
| Propellergasse | Rotating propellers, jump over the blades |
| Gepäckband | Conveyor belts pull to the side, suitcases push |
| Wolkenkissen | Every cushion only carries for a moment and comes back later |
| Kurbelbrücke | Standing on the plates winds out the bridge. A third of the group makes it fastest, one pilot is enough |
| Postsäcke | Heavy mailbags swing across the bridge |
| Windgasse | Narrow beams with gusts from the side |
| Reifenhang | Tyres roll down the slope |

Yellow springs throw pilots over the first belt and onto the slope. All obstacles speed up during the first two minutes. Whoever falls comes back at the last checkpoint with a parachute.

**Staffel:** the group makes it if 60 % arrive in time. **Wettflug:** points by order of arrival. Once enough have arrived, the others have 40 seconds left. The host can fill free places with bots.

## Controls

| | Keyboard | Touch | Gamepad |
|---|---|---|---|
| Run | WASD or arrows | left stick | left stick |
| Jump, hold in the air to glide | Space | Sprung | A |
| Shove | E, F or mouse click | Schubs | B or right trigger |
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

To bring out a new version:

1. Raise `version` and the tag of `image` in `manifest.json`, and `version` in `package.json`.
2. Push to `main`. The workflow runs the tests, plays a session in the finished image against the mock hub and publishes the image for both platforms.
3. Submit `manifest.json` in the hub under "My games". An admin approves it.

The package has to be public, because the hub pulls images without credentials.

## Development

| Purpose | Command |
|---|---|
| Types and tests | `npm test` |
| Look at any place of the level | `npx vite`, open `/tools/preview.html`, call `show(...)` in the console |
| Look from any point | the same page, `look([x, y, z], [x, y, z])` |
| Bake the clouds again | `python3 tools/bake-clouds.py`, needs numpy and Pillow, takes about 40 seconds |
| Render the music to samples | `npx vite`, open `/tools/listen.html`, call `await render('run', -7, 31)` |
| Let bots fly without a browser | `node tools/probe.ts 6` |
| Play through a running server | `node tools/autopilot.ts http://localhost:8081/play/1 http://localhost:8081/play/2` |

- `src/shared`: level, physics, bots, room. Runs in the server and in the browser. Moving obstacles are functions of the time since the start, so nothing about them has to be sent.
- `src/server`: HTTP, WebSocket and the connection to the hub.
- `src/client`: picture, sound, controls.
  - `sky.ts`: a `Weather` holds the colors of sky, sun, haze and clouds. Another level can have another time of day with it. Every cloud in the atlas is lit from six sides, and the shader mixes them for any position of the sun.
  - `materials.ts`: one lacquer for everything. `paint` in `shapes.ts` gives every part its color and its finish, such as metal, leather or grass.
  - `picture.ts`: glow and resolution. On a slow device it first draws fewer pixels and then leaves out the glow.

Browsers move their own pilot themselves, which makes the controls immediate. The server checks order, speed and arrival, but it does not recompute every step, so a modified browser could cheat within these limits.
