# Performance & memory-leak audit

- **Repo:** SpacePewPew
- **Audit HEAD:** `6a9beaa`
- **Date:** 2026-11-10
- **Method:** two independent read-only subagents plus a Lead runtime pass in the shared Chrome.
  Raw reports: `.agent/audit/performance.md` and `.agent/audit/memory.md`.

## Verdict

**No P0 issues and no P1 leaks.** Normal play has no unbounded growth: all gameplay pools are
fixed-capacity, both tickers are removed on teardown, every local `CanvasSource` texture has an
owner `destroy()`, and all DOM listeners share one `AbortController`.

Performance has **no P0**, but several P1 headroom items. The current desktop build holds ~60 fps;
the problems are wasted work that will bite on mobile, at high DPR, or when the field grows.

## Runtime snapshot

Measured in the shared Chrome at `1200 × 864`, WebGL2:

| Metric | Value |
| --- | --- |
| Ticker FPS | ~59.9 |
| rAF FPS (2 s sample) | ~60.2 |
| Stage nodes | 3,689 |
| Sprites | 3,560 |
| Meshes | 104 |
| Graphics | 10 |
| Managed textures | 56 |
| Draw calls/frame | **116** (`drawElements`, 91-frame sample) |
| JS heap after GC (CDP Runtime) | 21.24 MB → 21.43 MB over 7 s active flight/fire |
| `performance.memory.used` | ~37 MB (isolate total differs from CDP) |

The +190 KB heap delta over 7 s with forced GC is noise, not a leak. A single desktop run cannot
prove a long-session leak; the static audit is the stronger source for lifetime issues.

## P1 performance findings

1. **No culling.** All ~100 asteroid `Mesh`es are transformed, re-lit and drawn every frame, even
   though ~90% are off-screen at default zoom. At 116 measured draw calls, ~103 come from lit
   meshes; each rock owns its own `Shader`/`UniformGroup`, so Pixi cannot batch them.
   `asteroid-field.ts:224-244`, `lighting-scene.ts:721-726`.
2. **Per-sprite uniform allocations.** `lit-sprite.setLighting()` creates three `Float32Array`s per
   lit sprite per frame (~309 arrays/frame). `lit-sprite.ts:172-180`.
3. **Background projection allocates per object.** 1,300 stars + 220 dust + 14 flares are
   projected every frame, each returning a fresh `{x,y}` (~1,534 objects/frame), with no culling.
   `background.ts:293-320`, `starfield-model.ts:203-222`.
4. **Per-frame Graphics rebuilds.** The intact-rock crack redraws its `Graphics` + mask + mapped
   arrays every frame (`fracture-rock.ts:303-386`); mining rebuilds beams, melt patches and the
   three intake rings every frame (`mining.ts:515-516`, `981-1012`).
5. **HUD/telemetry DOM churn.** The player HUD writes ~25–30 DOM properties per frame, mostly
   unchanged; telemetry updates 14 rows every frame while the panel is `display:none`
   (`player-hud.ts:149-212`, `flight-telemetry.ts:100-121`).
6. **Mining costs while equipped.** Melt-patch drawing allocates ~50 points per patch across up to
   24 cooling decals; chunk/beam scans add per-frame sets/objects; the laser ray test runs even
   when not firing (`mining.ts:445-482`, `533-566`, `709-731`).
7. **Bullet broad phase.** Each active bullet tests all ~101 blockers, allocating per-test
   points/closures; a distance reject before building segment objects is the cheap fix
   (`bullets.ts:131-139`, `asteroid-collision.ts:620-650`).

Other notable P2s: chunk glow/outline/sprite ordering causes a batch flush per chunk; HUD
`backdrop-filter` over the live canvas; 14 `noHit()` objects/frame and per-rock
`shipBoundingRadius`; `rockColliders()`/`rockMiningTargets()` build 6–9 throwaway arrays/frame.

## P2 memory findings

Normal play is clean. The remaining retention gaps are on failure/HMR/debug paths:

1. **HMR dispose is registered after async boot.** `main.ts:86-96` is after `await createScene()`
   and `audio.load()`. An HMR update during boot can leave a previous app/scene/audio graph alive.
   Today Vite falls back to full reload because nothing accepts HMR, so it is latent.
2. **Startup-failure path does not tear down.** `main.ts:97-101` fails the loading screen and
   rethrows without destroying the renderer, scene, ticker or unlock listeners. A failed asset
   leaves the GPU renderer ticking against a detached canvas.
3. **Audio load race.** `AudioManager.load()` can resolve after `destroy()`/`Howler.unload()`,
   registering `Howl` instances that nobody unloads (`audio.ts:143-152`, `243-260`, `291-304`).
4. **Scene root ownership.** `Scene.destroy()` does not destroy its `content` root or debug gizmo;
   it relies on the subsequent `app.destroy(..., { children: true })` (`lighting-scene.ts:1162-1184`).
5. **`stageAsteroid` is unbounded.** The debug hook appends a mesh/collider every call with no cap
   (`lighting-scene.ts:1159-1161`). Latent automation-only growth.
6. **Fracture bake peak, not a leak.** Breaking bakes four full-resolution fragment textures
   (~16 MB VRAM + ~16 MB canvases); guarded to one break and textures are destroyed on teardown
   (`fracture-rock.ts:116-147`, `203-257`, `473-479`). Optional fix: bake at fragment bounds.
7. **Mesh geometries** are not explicitly destroyed; Pixi `Mesh.destroy()` drops references and the
   renderer/context teardown reclaims buffers. Only a risk if `scene.destroy()` is used without
   `app.destroy()`.

Confirmed clean: input/touch listeners, resize listener, both tickers, loading/HUD timers, all DOM
tuners, weapon sound pools, fixed audio loops, generated Pixi textures, shield double-destroy,
`app.destroy(true, ...)`, and all fixed-capacity gameplay pools.

## Recommended order

1. Screen-bounds cull asteroid meshes and skip their lighting updates.
2. Make `setLighting` allocation-free by reusing per-sprite typed arrays.
3. Project stars/dust into scratch scalars; cull the far star layer off-screen.
4. Bake the crack in rock-local space; guard/rebuild mining Graphics only when needed.
5. Diff/throttle HUD writes; gate telemetry on `devUiVisible`.
6. Fix mining Graphics discipline and chunk batch ordering.
7. Allocation-hygiene sweep: shared `noHit`, hoisted hull radius, dirty-checked collider arrays,
   preallocated turret/aim/tractor arrays, pooled segment tests.
8. Add bullet distance rejects and later a spatial grid.
9. Remove `backdrop-filter` from HUD pills; cap DPR on coarse pointers.
10. Harden HMR/startup-failure/audio-load teardown (P2, not normal-play leaks).

## Re-measure after fixes

- 5-minute session at zoom 1 and zoom 0.1; record frame time, 1% low and draw calls (target
  ~25–35 steady after culling).
- Mining worst case (24 decals + max chunks) and firing worst case (max bullets).
- Mobile 360–430 px viewport with touch UI and DPR 3.
- Heap snapshots at 1/5/10/20 minutes; expect flat JS heap and flat WebGL memory.
