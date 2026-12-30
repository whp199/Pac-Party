# Chibi Pac-Party

Chomp every sweet, hug your friends into a party line and cheer up the gloomies.
A standalone game for Linux and Windows, based on scene 9, "Chibi Pac-Party", of
[JungleKit](https://github.com/whp199/JungleKit).

*This is an unofficial fan project. It is not affiliated with, endorsed by or sponsored by Bandai Namco, the
owner of PAC-MAN, or any of the companies whose AI models inspired the chibis. Their names and trademarks belong to them.*

[![Trailer preview: chomping sweets, hugging friends and gloomies, special moves, two players](docs/trailer.webp)](https://github.com/whp199/Pac-Party/releases/download/v1.0.0/Pac-Party-trailer.mp4)

**[Get the full trailer](https://github.com/whp199/Pac-Party/releases/download/v1.0.0/Pac-Party-trailer.mp4)** (45 seconds, with sound, MP4)

![Title screen, Pac-Claude, and hugs in the bakery, the arcade and the garden](docs/gallery.jpg)

## Play

Download it from the [latest release](https://github.com/whp199/Pac-Party/releases/latest):

| System | File | How |
|---|---|---|
| Linux (x86-64) | `Pac-Party-1.0.0-x86_64.AppImage` | make it executable, start it |
| Windows 10/11 (x64) | `Pac-Party-1.0.0.exe` | portable: start it, nothing is installed |

The exe is not signed, so Windows SmartScreen may ask once ("More info", "Run anyway").
The game needs no network. Saved games are kept in the user's profile, not next to the program.

| | Keyboard | Gamepad |
|---|---|---|
| Move | arrows or W A S D | left stick or D-pad |
| Special move | Space (or Enter) | A or X |
| Pause | Esc or P | Start |
| Camera near or far | C | Y |
| Sound off, full screen | M, F11 | |

Two can play together on one screen: on the character page player 2 presses the Shift key of the other
half of the keyboard, or A on another gamepad. Then W A S D with Space is one player and the arrows with
Enter the other.

- **Pearls:** the maze is done when all sweets are eaten.
- **Friends:** touch a friend to hug her. She joins your party line: every friend raises the multiplier,
  and if a gloomy bumps into you, you lose the last friend in line instead of a heart.
- **Party cakes** make the gloomies shy. That is the moment to hug them.
- **Special moves:** sweets fill the ring around your portrait. Each of the eight chibis has her own move.
- **Treats** appear for ten seconds; the favourite of your chibi counts double. Every 20 000 points bring a heart.
- **The music plays along:** walls and pearls pulse with the beat, and when the bass drops, a celebration
  cake appears.

*Party Tour* has three worlds with four mazes each and three stars per maze. *Endless Party* builds new
mazes until the hearts run out. *Cozy Party* has no gloomies at all and plays itself if you just watch.

## Build it yourself

Node 22.12 or newer:

```bash
npm install
```

```bash
npm run dev
```

starts the game in the browser. `npm start` opens it in its own window, and

```bash
npm run dist
```

writes the AppImage, the exe and an archive of the source to `release/`. The exe can be built on Linux;
electron-builder brings what it needs.

| Command | What it does |
|---|---|
| `npm test` | rules, mazes, random games, input, saves, menus |
| `npm run typecheck` | TypeScript |
| `node tools/play.mjs script.json out/` | plays the real game in headless Chrome and takes pictures |
| `node tests/balance.mjs` | lets bots play every stage and prints how hard it is |
| `npm run icon` | draws the app icon with the game's own chibi |
| `tools/make_music.py` | renders the five tracks and beat maps with JungleKit, see [docs/MUSIC.md](docs/MUSIC.md) |

How it is put together: [docs/DESIGN.md](docs/DESIGN.md). In short, `src/sim` holds the rules (fixed 60 steps a
second, no graphics, same seed and same input give the same game), `src/render` draws, `src/audio` plays,
`src/ui` holds menus and input, and `src/world.ts` and `src/game.ts` tie them together. Everything you see is
made by code when the game starts; there are no model or picture files.

## Licence

AGPL-3.0-or-later like JungleKit, see [LICENSE](LICENSE). If you pass the game on, pass on its source as
well: this repository has it, every release is tagged, and `npm run source` packs it into one archive.
three.js is MIT, the fonts Fredoka and M PLUS Rounded 1c are under the SIL Open Font License; their texts are in
[licenses/](licenses/). The recorded sounds inside the music are CC0, see [docs/MUSIC.md](docs/MUSIC.md).
