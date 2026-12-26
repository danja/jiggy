# Writing songs on a phone, finishing them in the studio

**Status:** a design, written 2026-12-26. Built so far: songs that keep themselves, Undo, Open, Send, New song, the grids for drums, bass, chords and a
tune, blocks, and working with no signal. No child has used it, and it has not been on a real phone. It decides what the simple page becomes, so that a child can write a song on a phone
in the back of a car and somebody can edit and finish the same song at a desk.

## The decision

**The simple page becomes a song maker over the ordinary session.** It is not a second app and has no file format of its own. A song made there is a
[session](project-format.md) like any other, with tracks, clips and regions. The studio opens it with nothing converted, and the
phone opens it again afterwards.

Three rules follow.

1. **The phone draws what it finds.** Its view is worked out from the session each time it is opened, and nothing is stored to say "this came from a phone".
2. **What it cannot draw, it keeps and says so.** A clip with free timing, an automation lane or a sidechain still plays. It is shown as a block marked
   "Made in the studio", which can be heard, copied and moved, and not opened. An edit on the phone changes only what the person touched.
3. **Everything is one Op through the one dispatcher**, as everywhere else, so undo works and an agent could do the same.

## What is there today, and what is missing

The simple page plays a bundled tune, changes its sound and records a voice. A song made that way keeps itself and can be sent. What writing one on the road needs:

| Needed | Today |
|---|---|
| Starting a song | Built: New song, the first button on the page |
| Putting in notes | Built: a grid for each part, in the song's key |
| Undo | Built. A whole drag of a slider is one step |
| Coming back to a song | Built: My songs, kept in the browser as they are changed, and Open a song file |
| Getting it to the desk | Built: Send my song makes the file, and both pages open it |
| Verses and choruses | Built: a row of blocks |
| Working with no signal | Built: the page and the instruments of a new song are kept when the page is first opened |

## The screen

**One screen, three things: the parts, the blocks and Play.** Undo is always there, beside Play.

The page is either **the songs** (New song, My songs, a tune, a file) or **one song**, and All songs or the phone's Back goes from one to the other. The music stops on the way out, since Stop is
not there.

- **Parts** go down the page: Drums, Bass, Chords, Tune, and a recorded voice. Each is a picture, a word and a colour. **Change the sound** offers five sounds for
  the part, each heard as it is pressed and each one step to undo, with every control of the instrument folded away under Make your own sound.
- **Blocks** go across. A block is two bars of all the parts, with a letter, and the song is a row of blocks such as A A B A. Pressing one chooses it and goes to it. Same again puts it in once more,
  Copy to change puts in a copy with a letter of its own, and Move left, Move right and Take out do as they say. A song is mostly repeats, so there is no empty block to add.
- **Pressing Change the beat opens the grid of that part in the chosen block**, which fills the screen: the sounds or notes across and the steps down. Only that block comes round while it is open. A press puts a note in and a press takes it out,
  while the music goes round. The next pass has the change in it.

**Time goes down and not across**, unlike the studio. Eight steps across a phone 320px wide are 36px each, too small for a finger, and a beat cut into halves of a bar is hard to
follow. Five drums across leave squares of 47 by 44px, a whole bar fits on the screen with Play above it, and the step that sounds moves down the page. The grid is `src/ui/StepGrid.js` over
`src/model/StepPattern.js`, which reads the steps from the clip's notes each time.

**A song begins with drums alone, and Add a part offers the rest**: Bass, Chords and Tune (`src/model/SongParts.js`). The first screen stays small, and each part is one the child
chose. A part arrives playing a short phrase in the song's key, to be changed, and one Undo takes it out again.

| Part | Across the grid | Down | A new note |
|---|---|---|---|
| Drums | Kick, Snare, Clap, Hat, Tom | half beats | short |
| Bass | the five notes, low | half beats | one at a time, until the next or for a beat |
| Chords | five chords, such as C, Dm, F, G, Am | beats | one at a time, until the next or for a bar |
| Tune | the five notes, high | half beats | half a beat, any number together |

