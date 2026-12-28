# BeeBooM

A Doom-style first person shooter for the BBC Micro, with up to eight players
over Econet. It runs on an unexpanded 32K Model B at 12 to 14 pictures a
second, and on a Master 128. It is written in 6502 assembler.

The disc image is `beeboom.ssd`: SHIFT+BREAK, or `*RUN BEEBOOM`.

| Keys | |
|---|---|
| Cursor keys | turn, walk |
| Z / X | sidestep |
| SPACE or RETURN | fire; when dead, carry on |
| SHIFT (hold) | map of the walls you have seen so far |
| TAB | step through the scores (deathmatch) |
| ESCAPE | leave (resets the machine) |

Doors open as you walk up to them. In single player, reach the EXIT switch on
each of three levels. The results screen then shows imps killed, imps left,
damage taken and the time, under the round and level: 1-3 is the third level
first time round. Press fire to go on. After level 3 you go round again, and
each time round the imps' hits cost 4 points more. Dying takes you back to 1-1. In a deathmatch, the first to 10 frags wins the round.

## Playing over Econet

Load it on each machine and pick the same arena (A, B or C). There is no
server and no lobby: players appear as they join. Each arena has its own port
(&5D, &5E, &5F), so three games can share one network. Broadcasts are not
forwarded by bridges, so everyone must be on the same Econet segment.

To put it on a file server, copy the one file `BEEBOOM`. It loads at &1B00.

* **Real machines**: any Model B with an Econet interface and NFS, or a Master
  with ANFS. No co-processor.
* **In a browser**: `npm install && npm run play` (Node 24.15 or later), then
  open http://localhost:6502 in one tab per player. `-- --lan` lets other
  computers join. Silent, and each tab is a complete emulated Beeb.

## Building

Needs [BeebAsm](https://github.com/stardot/beebasm), Python 3 and make.

    make BEEBASM=/path/to/beebasm
    npm install && npm test        # Node 24.15 or later

Sprites, wall textures and levels: `assets/*.txt`, `tools/mkassets.py`.

## How it works

* **Screen**: 64 columns by 13 rows of MODE 2 pixels plus a status bar, 7.5K,
  double buffered. The buffer being drawn is never the one on show.
* **Walls** (`src/render.6502`): one ray per byte column, stepped through a
  32x32 map. Multiplication is by quarter-squares. Unrolled code draws both
  halves of a column outwards from the horizon; ceiling and floor are only
  repainted where the last wall in that buffer was taller.
* **Sprites** (`src/sprites.6502`): scaled, and clipped by column against the
  walls. Whatever was drawn last under the crosshair is what a shot hits.
* **Title tune** (`src/music.6502`): lives in the overlay with the title page, which
  the screen later covers, so it costs the game nothing. `*FX210,1` before `*RUN BEEBOOM`
  turns off all sound, the game's included.
* **Map** (`src/automap.6502`): a ray sets bit 7 of the wall it strikes, so the
  level map itself remembers what has been seen. The game goes on underneath.
* **Memory**: almost every byte from &1B00 to &7FFF is in use. The imps' code and the
  network code are assembled for the same address, and only one is kept.

## The protocol

Every machine broadcasts its whole state several times a second in a single
Econet broadcast frame, which carries exactly 8 bytes and needs no handshake
(OSWORD &10 to station 255.255; the format is in `src/net.6502`). Shots, hits
and deaths are sent as counters, so a lost or repeated frame changes nothing.
The shooter decides what was hit; the victim keeps their own health and
announces their own death. A player silent for five seconds is dropped.

## Testing

The tests run the disc image in [jsbeeb](https://github.com/mattgodbolt/jsbeeb)
with Acorn's own ROMs. jsbeeb's Econet normally ends in a built-in file
server; `tools/beebnet.mjs` replaces that with a shared cable, so several
machines exchange real frames through the DNFS ROM and the emulated 6854. It
simplifies collisions and timing: a frame arriving at a busy receiver is lost.

## Licence

MIT: see `LICENSE`. The browser player and the tests use jsbeeb, which npm
downloads separately and which has its own licence (GPL-3.0-or-later).
