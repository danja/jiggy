# Web Audio Modules

**Status:** describes both directions: a Jig packaged as a WAM (`bin/wam.js`, `src/wam/WamModule.js`), and a WAM
played in Jiggy (`src/wam/WamAdapter.js`). Not normative: the normative
document for a Jig is [host-plugin-contract.md](host-plugin-contract.md), and
nothing here changes it.

[Web Audio Modules](https://www.webaudiomodules.com/) is the existing standard for web-native
audio plugins. Jig was specified without reference to it, which was an omission rather than
a decision. This is the bridge.

## What it does

```sh
node bin/wam.js plugins/pulse
```

Reads the profile, refuses a plugin it cannot package, and writes a directory a WAM 2.0 host
can load:

```
plugins/pulse/wam/
  descriptor.json      the WamDescriptor
  index.js             default-exports the WebAudioModule constructor
  pulse.wasm           the plugin's own bytes, unchanged
  pulse-processor.js
```

**The plugin does not change.** Same profile, same WebAssembly, same processor. What is
generated is the packaging, which Jig does not have because it answers the same questions
in RDF instead.

The profile is resolved at build time and baked into `index.js`, rather than fetched and
parsed at load. A Turtle parser in a browser costs 1.7 MB and two shims for node's `stream`
and `util`; the emitted package is 21 kB and reaches no builtin. `--rebase <iri>` leaves the
module and processor at their origin instead of copying them in.

## What survives that a WAM would not otherwise have

**Integrity.** The WAM API has no concept of it: no digest, no hash, nothing, across the whole
of `@webaudiomodules/api`. The digests come from the profile, travel inside `index.js`, and are
checked before anything is registered or instantiated, exactly as contract section 3.2
requires. A WAM host gets verification it cannot express and did not ask for.

**A sandboxed interface.** `createGui` must return an `Element`, and an iframe is an Element,
so the sandboxed frame of contract section 9.1 and the WAM contract are satisfied by the
same object. A plugin with no `jig:ui` returns null and the host draws its own controls from
`getParameterInfo`, which is what WAM hosts do anyway.

## The mapping

| WAM | Jig |
|---|---|
| `identifier` | the plugin IRI, which is already globally unique and dereferenceable |
| `name`, `vendor`, `description`, `website` | `rdfs:label`, `trn:vendor`, `rdfs:comment`, `foaf:homepage` |
| `version` | `doap:revision` |
| `keywords`, `isInstrument` | `trn:genre`, `trn:role` |
| `hasAudioInput` / `hasAudioOutput` | `jig:audioInputs` / `jig:audioOutputs` |
| `hasMidiInput` / `hasMidiOutput` | `trn:accepts` / `trn:produces trn:Midi` |
| `WamParameterInfo` | `lv2:port`, `lv2:scalePoint`, `units:unit` |
| `wam-midi` | `events { frame, bytes }`, seconds converted to frames |
| `wam-transport` | the `transport` message |
| `getState` / `setState` | `stateRequest` / `state` |
| `getCompensationDelay` | `latencyFrames` from `ready` |

A parameter's WAM type follows the shape of its declaration, the same rule contract section
5.3 uses to choose a widget: `lv2:toggled` is `boolean`, scale points make a `choice`, and
everything else is `float`. **Nothing infers `int` from the bounds happening to be whole
numbers.** Cutoff is declared 100 to 18000 Hz and is continuous; typing it `int` from that
would quantise it to 1 Hz steps in every WAM host. That was the first version and it was wrong.

## What does not survive

**A-rate automation.** WAM has no a-rate concept: parameters arrive as `wam-automation`
events, and a `WamProcessor`'s `process()` is specified to ignore its `parameters` argument.
Jig parameters are `AudioParam`s and [messaging.md](messaging.md) section 1.5 forbids
sending them as messages. The bridge converts, and a port declared `jig:ARate` degrades to
k-rate steps when driven from a WAM host.

**Audio-thread event connections.** `connectEvents` routes between `WamProcessor`s inside a
`WamGroup` on the audio thread. The packaged plugin's processor is the author's own
`AudioWorkletProcessor`, not a `WamProcessor`, so there is nothing for a group to route to and
`connectEvents` throws with a message saying so. Appearing to connect would be worse. Closing
this means a second packaging route in which the WAM shell drives the module through
[module-abi.md](module-abi.md) instead of the processor, which is what
`native/jigdaw-adapter` already does for VST3.

## The other direction

A Jig host can load a WAM, under contract section 12, and what that costs is stated there
rather than worked around.

### Why it needed a contract change

The obstacle is not the one this document first claimed. `addFunctionModule` stringifies a
function already in the loaded bundle and blobs it into the worklet, fetching nothing, which
the SDK source confirms. The unenumerable part is a plugin's runtime assets, which is a
narrower problem and a solvable one. **15 of the 23 example plugins fetch at run time**:
their own `descriptor.json`, GUI templates, preset banks, `patches.json`. No manifest written
beforehand would have listed those, which is exactly why the container is what gets verified. **Verify the container instead of enumerating the contents.** One archive, one digest,
and everything the plugin loads afterwards resolves inside the verified bytes or is refused.
That is the same answer section 2.2 of [plugin-bundles.md](plugin-bundles.md) already gives
for a `.jig`.

The real obstacle is that **a WAM's entry point is a module the host imports into its own
document and calls.** It runs with the host's origin and the host's privileges. Contract
section 9.1 forbids exactly that, for reasons it spells out, and no amount of packaging
changes it: it is what a WAM is.

So section 12 defines a separate class rather than relaxing section 9.1. A foreign plugin is
declared `jig:ForeignPlugin`, never `jig:WebPlugin`, the two are disjoint, and a host must
verify the container, obtain consent bound to that container's digest, and mark the plugin
wherever it appears. Support is optional and refusing everything still conforms.

### What is built

| | |
|---|---|
| `src/rdf/ProfileReader.js` | `kindOf`, and `readForeignProfile` as a separate reader |
| `src/host/ForeignTrust.js` | consent, bound to the plugin and the container digest |
| `src/host/ForeignLoader.js` | fetch, verify, unpack, and the boundary |
| `src/host/ForeignOrigin.js`, `web/foreign/sw.js` | the virtual origin: a container's files served from a folder of their own |
| `src/host/ForeignPlugin.js` | the stages of a load, and the runtime, once for each audio context |
| `web/foreign/wam-host.js` | the WAM runtime, built by `bin/build-web.js` from `@webaudiomodules/sdk` (MIT, pinned in `package.json`, licence in the file) |
| `web/foreign/wam-events.js` | the host's own processor in the WAM group, which hears the notes a WAM plays |
| `src/wam/WamAdapter.js` | a WAM as a node the engine can drive |
| `web/app/Consent.js` | the question |
| `examples/reference-foreign.ttl` | a worked declaration, and a counterexample beside it |

Consent is bound to the digest rather than to the plugin, because an IRI serves whatever is at
it today and consenting to a plugin would consent once to everything its author ever publishes
there. There is no blanket setting, and a stored project naming a foreign plugin does not load
it on open: a project is data from wherever it came from, and treating it as authority to run
code would make the consent meaningless.

### Where one can be used

Anywhere one of our own can: loaded from its IRI, as a replacement, in a session, a copied track, a kept chain, undo, and in
an export, stems or a render of one track. `PluginLoader` says when what it found is foreign, and `src/ops/PluginLoading.js` then
takes the foreign path, so no caller has to know. Until a person has agreed to that plugin in that container, a session keeps its
place as a missing plugin and runs none of its code; Load again asks.

`npm run check:wam` is the check, in a real Chrome with three plugins from
[webaudiomodules/wam-examples](https://github.com/webaudiomodules/wam-examples): a delay made of Web Audio nodes, a synthesizer
with a `WamProcessor`, and a generator of notes. It covers consent, sound, envelopes, Stop, notes in and out, exports, saving and reopening. They are somebody
else's MIT code and are built when wanted rather than committed:

```sh
git clone --recurse-submodules https://github.com/webaudiomodules/wam-examples ~/wam-examples
npm run check:wam
```

`web/foreign/probe.html` shows the virtual origin by itself, to a person who opens it. It needs `npm run wam:fixtures` first, and says so.
The delay, the synthesizer and the generator were also played and exported in Firefox, by hand (2026-12-26). Not tried: Safari, the other 20 examples, and a WAM published by somebody with a profile of its own, since there is none.

It must be a service worker and not blob URLs, and that is measured rather than preferred.
**22 of the 23 plugins in `webaudiomodules/wam-examples` locate themselves with
`import.meta.url`**, typically `new URL('.', import.meta.url)` to build a base and then fetch
against it. A blob URL has no directory, so that base is useless and every one of those
plugins breaks. `tests/host/ForeignLoader.test.js` asserts the count against the checkout
when it is present, so the decision stays tied to the evidence.

**What the browser found that review had not.**

The host must inject the WAM runtime into its **own** worklet before any WAM can be
instantiated: `WamEnv` and a `WamGroup`, through the SDK's `initializeWamHost`. It is shared
by every plugin in the context and is in no container, so it is the host's code and not a
plugin's. Without it the plugin's own `AudioWorkletNode` fails with *the node name … is not
defined in AudioWorkletGlobalScope*, which is exactly how the probe failed first. Contract
section 12.3a is that requirement.

And a `..` path never reaches the worker at all: the browser normalises the URL first, so it
leaves the worker's scope and becomes an ordinary same-origin request. Contract section 12.3
originally said a host MUST refuse any request resolving outside the container, which no host
can do; it now says what is actually enforceable and states the limit.

**A render needs the plugin's module in its own document.** An export runs in a hidden frame
([RenderFrame.js](../src/engine/RenderFrame.js)). The SDK's parameter manager asks whether what it is given is an
`AudioParam`, and one made in a frame is not an instance of the page's class, so a module imported in the page
connected none of its parameters and played at their minimums. The module is imported in the frame.

### The adapter

The engine is given a node of the host's own with the WAM behind it. The WAM's node is left alone: `port` and `parameters` cannot
be replaced on an `AudioWorkletNode`, and it uses them itself.

| Jig | WAM |
|---|---|
| `events { frame, bytes }` | `wam-midi`, at the frame's time |
| `transport` | `wam-transport`. The bar is counted as if the time signature had never changed, since the message says only the one in force |
| `stateRequest` | `getState`; what was saved goes to `setState` before the plugin is heard |
| `dispose` | `destroy` |
| a parameter now | `setParameterValues` |
| a parameter later | `wam-automation` at its time. An event is a point, so a ramp is sent as a point every 10 ms |
| notes out | `web/foreign/wam-events.js`, joined to the WAM with `connectEvents`. A WAM's node never says what it plays |

WAM can forget its events only all at once. So the adapter keeps what an envelope asks for and sends it as the
scheduler reaches it, 120 ms ahead, and what was sent before Stop is overruled when it has passed.

The input is always two channels, because a processor may not run when its input has fewer channels than its output. A silence is sent
into it, since a node that nothing arrives at passes on no channels: Chrome gives two all the same, and Firefox, as the standard says, none.

The panel is drawn from `getParameterInfo()` rather than from the ports the profile declares,
because the plugin is the authority on its own parameters and a profile is a claim about them.
Widgets follow contract section 5.3's rule, so a foreign panel and a native one come out of one
set of decisions. The plugin's own interface (`createGui`) is not shown.

**What is lost.** A signal cannot modulate a WAM's parameter, because it is not an `AudioParam`, so none is offered as a place to
connect to. A plugin built on the SDK's parameter manager reports 128 frames of latency whether or not its sound is late.

## The two formats compared

For work on compatibility. The WAM code to read is in `~/wam-examples/packages`: `api` (the types), `sdk` (`WamNode`, `WamProcessor`, `WamGroup`) and
`sdk-parammgr` (the parameter manager most effects use).

| | Jig | WAM 2.0 |
|---|---|---|
| Identity | a dereferenceable IRI | a reverse-domain string in `descriptor.json` |
| Description | RDF, read before any code is fetched | known once the plugin is running |
| What the host imports | nothing into its document; a processor into the worklet | an ES module, into its document, with its privileges |
| Integrity | a digest for each file | none; the container is ours |
| Parameters | `AudioParam`s, a-rate where declared | events, or a manager with `AudioParam`s of its own inside |
| Notes and transport | messages, located by frame | events, located by time in seconds |
| Plugin to plugin | through the host | directly on the audio thread, inside a group |
| Interface | generated, a skin, or a page in a sandboxed frame | an `Element` in the host's page |
| Global state | none | `webAudioModules` in the worklet, which the host installs |
| Without audio ports | the host keeps it running | the plugin connects itself to the destination |

**Enforcement against a hostile plugin.** The boundary defeats substitution, which is the
threat section 3.2 names. It does not defeat a plugin that wants out: code in the host's
document can reach the network by means the host does not mediate. Section 12.3 says so.

### One kind of plugin the boundary correctly breaks

`PedalBoard-WAC2022` fetches `repositories.json`, fetches whatever URLs it finds there, and
imports those as Web Audio Modules. It is a plugin that is itself a plugin host, and its
reachable code is not a set anybody can know.

Under section 12.3 every one of those fetches resolves outside the container and is refused,
so the plugin does not work. That is the right outcome and not a gap to close: a container
whose contents can load arbitrary remote code is not a container, and consenting to it would
be consenting to whatever it decides to fetch later. A host should say that plainly rather
than appear to support it.

## Testing

`tests/wam/WamModule.test.js` instantiates the package through
[src/testing/OfflineHost.js](../src/testing/OfflineHost.js), which registers the plugin's real
processor and calls its real `process()`. A `wam-midi` event scheduled through the WAM
interface produces audio out of Pulse's WebAssembly, with the digests verified on the way.

The interface is checked against `@webaudiomodules/api`'s own type definitions where that
checkout is present, by reading the members off `WamNode` and `WebAudioModule` and asserting
each exists on an instantiated one. It skips loudly where it is absent. An earlier version
grepped the source instead and passed for members that were only inherited from `EventTarget`,
which the offline node is not.
