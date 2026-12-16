# Controls

Every goal world has the same controls, from one shared script ([controls.js](controls.js), with the fly-through in [flythru.js](flythru.js)). Each world adds its own keys to these, and its menu lists them.

| Key or mouse | What it does |
|---|---|
| **W A S D** or the **arrow keys** | Move. **Q** and **E** move down and up. |
| **Shift** (hold) | Faster: moving, the fly-through, and the guided tour or Blizzard. |
| **Drag** | Look around. |
| **Click** | Mouse look, until you click again. While the fly-through is on, a click is where to go instead: a circle shows where you clicked, and the camera flies there. |
| **Double-click** | Stop all motion and sound in the world, not just the fly-through, a tour too, where it is. Double-click again to go on, or press **T** to start the tour over. |
| **Wheel** or **two fingers** | Zoom, in mouse look. |
| **F** | Start or stop the fly-through. Its controls in the lower right steer it, and set its speed and zoom. |
| **T** | The world's guided tour (cinematic mode in Emerald Canopy, Neon Meridian and Mars, its fly-through in Kelp Forest). Click or drag at any time to take over: the fly-through goes on from where you are. |
| **Shift T** | Tour all the episodes, a minute in each. |
| **1** to **0** | Viewpoints. |
| **[** and **]** | The previous and next episodes. |
| **P** · **G** | The episodes · the goals. |
| **O** | Overview: the map and plans. Press it twice to fill the view with the map. |
| **M** | Sound on or off. |
| **Esc** | The world's menu. |
| **Touch** | One finger looks, two fingers move. |

## For a new scene

A scene made with the [Scene Builder](../../builder/) gets these controls from the shared scripts, instead of building its own:

- Its default navigation is [scene-nav.js](scene-nav.js), which it loads with `<script src="/project/goals/world/scene-nav.js"></script>` and starts with `SceneNav.start({ canvas, cam, poses, keys, ... })`: W A S D and the arrows, Q and E, Shift, a click for mouse look, dragging, the wheel, a double-click to stop all motion, touch and the viewpoints. The comment at its top lists what it takes. Opened without it (from a file, say), the scene uses a small navigation of its own. In the Goals plugin, build-goals.mjs puts the file in the scene in place of its tag.
- Its own keys read `e.code` (**KeyW**, **KeyA**...), and the arrow keys arrive as those. **T** is its tour, and **Shift T** is left for the tour of all the episodes.
- Everything that moves is timed by the time `requestAnimationFrame` gives each frame, so "Stop all motion" can hold it.
- It hands its camera and its parts to `window.SceneHook` where that's there. The fly-through, the click to fly toward something, the floorplan and its hotspots, and added assets then come from goals/scene.js in the Goals plugin (the worlds-plugin repo).