The five notes are the pentatonic scale of the key, major or minor. **Which part a track is comes from its notes**: the part whose grid leaves the fewest out, and the name of the track where
that is a tie. Nothing is stored to say it. A song that states no key offers no new part, since the notes could be wrong for it.

**The sounds are settings of the instrument the part came with** (`sounds` in `src/model/SongParts.js`), so the studio shows them as that and nothing says which one was pressed. Each sets every setting
that any of the five has, so none leaves something of the last behind. They are within 3 dB of the first, measured on the new part's phrase by `tests/host/partSounds.test.js`. A part with another instrument has its controls and no sounds.

**The key is beside Speed**: which note, and Happy or Sad for major or minor. The notes go with it (`src/model/KeyChange.js`), in one step to undo. What a part plays keeps its place on the grid, so C, F and G
in C major are G, C and D in G major. Notes no grid has move by as much as the key's own note did. Drums stay, and so does a recorded voice, which the page says. A song that states no key has no control for it.

**The page begins with New song**, and not with the bundled tunes, which are folded away under Start from a tune. New song opens `web/new-song.ttl`: a drum kit
with a two bar beat, in four blocks that are all A. It is already playing, with its grid on the screen.

A grid cannot sound wrong by accident. The tune grid has only the notes of a five note scale, the bass and chords follow the song's key, and drums are named
in words: kick, clap, hat. **Surprise me** swaps the notes for another of the part's own phrases, five or six of them, never the one that is there. The [loop library](jiggy-features.md) was the first idea, and its
patterns use sounds and notes that the grid does not have. It is not offered over notes the grid does not show, because it would take them out. A song never begins empty.

**For a child in particular:**

- There are no accounts, no chat, no search and no links out of the page. The script, the studio and the two links out are behind For grown-ups, at the foot of the page.
- Nothing is lost. A song is kept as it is made, without a Save button. Deleting one puts it where it can be brought back.
- The microphone is asked for only when My voice is pressed.
- The words are ones a child who has learned to read can manage, each beside a picture, never a picture alone. Targets are 56px or more, 44px in a grid, and nothing needs a drag, a double press or a long press.
- A grid is a table of toggle buttons to a screen reader and to a keyboard, each with its name and whether it is on: "clap, beat 2, on".

## How a song is written in the session

| On the phone | In the session |
|---|---|
| A part | A track, with its instrument |
| A part in one block | A MIDI clip of two bars, or an audio clip for a voice |
| A block | A region with the letter as its name |
| The order of the blocks | The order of the regions in time |
| The same block used twice | Clips with the same notes. An edit in one is made in each, in one undo step |
| Loudness, on and off, speed | The track's level and mute, and the tempo |
| The key | `jig:keyRoot` and `jig:keyScale`: see below |

**Two blocks are the same block while their notes are the same.** That is read from the notes, so there is no hidden link to go stale: when the studio changes the second chorus, the
phone shows it as a block of its own. A recording is not counted: two verses with different words are one block. The name counts too, so a Verse and a Chorus with the same notes stay two.

**A block takes along all that sounds in it** (`src/ops/BlockEdits.js`). A recording that runs over the edge of a block is cut there when the block is copied, moved or taken out, and markers after it move with the
music. Automation and tempo changes stay where they are. A song with anything locked in it keeps its blocks as they are, and says so.

**A song is a row only where its regions are one**: one after another from the start, each of one to four whole bars, in one time signature. Any other song plays and has no row.

**What comes round for now is not in the session.** The block on the screen repeats while its grid is open, and nothing repeats while a voice is recorded, so that singing past the end is not laid over the beginning.
Neither is saved or undone (`setLoopNow` in `src/ops/OpDispatcher.js`).

**The key is stated by the session**, as `jig:keyRoot` and `jig:keyScale` ([project-format.md](project-format.md)). The studio's note roll sets it and opens with it chosen, and there it moves
no note. An agent sets it with `transport_configure`. Setting it is an edit like any other, `setKey`, since undo has to take it back with the notes. It is in the session itself, and not in the editor graph, which is a file of its own and would have made every song a zip.

## Getting a song to the desk

