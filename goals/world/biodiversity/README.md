# Heritage Grove

A four-season robotic estate, drawn in real time in the browser with WebGPU. Everything is made by code when the page loads: there are no texture, model or audio files, and no engine. The whole thing is one file, [scene.html](scene.html). This folder's [index.html](index.html) shows it with the controls the other Project Goals scenes have (the fly-through, hotspots, things to add, and the Episodes tab), from biodiversity.js, which build-goals.mjs in worlds-plugin writes from scene.html.

Open `scene.html` in Chrome (or another browser with WebGPU) and press **Start**.

## Controls

| Key | Does |
| --- | --- |
| W A S D | Move |
| Mouse | Look (click the view to capture the pointer) |
| Q / E | Down / up |
| Shift | Move fast |
| 1 to 6 | Viewpoints: porch, into the sun, bonsai terraces, lake, carriage house, the head of the stream (water towers and tea house) |
| Esc | Menu: night and the seasons, then A Christmas Carol, guided tour, rearrange, sound and start |
| M | Mute |
| H | Stats (frame time, GPU time, heap) |
| T | Guided tour (60 seconds) |
| G | Rearrange: drag a thing to move it, drag its brass handle or turn the wheel to resize it |

In the menu, night, the seasons and sound keep it open, to try them. A Christmas Carol, the guided tour, Rearrange and Start go back into the grounds, as do T, G, the viewpoint keys, moving, and a click around the menu's buttons.

In Rearrange, the robots, bonsai, pedestals, lanterns, lampposts, garden beds and water towers each show a handle. Drag with the right button, or on empty ground, to look around.

## Building

The page is built from the files in `src/`:

```bash
node tools/build.mjs
```

This joins the shaders (`src/*.wgsl`) and scripts (`src/*.js`) into `src/page.html`, minifies the result and writes `scene.html`. It prints the size before and after minifying and after gzip, and saves the numbers in `report/size.json`. Add `--dev` to also write an unminified `dev.html`.

The build uses `esbuild`, and the checks below use `playwright-core` with the installed Google Chrome; both are found in the CloudRoot `chat` submodule's `node_modules`.

## Checking

```bash
node tools/bench.mjs --shots --strip          # the six viewpoints and a strip of the tour, into report/
node tools/bench.mjs --bench --headed         # 60-second fly-through: frame and GPU times, into report/perf.json
node tools/bench.mjs --alloc --headed         # garbage collector runs and allocation sites during the fly-through, into report/alloc.json
node tools/bench.mjs --controls --headed      # presses every control and checks its effect, into report/controls.json
```

GPU times come from WebGPU timestamp queries around the whole frame. The allocation check records the browser's own garbage collector events in a trace (how often it ran, how long each run took, how much it freed) and samples which functions allocate; run it on `dev.html` to see function names that are not minified.

The results of the last run are in [report/](report/), with the six viewpoint pictures, the tour strip and the visual critic's final review ([report/critic-final.md](report/critic-final.md)).

[Before and after](iteration-samples/) shows twelve views side by side, as first rendered during testing and in the final build.

## Credit and license

Heritage Grove follows the approach of [Abyssal Garden](https://github.com/Noniv/abyssal-garden) by Maksymilian Dendura (Noniv): a single self-contained WebGPU page with every asset made procedurally. It is released under the same MIT License, which is kept in full at the top of `scene.html`.

MIT License

Copyright (c) 2026 Maksymilian Dendura

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
