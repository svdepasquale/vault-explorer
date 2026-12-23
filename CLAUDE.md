# CLAUDE.md — vault-explorer

## What this project is

A local, read-only graphical explorer for the user's knowledge vault (`~/projects/knowledge-vault`, Claude's long-term memory). It replaced Obsidian's graph view when the Obsidian app was retired from the memory system (2026-09-25). Single user, one Mac, hobby scale: no auth, no deployment, nothing resident — the user starts it, looks, and stops it.

## Architecture

```
vault (wiki/**.md + git) → src/core (parse) → VaultModel (src/shared) → src/server (HTTP on 127.0.0.1) → src/web (React SPA)
```

- `src/shared/model.ts` is the contract between server and SPA. Changing it changes both sides.
- `src/core/model.ts` `buildVaultModel()` does the whole parse (~0.4 s on the real vault, most of it the `git log -p` pass that dates links; ~0.1 s for a save without a commit, because the raw history is kept until `readHistoryKey` in `src/core/git.ts` changes: anything new the log's output depends on goes into that key). The server rebuilds on file-system changes (debounced) and pushes the new version over SSE (`/api/events`); the SPA refetches `/api/model`.
- Page bodies are not in the model; the page panel fetches `/api/page?id=` on demand.
- The SPA keeps state in one zustand store (`src/web/app/store.ts`); view + selected page live in the URL hash. `src/web/app/derived.ts` builds the indexes once per model. The names on screen and in the code differ for two views: Explore is `graph`, Changes is `timeline`.
- Every session opens on Map and Kind with no focus (`PER_SESSION` in the store); the other graph settings are remembered. Focus, lit pages and replay exclude one another, in the store's actions.
- Views are lazy chunks registered in `src/web/views/registry.ts`, each owning its folder. The 3D renderer (three.js, ~1.4 MB) is its own lazy chunk.

## Conventions

- **Node runs the server TypeScript natively** (type stripping). Erasable syntax only (no enums, namespaces, parameter properties), `import type` for types (`verbatimModuleSyntax`), `.ts`/`.tsx` extensions on relative imports. `tsc` (TypeScript 7) checks it with `erasableSyntaxOnly`; `noUncheckedIndexedAccess` is on.
- **Never write inside the vault**, never commit there from this repo. Git calls use `--no-optional-locks`. The vault is private: tests use the synthetic fixture in `test/fixtures/vault/`; no real page names, hosts or text in fixtures, screenshots, issues or commit messages.
- **Colors come from the validated palette** (`src/web/styles/tokens.css`, mirrored in `src/web/app/palette.ts` for WebGL/Plot). The graph is an all-pairs form: at most four hues pass the palette validator in both modes, so only entity / source / runbook / profile get a hue and the other kinds share the gray. Tags and statuses are an emphasis mode (one hue + gray); activity, age and recalled share one 4-step blue ramp (`levels`, thresholds in `src/web/app/scales.ts`). Its dots pass the validator; the fills of the cells pass order, step and hue but not the 2:1 of the lightest one on the background (1.08 light, 1.22 dark), which is accepted because the dot and the coast carry the page. Status colors only for health state, always with icon + label (`SeverityBadge`). Re-validate with the dataviz skill's script before adding a color.
- Commits: `area: short imperative subject`, lowercase, no trailing period, signed (a ruleset requires it; another blocks force-push and deletion). Direct pushes to `main`. The repo is public (since 2026-10-04): nothing from the private vault goes in. CI = `ci.yml` (Biome lint + format, `npm audit`, typecheck/tests/build/smoke) + `ci-security.yml` (gitleaks, actionlint, zizmor) + `claude-review.yml` (inert until `CLAUDE_CODE_OAUTH_TOKEN` is set) + `release.yml` (on `v*` tags).
- Biome runs the recommended preset with two rules off on purpose: `useLiteralKeys` (bracket access on frontmatter records) and `useSemanticElements` (ARIA roles on divs). Deliberate exceptions carry a `biome-ignore` with the reason.

## Verify a change

1. `npm run check` (typecheck both projects, Node type-stripping smoke test, tests, build).
2. Run it against the real vault, read-only: `npm run build && node src/server/main.ts --vault ~/projects/knowledge-vault --no-open` (or `npm run dev`), then look at it — Claude in Chrome when connected, otherwise headless Chrome over the DevTools protocol. Check dark and light.

## Gotchas (each one cost a debugging round)

- **sigma chooses the names, `Sigma2D` draws them**: sigma 4's WebGL labels have no halo, and where two cross their texts mix. `display.ts` puts them on a layer that does not exist, so sigma only picks the ones that fit; `Sigma2D` draws them, the ring and the name box on a canvas over the map, after each render.
- **sigma 4 draws a line at half its size**, with a soft edge that ignores the screen's pixel density: `display.ts` doubles the sizes and `lineLayer` in `Sigma2D` draws the edge. The layer reads two names of sigma's own shader (`v_zone`, `u_pixelRatio`) and no test runs it: after a sigma upgrade, open the 2D map.
- **sigma's own node drag keeps the graph it was created with** (4.1.2): after `setGraph`, i.e. at every live reload, it moves nodes that are not on screen. `Sigma2D` has its own.
- **sigma does not see container resizes** (the page panel opening): `Sigma2D` refreshes it from a `ResizeObserver`.
- ForceAtlas2 in **LinLog** mode on content pages only; navigation pages (`index`, `_index`, `hot`, `log`, `overview`) link to everything and are placed afterwards at their neighbours' centroid. Hidden by default. A remembered position is never moved, so dragged pages stay put and a reload places new pages only; **Redraw** recomputes the whole layout.
- **The Map's geometry is a function of the links and of the shape remembered** (`regions.ts`, `map-memory.ts`): Louvain with a seeded generator over sorted pages, regions placed by the strength of their ties, then a Voronoi diagram. The same links give back the same map exactly; other links start from the remembered places and move them little; only **Redraw** starts from nothing. Filters, colors, focus and replay choose how cells are drawn, never where. Borders are rounded in the cells, not at drawing time, or the cells show past the coast.
- **Names on the Map go through one placement** (`placeLabels` in `labels.ts`, fed by `map-labels.ts`): a name without a free spot is not drawn, and has no click area. Dots, rings and bookmarks are obstacles, halos count as text, and nothing written covers them. For the selected page, the one under the pointer and the regions (`pushes`) a dot steps aside, inside its own cell; it stays there, and one whose own name is written does not move, so a check against the dots as they are by then is final. A region's title stands at its hub or nowhere; only on the map at rest is it written in any case (`must`). It runs at every frame of a drag: measure it on some 500 pages when it changes. Whatever floats over the graph carries `data-over-graph`, or names run under it (`overlays.ts`). Text is measured in the font it is drawn in: a new size in the CSS of a `.map-*` class goes into `FONTS` too, a new halo into `HALO`.
- **A server started with `--vault` makes that vault the one the user's next start opens** (`~/.config/vault-explorer/config.json`): try any other vault with `XDG_CONFIG_HOME` set to a scratch folder, or the user finds test pages in place of their own.
- **The camera of Map and 2D outlives the view** (`cameras.ts`, per vault, for the session): a tab change remounts the view, which goes back to where it was. An effect that frames something on mount has to ask first whether that was framed already; `handToGraph` forgets the camera, because it sends the reader elsewhere.
- **The Map answers only a pointer that moved** (4 px, then 220 ms for the preview): a cell that slides under a still pointer, while the camera or the panel moves, is not a hover.
- **A hash-only navigation does not reload the page**: after `npm run build`, reload explicitly to see the new bundle.
- `git log -p` prints a tab after file names containing spaces (`+++ b/a b.md\t`); link dates follow a page through renames via the lineages in `readLinkHistory` (`src/core/git.ts`).
- `3d-force-graph`: `zoomToFit` needs the warm-up done; positions are seeded from the 2D layout so the first frame is already close to the final shape.
- **Galaxy look = bloom through the EffectComposer**: the render pass clears its (linear) target with the clear color left converted for the screen by the last pass, so the background comes out gray; the galaxy sets `scene.background` instead. The last pass must be an `OutputPass` (sRGB), and composer targets need `samples` for antialiasing. Labels there are CSS2D (HTML), or the bloom blurs them; their layer stacks with z-index, hence `isolation: isolate` on `.graph-canvas-3d`. `placeNames` chooses which are shown, eight times a second, because the stars turn: setting a label's `visible` elsewhere is undone at the next pass.
- **StrictMode mounts `Graph3D` twice in dev**: the teardown resets the membership key, or the second instance never gets `graphData()` and the 3D view stays empty.
- Orphan check skips navigation pages, folds (reachable through `folds/_index` by design) and archived pages, and a link from one of them does not count as reaching a page; asymmetric-relation check only between two entity/source pages, and only for predicates that have an inverse (`depends_on`, `part_of`, `related_to` have none).
