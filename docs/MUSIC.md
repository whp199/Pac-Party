# Music and sound

## The five loops

JungleKit composes and plays every track; no recording of anybody else's song is in the game. A seed always
gives the same record, so each loop can be made again from the numbers below.

| track | title | key | BPM | bars | length | size | style, mood | seed | from bar | mixer |
|---|---|---|---|---|---|---|---|---|---|---|
| `title` | Golden Light | G# major | 170 | 80 | 112.9 s | 1.72 MB | liquid, cruise | 5456 | 40 | breaks .74, kick .76, pad .83 |
| `bakery` | Summer Rise | G major | 174 | 72 | 99.3 s | 1.53 MB | liquid, cruise | 5178 | 48 | as composed |
| `arcade` | Chrome Circuit | F# major | 170 | 72 | 101.6 s | 1.57 MB | jungle, rave | 6330 | 64 | as composed |
| `garden` | Glass Lanterns | C# major | 164 | 64 | 93.7 s | 1.40 MB | atmospheric, cruise | 5465 | 88 | as composed |
| `cozy` | Soft Lullaby | A lydian | 160 | 64 | 96.0 s | 1.57 MB | liquid, focus | 3793 | 80 | breaks .72, kick .72, lead .84 |

All are Opus at 120 kbit/s and 48 kHz, -16 LUFS, with true peaks between -3.7 and -2.9 dBTP.

## Making them again

    python3 tools/make_music.py --junglekit ../JungleKit
    python3 tools/make_music.py --only garden

This needs Python with NumPy and ffmpeg with libopus, and takes about half a minute. JungleKit is only read.
To try other music, change `TRACKS` in the script. It stops with a message if a second record is already being
mixed in between the loop points; a different `lead` moves the point where that happens.

## Loops without a seam

- The tempo is held and the loop is cut on bar lines.
- The last beat is cross-faded into the beat that led up to the first bar.
- The file holds a quarter of a second of the loop's end before it and of its start after it. The loop points lie
  inside this, so padding added by an encoder does no harm.

The script decodes the finished file and compares the step at the seam with every bar line of the loop. Each value
is the change from the beat before to the beat after; in brackets is the share of bar lines with a larger one.

| track | level | spectrum (mean over third octaves) |
|---|---|---|
| `title` | 1.7 dB (76 %) | 6.4 dB (4 %) |
| `bakery` | 0.5 dB (81 %) | 3.8 dB (69 %) |
| `arcade` | 2.0 dB (49 %) | 6.9 dB (19 %) |
| `garden` | 4.4 dB (17 %) | 5.2 dB (30 %) |
| `cozy` | 1.5 dB (45 %) | 6.1 dB (28 %) |

Every loop but `cozy` starts on a drop, where a clear change is part of the music.

A stage often lasts less than a minute, so the game does not begin a track at its first beat: it comes in 16 bars
before the first later drop (`BeatMap.entry`), about 20 seconds before the first celebration cake. The title track
plays from the start. From one maze to the next the music plays on if the next drop is 6 to 40 seconds away;
otherwise the track begins anew.

## Beat maps

`<track>.json` sits beside `<track>.ogg`:

| field | meaning |
|---|---|
| `title`, `key`, `bpm`, `bars` | what plays; four beats to a bar |
| `loopStart`, `loopEnd` | seconds in the file; beat 0 is at `loopStart` |
| `scale` | `root` (0 = C), `mode`, and the five `notes` that fit over every chord, in semitones above the root |
| `stepsPerBeat` | 4, so one step is a sixteenth note |
| `kick`, `snare`, `hat` | one hex digit per step: `0` no hit, `f` the hardest |
| `energy` | one number per beat, 0 to 100 |
| `drops`, `breakdowns` | bar ranges `[first, end)` |
| `sections` | names JungleKit gives to the parts, with the bar where each begins |
| `source` | seed and settings, measured loudness, sample packs used |

## Effects

All effects are synthesised while the game runs (`src/audio/sfx.ts`), so there are no sound files for them. They use
the five notes of the track that is playing. `dev/audio.html` renders and measures them; its first lines list the views.

## Credits

- Music: JungleKit, by the JungleKit authors.
- `bakery` uses JungleKit's packs `dubcuts` and `worldperc`, `garden` uses `vkit` and `worldperc`. All three are
  CC0, so credit is not required, but it is deserved:
  - `dubcuts`: Producer Space; vinyl sounds from Sonic Pi by il112, TasmanianPower and hello_flowers
  - `worldperc`: FreePats World Percussion by Xavimart (Javier), Gonzalo and Roberto
  - `vkit`: Virtuosity Drums by Versilian Studios, played by Austin McMahon
- `title`, `arcade` and `cozy` use no recorded samples.

JungleKit's `wurli` pack (Wurlitzer EP200 by Greg Sullivan) is CC-BY 3.0 and must be credited wherever it is heard.
None of these loops uses it. After changing a seed, look at `source.samplePacks` in the new beat map: if `wurli` is
listed, add "Wurlitzer EP200 by Greg Sullivan, CC-BY 3.0" to the credits in the game.
