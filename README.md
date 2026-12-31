# BLOODRUSH

**16 fighters. A 70 KB simulation core. Zero game engines.**

Bloodrush is a free browser shooter set inside the human body. Pick Blood or Germs, jump into 8v8 Siege or Deathmatch, or go solo against bots.

**[Play Bloodrush →](https://bloodrush-seven.vercel.app/)**

## Gameplay trailer

[![Original Bloodrush gameplay trailer: a shotgun blast inside the Stomach arena](trailer-preview.jpg)](https://github.com/Arya-shivam/bloodrush/releases/download/trailer-v1/bloodrush-trailer.mp4)

[Download the original trailer (MP4)](https://github.com/Arya-shivam/bloodrush/releases/download/trailer-v1/bloodrush-trailer.mp4) · This trailer shows the original 5v5 build. Siege and Deathmatch are now 8v8.

## Under the hood

- **Built in Blood.** Match rules, bot AI, combat, and hit detection live in [1,537 lines of Blood](core/simulation.blood), compiled to [`rush.wasm`](rush.wasm): **70,344 bytes raw, about 24 KB gzipped**. That’s the simulation core, not the full game download; textures, fonts, and audio are separate.
- **Fixed 60 Hz simulation.** The game advances in [fixed 1/60-second steps](game.js), independent of the display frame rate.
- **Raw WebGL2.** [Custom renderer](renderer.js), vanilla JavaScript, no game engine or rendering framework.
- **Up to 16 players per room.** The host runs the match; guests use [client-side prediction](net.js). Rooms try [direct WebRTC connections](lobby.js) and fall back to a WebSocket relay when needed.

## Run locally

With Node.js installed, run from the repo root:

```sh
node serve.mjs
```

Open <http://127.0.0.1:4173/> in a WebGL2-capable browser. The compiled core is checked in, so you don’t need the Blood compiler to play. To rebuild it with `blood` on your PATH, run `sh core/build.sh`.
