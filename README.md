# Fly Girls

A party obstacle run for 2 to 12 pilots, in the browser. Little pilots with goggles, scarves and folding canvas wings cross an airfield above the clouds. The world, characters, level, sounds and music are original and made entirely from code, there are no asset files.

This is a prototype with one level, "Morgenflug".

## The level

| Section | What happens |
|---|---|
| Propellergasse | Rotating propellers, jump over the blades |
| Gepäckband | Conveyor belts pull to the side, suitcases push |
| Wolkenkissen | Every cushion only carries for a moment and comes back later |
| Kurbelbrücke | Standing on the plates winds out the bridge. A third of the group makes it fastest, one pilot is enough |
| Windgasse | Narrow beams with gusts from the side |
| Reifenhang | Tyres roll down the slope |

Whoever falls comes back at the last checkpoint with a parachute.

**Staffel:** the group makes it if 60 % arrive in time. **Wettflug:** points by order of arrival. Once enough have arrived, the others have 45 seconds left. The host can fill free places with bots.

## Controls

| | Keyboard | Touch | Gamepad |
|---|---|---|---|
| Run | WASD or arrows | left stick | left stick |
| Jump, hold in the air to glide | Space | Sprung | A |
| Dive | Shift or E | Hecht | X or B |
| Look around | mouse | swipe | right stick |

Landing on somebody's helmet throws you up, higher than any jump.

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

With the environment variables of the hub, the server follows the Game Contract v1: one container per group. Put your registry into `image` in `manifest.json` before submitting it.

## Development

| Purpose | Command |
|---|---|
| Types and tests | `npm test` |
| Look at any place of the level | `npx vite`, open `/tools/preview.html`, call `show(...)` in the console |
| Let bots fly without a browser | `node tools/probe.ts 6` |
| Play through a running server | `node tools/autopilot.ts http://localhost:8081/play/1 http://localhost:8081/play/2` |

- `src/shared`: level, physics, bots, room. Runs in the server and in the browser. Moving obstacles are functions of the time since the start, so nothing about them has to be sent.
- `src/server`: HTTP, WebSocket and the connection to the hub.
- `src/client`: picture, sound, controls.

Browsers move their own pilot themselves, which makes the controls immediate. The server checks order, speed and arrival, but it does not recompute every step, so a modified browser could cheat within these limits.
