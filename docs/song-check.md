# Checking a song as music

The song check measures a whole song and says where it may be flat, crowded or going round in circles. It covers five things: loudness, how much
the sections differ, how busy the rhythm is, which parts cover which, and how much is repeated. It gives figures, and a hint in words where a
figure passes a limit. It can also test what the song set out to do ([promises](#promises)) and say what changed since an earlier check
([comparing](#comparing-two-checks)).

**A hint is a reason to listen and not a fault.** A drone never changes, a pad is often meant to sit under everything, and a club track repeats on
purpose. There is no overall score, because a song that passes every limit is not a good song for that reason.

| Where the song is | What to call |
|---|---|
| Open in Jiggy | the `song_check` tool ([webmcp.md](webmcp.md)) |
| A Valis song | `valis-song quality <song.ttl>`, or the `check_song` tool |
| Open in REAPER | the `check_song` tool of reaper-mcp |
| Files from anywhere | `node bin/song-check.js song.json`, from this repository |

All four use the same code, `src/quality/`, so a figure means the same in each.

## Give it sections first

Contrast is measured between sections, so the song needs some. In Jiggy and in REAPER they are the regions, and in Valis the sections of the song file. With no regions, `sectionBars` (`section_bars` in REAPER)
cuts the song into equal lengths, which is enough for a first look. With neither, the check says that it could not measure contrast.

## What it measures

### Loudness

`integratedLufs` is the loudness of the whole song to [ITU-R BS.1770](https://www.itu.int/rec/R-REC-BS.1770) and `rangeLu` how far its quiet passages
are from its loud ones, to [EBU Tech 3342](https://tech.ebu.ch/publications/tech3342). Each section and each part has a loudness too. `truePeakDbTP` is
given for a finished mix only. Where the check had to add the parts up itself, `finished` is false: a compressor or a limiter on the mix would change
the figures.

Hints: a true peak above -1 dBTP, and a part that is silent all through.

### Contrast between sections

Each section after the first has `change`, against the one before it: `loudnessLu`, `attacksPerBeat`, `toneDb` (how different the balance of low and
high is, whatever the loudness) and the parts that `comeIn` and `goOut`.

Hint: a join where all of these are small and no part comes in or goes out. One clear change is enough to pass.

### Rhythmic density

`attacksPerBeat` counts the moments in a beat at which something begins, so a chord counts once and two parts striking together count once.
`offBeatPercent` is how many of them are not on a beat. They are counted from the notes where those are known. Otherwise they are found in the sound
(`attacksFrom` says which), which works for what is struck or plucked, counts an echo as an attack, and misses a slow swell.

Hint: in a song of three sections or more, all of them about as busy as each other.

### Masking

`coveredPercent` is how much of a part is hidden by the others while it plays, `by` names the parts that hide it, and `bandsPercent` says in which
range. It splits the sound into the 24 bands of the [Bark scale](https://en.wikipedia.org/wiki/Bark_scale), spreads each band to its neighbours as the ear
does (further upwards than downwards), and counts a band as covered where it is 6 dB or more under what the rest puts there.

It is an estimate from a simple model of hearing. It knows nothing of stereo, so two parts panned apart are less in each other's way than it says.

Hint: half or more of a part is covered in a section where the part plays for a good share of the bars. Move one of the two in pitch, thin one out where they
meet, or let them take turns, before turning anything up.

### Repetition

Every bar of every part is compared with its earlier bars, by its notes and its tone, or by its sound alone where the notes are not known.
`differentBars` is how many distinct bars a part has and `longestLoop` the longest stretch that goes round unchanged. For the song,
`heardBeforePercent` is how much of it came earlier, and a section's `likeEarlier` names the earlier section it resembles most.

Hints: the whole arrangement going round four times or more over 16 bars or more with nothing changed, and a song of four sections or more in which no section
brings back anything.

By sound alone, slow pads and drones seem to repeat more than they do, since their bars all sound alike.

### One part in one section

Each part has `sections`, in the order of the song: `barsPlayed`, `attacksPerBeat`, `offBeatPercent`, `loudnessLufs` and `coveredPercent` in that section alone.
Attacks are counted over all the section's bars, so a part that plays in half of them is half as busy, where the figure for the whole song counts only the bars in
which the part plays. A part that rests there has its bars and attacks at 0 and nothing else.
A last note that only rings into the first bar counts as resting, where the notes are known. A level given to a whole section is not in a part's loudness.

## Promises

A promise is something the song sets out to do, written as a figure before the song is, such as "the hits are under 0.3 attacks a beat in the opening". The
check says of each whether it is `kept` or `broken`, with the figure `measured`. One that is `not measured` has a `reason` and has not passed: the part or section is not there, it
is silent, or the figure needs a finished mix.

A promise names a `part`, a `section`, both, or neither for the whole song. It has a `measure`, and `atLeast`, `atMost` or both. With `than`, another section, the
figure is how much more there is than in that one: a chorus 2 LU louder than the verse is `loudnessLufs`, `atLeast` 2.

| About | `measure` |
|---|---|
| A part in a section | `attacksPerBeat`, `offBeatPercent`, `loudnessLufs`, `barsPlayed`, `coveredPercent` |
| A part | the same and `differentBars` |
| A section | `attacksPerBeat`, `offBeatPercent`, `loudnessLufs`, `partsPlaying` |
| The song | `loudnessLufs`, `rangeLu`, `truePeakDbTP`, `seconds`, `heardBeforePercent` |

In a Valis song a promise is a `val:Promise` in the song file. In a file for `bin/song-check.js` it is an entry of `promises`. Jiggy's own tool and Reaper's do not take them yet.

## Comparing two checks

A report can be kept, and a later one compared with it. `comparison` then lists each figure that moved (`where`, `measure`, `before`, `now`), largest first, the sections and
parts that were `added` or `removed`, and the hints that went and came. Where nothing moved it is `unchanged`. A movement too small to notice is left out: half a LU, a
twentieth of an attack in a beat, five percent of masking. A finished mix is not compared with parts added up, since their loudness means different things.

## A way to use it

1. Write down three to five promises before the notes, where the tool takes them.
2. Name the sections and check the draft before mixing. Contrast, density and repetition are about the arrangement, and are cheapest to change now.
3. Mend what is broken. Listen where a hint points. Decide whether it is meant.
4. Change one thing for each hint worth acting on, and check again, comparing with the check before.
5. Mix, then check once more for masking, loudness and the peak.

An agent making a song should report the hints it left alone and why.

## From files

`node bin/song-check.js song.json` prints the result as JSON. Paths are read against the folder of the file. Each part is a WAV that starts at the start
of the song; all have the same sample rate.

```json
{
  "bars": [{ "seconds": 0, "beats": 4 }, { "seconds": 2, "beats": 4 }],
  "endSeconds": 4,
  "sections": [{ "name": "Verse", "fromBar": 1, "bars": 1 }, { "name": "Chorus", "fromBar": 2, "bars": 1, "gainDb": 1.5 }],
  "parts": [
    { "name": "Bass", "audio": "bass.wav", "midi": "bass.mid", "gain": [0.7, 0.7], "highpassHz": 30 },
    { "name": "Voice", "audio": "voice.wav" },
    { "name": "Hall", "audio": "hall.wav", "derived": true }
  ],
  "mix": "song.wav"
}
```

| Key | Meaning |
|---|---|
| `bars` | Every bar: when it starts, and how many beats (quarter notes) it has |
| `sections` | From which bar, counted from 1, and for how many. May be empty. `gainDb` is a level the mix gives the section |
| `parts[].midi` or `notes` | The notes that sound: a MIDI file, or `[[startBeat, pitch], ...]`. Leave both out where they are not known, as for a voice |
| `parts[].gain`, `highpassHz` | What the mix does to the file: a factor for the left and the right, and a high-pass filter |
| `parts[].derived` | A return, such as a reverb. It covers others and is not checked itself |
| `promises` | A list of [promises](#promises): `{ "part": "Bass", "section": "Verse", "measure": "attacksPerBeat", "atMost": 1 }` |
| `save` | Keep the whole report in this file. One that exists is refused |
| `before` | A report kept earlier, to compare with |
| `brief` | `true` for a shorter result: promises, comparison and hints first, then one line of figures for each section and part |
| `mix` | The finished mix. Leave it out before there is one, and the parts are added up |

A key it does not know is refused. A song of three minutes with ten parts takes about six seconds on a laptop.