**A song travels as a file, the one Save writes**: `Rain-on-the-bus.ttl`, or `.zip` when it holds a recording. It is named after the song. Send my song offers
the phone's own share sheet where the phone takes such a file, and otherwise puts it in the downloads. In the studio it is opened with Open, and what the studio saves is opened on the phone with Open a song file.

**Expect the downloads.** One [guide to the Web Share API](https://progressivewebapps.com/capabilities/web-share/) says that Chrome shares only a fixed list of kinds of file, that zip is not one,
and that `canShare` says yes all the same and `share` then refuses. The page treats that refusal as "not this way" and downloads the file. What Safari does with either
kind, and whether each phone's file picker offers them again, has to be tried on a real one ([HUMANS.md](https://github.com/danja/jiggy/blob/main/HUMANS.md)).

A file is a copy. If the song is changed on both, there are two songs: opening a file never writes over a song on the phone, and one with a title already in use gets a number after it. Songs that keep
themselves the same in two places are [collaboration](collaboration.md), which is designed and not built, and this does not wait for it.

Opening a file somebody sent has the same checks, digests and questions as in the studio.

## How a song keeps itself

- **A song is kept `songSaveMs` after the last change** (`web/host.json`), when another is opened, when the page is hidden and when a link leaves for the studio. A tune that was only listened to is not kept.
- **It is the bytes Save writes**, in IndexedDB, under an id and not its title (`src/host/Songs.js`, `web/app/Songs.js`).
- **Nothing is written over by accident.** Where another tab changed or deleted the song meanwhile, both are kept. When a song cannot be kept, opening another stops once and says so.
- **Deleting is in two steps.** A deleted song waits under Deleted songs, with Bring back and Remove for good.
- **Undo goes by what the person did** (`web/app/Strokes.js`): the moves of one control are one step until it rests. The history is not kept with the song, so it starts empty when one is opened.

`npm run check:songs` takes a song from the phone page to the studio and back in a real Chrome, with a recording in it.

## Working with no signal

**The instruments the song maker offers are fetched the first time the page is opened**, whether or not it is installed: Drumkit, Pulse and Canticle, about 460 KB before compression
(`bin/build-precache.js` takes the list from `src/model/SongParts.js`). Any other plugin is kept once it has been opened. `npm run check:offline` opens the page once, stops the server, and
makes a new song with every part.

A phone may delete what a page keeps. The page asks for its storage to be kept (`navigator.storage.persist`), which browsers grant more readily to an installed
app, and says plainly when that was refused. Reports differ on how long Safari keeps the data of an app on the home screen, so a sent file is
the second copy.

## What was considered and not chosen

- **Hiding most of the studio on a phone.** The Show control does this, and its smallest step is still tracks, lanes and a ruler. A child needs different
  things on the screen, not fewer of the same ones.
- **A format of its own, converted for the studio.** The first change made at the desk could not come back.
- **A song inside a link.** It would fit, at 2.9 to 20 KB for the bundled pieces, but a recording would not, and a file is what a person can see, keep and send again.
- **Accounts and a server that keeps songs.** It would make moving a song easier, and would mean holding children's names and recordings.

## Order of work

Each step is of use without the next.

1. **Songs that keep themselves**: a list of songs, kept as they are made, with undo and Open. Built 2026-12-26.
2. **Send**, as a file the studio opens. Built 2026-12-26. Not tried on a real phone.
3. **New song and the grids** for drums, bass, chords and a tune in the song's key. Built 2026-12-26.
4. **Blocks**: copying, ordering and taking them out. Built 2026-12-26.
5. **The instruments kept for use offline.** Built 2026-12-26.
6. **Sounds for each part, and the key.** Built 2026-12-26.
7. **A child uses it**, on a phone, with nobody explaining. What they get stuck on decides what is next.

One test guards the whole, `tests/web/PhoneKeeps.test.js`: the new song and every bundled piece is changed by the phone page's own code, and all that was not touched is the same
as before. The bundled tunes play longer patterns than a grid shows, so in those it is the loudness of a track that is changed.

## Open questions

- **Are Happy and Sad the right words** for major and minor? They are what children are usually told, and a sad song can be fast and in a major key.
- **Is one octave of a tune enough?** A sixth column would make the squares under 44px on the narrowest phone.
