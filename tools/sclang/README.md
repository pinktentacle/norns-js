# tools/sclang

The SuperCollider half of norns-js: `sclang` and `scsynth` compiled to
WebAssembly from `third_party/supercollider` (with `patches/supercollider.patch`
applied), and the libraries scsynth links.

## Files

| File | What it is |
|---|---|
| `build.sh` | builds `sclang` and `scsynth` with SuperCollider's own CMake, and links into scsynth the UGens of sc3-plugins, mi-UGens, PortedPlugins, sc-plugins-extra and [`gear/`](../../gear/README.md) |
| `build-nopreload.sh` | the same `sclang` without the class library baked in (`-DSC_WASM_PRELOAD_CLASSLIB=OFF`): the one the page serves. The class library arrives as an archive instead (`tools/pack/`) |
| `build-fftw.sh` | FFTW 3, single precision, for the UGens that need it (`Tartini`, the SMS analysis) |
| `build-sndfile.sh` | libsndfile and its codecs (FLAC, Ogg, Vorbis, Opus, mpg123, LAME), so that scsynth can write sound files: `Buffer.write`, `Recorder`, `DiskOut` |
| `lame-wasm/` | a CMake build of LAME's encoder, for `build-sndfile.sh`: LAME ships autotools only |
| `sc3-faust/` | PortedPlugins' four Faust reverbs (Fverb, Fverb2, Greyhole, JPverb), made linkable side by side. wasm has one link line, and their identical class names would otherwise fold into one |
| `wasm-stubs.c` | a weak `wait4`, see *Toolchain* |
| `osc.mjs` | a minimal OSC 1.0 encoder and decoder: int32, float32, string, bundles |
| `osc-test.mjs` | boots sclang in Node and checks the OSC path norns depends on, see below |
| `big-def-test.mjs` | a SynthDef larger than sclang's 65504-byte OSC buffer still leaves as one `/d_recv` |

## Running it

```sh
bash tools/sclang/build.sh            # add "clean" after switching emsdk versions
bash tools/sclang/build-nopreload.sh
node tools/sclang/osc-test.mjs
node tools/sclang/big-def-test.mjs
```

`tools/build-wasm.ps1` runs these in the right order with the rest of the
WebAssembly builds. `build.sh` prints the dist path on success; the tests
default to it and also accept one as an argument. Exit code 0 means every
check passed.

## The OSC path, and what `osc-test.mjs` checks

norns' whole matron↔sclang protocol is `OSCFunc`, and sclang-wasm's README
says that "any kind of OSCFunc/OSCdef that goes beyond the server is not
implemented". It does fire for a message injected through the JS `sendOsc`
boundary, and that is what the test checks:

| Stage | Asserts |
|---|---|
| 0 | the interpreter evaluates `2+2` |
| A | an `OSCFunc` fires for a `sendOsc`-injected message |
| B | its reply reaches JS through `onOsc`: the full round trip |
| C1 | norns' SC classes, written into MEMFS before boot, compile |
| C2 | the real `Crone` answers `/report/engines` with start, entries and end |

The class library is loaded into MEMFS at `/sc/SCClassLibrary` and
`bootInterpreter()` is called by JS afterwards, so norns' `.sc` files are
written in at run time with `FS.writeFile` and compiled like any other
source. An engine a user installs needs no custom build.

Two details the test has to handle, both from norns' source:

- `Crone.initClass` registers a `StartUp` block that boots **scsynth**, which
  does not exist in a sclang-only run. The test injects a tiny extra class
  whose `*initClass` sets `Crone.bootOnInit = false`; every `*initClass` runs
  before any `StartUp` block, so it lands in time.
- The registration method is `Crone.initOscRx`, and `reportEngines` replies to
  `Crone.remoteAddr`, which the `StartUp` block would normally set. The test
  sets it by hand. No server is needed: `reportEngines` only reads
  `CroneEngine.allSubclasses`.

## Why CMake

sclang is about 45 translation units plus yaml-cpp, tlsf, oscpack and a
Bison-generated parser, and the link needs an exact set of emscripten flags:
pthreads, wasm workers, embind, ES6 module output. Reproducing that with
hand-written `em++` calls would be guesswork, and SuperCollider's own CI
runs this build, including a Node test.

## Toolchain

| | Here | SC CI | Note |
|---|---|---|---|
| emscripten | **4.0.18** | 4.0.18 | must match, see below |
| cmake | 3.31.12 | 3.28 (Ubuntu) | CMake 4.x rejects `cmake_minimum_required` below 3.5, which SC's tree still uses |
| ninja | 1.13.2 | — | CI uses make; Ninja is the practical generator on Windows |

Two additions to the link, both in `build.sh`, neither patching the SC tree:

- **`wasm-stubs.o`**: `wasm-ld: undefined symbol: wait4`, from
  `common/sc_popen.cpp:127`. `<sys/wait.h>` declares it; emscripten below 4.x
  does not implement it. The only caller is `sc_pclose`, unreachable in wasm
  (no `fork`). The stub is **weak**, so libc's definition wins where it exists.
- **`-sEXPORTED_RUNTIME_METHODS=FS`**: without it `Module.FS` is undefined
  and nothing can be written into MEMFS.

### Why emscripten must match, not merely suffice

emsdk 3.1.61 has every API `SC_WasmClient.cpp` needs, headers and symbols
alike. A build with it **compiles and links cleanly**, then dies on boot:

```
worker sent an error! __emscripten_thread_crashed is not defined
```

The gap is in emscripten's runtime JS glue for pthreads and wasm workers,
which a header check cannot see. SuperCollider's own `sclang-tests.mjs` fails
the same way on that build, which is the quickest way to tell a toolchain
fault from a bug here. `osc-test.mjs` recognises that error and says so.
