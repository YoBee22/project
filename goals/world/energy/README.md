# Clean Energy — Tech Square

A procedural WebGPU scene of Fifth Street in Midtown Atlanta. The tour connects Georgia Tech’s campus west of I-75/I-85, the Fifth Street green bridge, and Tech Square on the east side. Street traffic and illuminated Midtown tower crowns become especially visible in the evening.

Wheeled couriers operate on the Centergy Parking Deck north of Centergy One. **Follow a battery** watches the lead courier alternate between two parked vehicles beneath the simulated photovoltaic tarps, collect a large pack, descend on the proposed delivery lift to Level 5, follow the elevated route, and lower it at an office receiving bay. **Sixth Street walkway** shows the crossing, the northwest garage approach, the northeast branch toward Square on Fifth, and deck access stairs.

## Geographic references

Scene coordinates use east-positive X and south-positive Z, projected around 33.77688° N, 84.3912° W at approximately 4 m per unit. The location data below is derived from © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) and is available under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/). The renderer extrudes 116 mapped building outlines, including courtyard rings, using mapped heights or estimates. The paired towers on their shared podium use approximate envelopes. Heights and elevations without reliable measurements are approximated.

- Fifth Street ways [26800206](https://www.openstreetmap.org/way/26800206) and [233974204](https://www.openstreetmap.org/way/233974204) tie the campus and Midtown street network across Connector carriageways [560940890](https://www.openstreetmap.org/way/560940890) and [560940891](https://www.openstreetmap.org/way/560940891). Georgia Tech’s [development archive](https://westendhub.gatech.edu/archives/edev/TechSquareDoD.pdf#page=9) shows the landscaped bridge.
- [Centergy Parking Deck](https://www.openstreetmap.org/way/42792919), [Centergy One](https://www.openstreetmap.org/way/42706826), and [Square on Fifth](https://www.openstreetmap.org/way/536884432) anchor the north block. The [garage operator’s exterior imagery](https://www.techsquareparking.com/) informed the open-sided concrete levels, roof and parking layout. [GTRI’s Centergy One exterior](https://gtri.gatech.edu/about/location/centergy-one-building) informed the brick and glass façade.
- [Crossing](https://www.openstreetmap.org/way/1268388996), [deck stairs](https://www.openstreetmap.org/way/1453493456), and [plaza stairs](https://www.openstreetmap.org/way/1453493463) anchor the elevated and ground-access routes. Georgia Tech’s [directions](https://s1.commercialization.gatech.edu/about/location) identify the Level 5 walkway from Centergy Parking Deck to Building 75. Walkway branches, landings and the receiving bay are simplified for the walkthrough.

Level 3 is the access-road datum. Level 5 is the covered pedestrian crossing. The upper pickup level follows the [Square on Fifth parking guidance](https://www.squareonfifth.com/faq). Floor spacing and the apartment threshold are approximate. The service lift is part of the proposed delivery operation.

The solar tarps, delivery operation, utility equipment, turbines, and energy statistics are illustrative. The terrain and selected roofs use the bundled USDA NAIP orthophoto from [USGS The National Map](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer). The 1792 × 1148 pixel north-up export covers WGS84 bounds west −84.396733330, south 33.773912748, east −84.385666670, north 33.779847252. It is an aerial baseline and predates some modeled construction. It is available in the page’s **Compare with the real Tech Square** panel.

The bridge layout follows the engineers’ [aerial photographs and design description](https://westendhub.gatech.edu/archives/edev/5th_street_win08.pdf). The bookstore fin, awnings, signals and Biltmore sightline use [Tech Square ATL’s Fifth and Spring photo](https://www.techsquareatl.com/tech-square-news/2026/12/9/innovation-in-images-our-favorite-photos-from-2026). Georgia Tech’s [TSRB directions](https://www.cc.gatech.edu/maps-directions) confirm the garage and Level 5 breezeway. These photographs are linked for comparison. Facades, stairs, skywalk details and dispatch equipment are procedural interpretations.

## Preview

Open `preview.html` in a browser with WebGPU enabled. If the browser blocks WebGPU or pointer lock for local files, serve the scene over localhost or HTTPS instead. It includes the scene and all standalone controls; shared world panels are omitted in this offline version. Project navigation links expect the normal website context.

For the normal modular page and shared panels:

```sh
node goals/world/energy/tools/preview.mjs
```

Open `http://127.0.0.1:8898/project/goals/world/energy/`. The optional first argument changes the port. This read-only server binds to loopback and serves only this checkout under `/project/`. Alternatively serve the project using the team's existing webroot. Do not open the modular `index.html` through `file://`, because browsers block its module imports.

Rebuild the offline preview after editing source:

```sh
node goals/world/energy/tools/build-preview.mjs
```

## Files and shared integration

| File | Purpose |
| --- | --- |
| `index.html`, `energy.css` | Responsive page, controls, explanations and assumptions |
| `model.mjs` | Pure production, dispatch and repeatable day-preview calculations |
| `renderer.js` | Camera, courier and traffic animation |
| `tech-square-map.js`, `tech-square.js` | Mapped reference coordinates and procedural city geometry |
| `webgpu.js` | WGSL shaders, pipeline, buffers and scene submission |
| `flight.js` | First-person keyboard, pointer-lock and touch controls |
| `energy.js` | UI, tour, common interaction API and shared-panel adapter |
| `hotspots.csv`, `floorplan.svg` | Shared hotspot list and map. `node goals/world/energy/tools/floorplan.mjs` redraws the map from OpenStreetMap: building footprints, roads by class with the major roads named, paths, parking and green space |
| `model.test.mjs`, `controls.test.mjs` | Model invariants and interaction-state tests |
| `preview.html` | Generated offline review copy |

The normal page imports existing `../panels.js`, the `loadHotspots` export from `../flythru.js`, and existing shared CSS. Its orbit camera has a small local adapter for the panels' visit/jump actions. It does not use shared flyThru's collision/pathfinding engine. No shared file has been modified. The map shows the camera target in orbit mode and the viewer position in first person. **First person** starts free flight through the model. Use WASD to move, Q/E to move down/up, Shift to accelerate, and mouse look (drag when pointer lock is unavailable). On touch, drag one finger to look and two fingers to move. Keys 1–6 jump to the six named locations and return to the guided camera. Esc or the first-person toggle returns to orbit. H shows frame cadence in FPS. Movement is bounded by the scene extents and has no object collision.

`window.EnergyWorld` exposes `setTime(hour)`, `setWeather({wind, cloud})`, `preset(name)`, `visit(place)`, `tour(on)`, `pause()`, and a read-only state snapshot. `pause()` stops day playback; `tour(false)` stops the camera tour. Weather uses m/s and a 0–1 cloud fraction. These actions are suitable for the team's future gesture adapter. Shared panels expose the time, scenario and visit actions as page tools. Standalone controls continue to work if the shared panels cannot load.

## Utility cutaway and battery delivery

**Utility cutaway** reveals a modeled service bay below the solar tarp deck. The amber feeder represents the carport’s 24/60 share of total solar output. Green arrows reverse between charging and discharge. Electrical flows follow the simulation independently of the courier animation.

## Simulation assumptions

60 kW solar (illustrative 36 kW rooftops + 24 kW canopies), 30 kW wind, 120 kWh battery, 35 kW AC charge/discharge limit, 10% reserve, 95% efficiency each direction, and 50% initial state of charge at midnight. The illustrative aggregate demand curve represents an illustrative district load. Wind cuts in at 3 m/s, reaches rated output at 12 m/s and cuts out at 25 m/s. These are teaching assumptions, not a turbine specification or a site forecast.

Solar and wind serve demand first; surplus charges storage then exports. Shortfalls discharge storage then import. The battery never charges and discharges simultaneously. Each time preview replays from midnight at 30-second integration steps using constant selected weather. Changing wind/cloud recomputes the entire day's history. Day playback repeats the same initial state at midnight, rather than implying continuous multiday storage. Metrics show instantaneous bus power and current stored energy.

Open **Utility cutaway** and select **10:00** from the default weather settings to see the battery charge. Select **Evening demand** to see it discharge. **Sunny afternoon** shows surplus exports once the battery fills. **Windy night** shows wind generation after sunset. **Low renewables** shows the grid supplying the shortfall at the battery reserve.

## Validation

```sh
node --test goals/world/energy/*.test.mjs
node --input-type=module --check < goals/world/energy/energy.js
node --input-type=module --check < goals/world/energy/renderer.js
```

Eighteen tests cover geographic mesh coverage, highway geometry, delivery pickup location, power balance over 1,728 time/weather combinations, battery limits and losses, renewable operating limits, deterministic scrubbing, presets, tour progression/interruption, playback, reset, invalid API input, and first-person keyboard, touch, and pointer-lock transitions. The automated tests exercise the simulation and scripted controls. The local scene is served by the loopback preview server. Hardware benchmarking and mobile verification remain follow-ups.

## Coordination follow-ups

The Tech Square revision follows the procedural WebGPU port.

The live [Scene & Asset Builder](https://model.earth/project/builder/) calls for procedural WebGPU and a self-contained `index.html`, plus shared navigation, procedural audio, and a GPU timing report. The scene uses WebGPU and provides first-person controls. The offline bundle remains `preview.html` while the normal page loads shared project panels. A self-contained production `index.html`, procedural audio, allocation profiling and GPU timing/visual reports remain follow-ups.

- Agree the scene title, visual style and educational assumptions with Loren using the shared description/builder workflow.
- Coordinate historical timeline/ECharts work with Gary and Harsha. No historical indicators or fabricated real-world statistics have been added.
- Register Energy in the current Buzz/episode workflow after agreeing the latest registry/build conventions. No claim of Buzz registration is made.
- Connect the team's shared gesture controller to the existing EnergyWorld actions; this page does not duplicate motion recognition.
- The cutaway is conceptual, not an underground battery facility design. Costs, carbon savings, datacenter thermal behavior and mobile battery inventory are outside this first model.
