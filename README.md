# vault-explorer

Local graphical explorer for a markdown knowledge vault in the LLM-wiki layout — built for the author's own (private) vault, the plain-markdown memory Claude reads and writes: `wiki/` pages with YAML frontmatter, `[[wikilinks]]`, typed `relations:` and a git history. It brings back what Obsidian's graph view was used for (a look at the memory, not a reader), and adds what the vault's own conventions make possible: typed relations, git history, health checks and the vault's retrieval.

Read-only, served on `127.0.0.1`, nothing resident: start it, look, Ctrl-C.

## Views

| View | What it shows |
|---|---|
| **Explore** | Opens on the **Map**: a cell for each current page that links to another one (indexes, rollups and archived pages stay off it), grouped by their links into regions named after their most connected page. A click on a region's name frames it and says what is in it: how many links hold it together, which regions it is tied to and through which pairs of pages, its most connected pages. Zoom in and every page shows its name, then its description; rest the pointer on one for a preview and its links; click it to open the page panel, and focus the map on what is within one to three links of it. The map **keeps its shape** as the vault changes, and moves as little as it can when links do; *Redraw* computes it again from today's links, and can be undone. Two marks tell what is new since the last visit you marked and which pages the open threads of `hot.md` name. The same pages are also there as a graph in **2D** (sigma.js), in **3D** (three.js) and as a **Galaxy** of glowing stars. The idea of the map comes from the atlas of [memini](https://github.com/cattanisimone/memini). |
| **Colors** | By **kind** (entity / source / runbook / profile; the others in gray), **activity** (commits in the last 30 days), **age** (time since the last update), **recalled** (prompts of the last 30 days for which the vault's automatic recall pointed to the page, from its log on this machine), or **highlight** one tag or status. |
| **Replay growth** | Today's pages and links appear on the date git first saw them (dated from `git log -p`, renames followed), over the coast of the map to come. |
| **Changes** | The pages created, changed and deleted since your last visit, each with what was done to it; then the history by day, the commit calendar, the growth of pages and links, and one lifeline per page. **Mark as seen** remembers the newest commit (in this browser, per vault). |
| **Overview** | The `hot.md` digest (open threads, projects), the most active and most linked pages, the connections written in the last week; the vault's totals and its composition by kind / tag / status, folded below. |
| **Health** | A visual lint: one-sided typed relations (the schema wants two entity or source pages to both declare an edge that has an inverse), orphans, dead links, invalid YAML, values cut short by an unquoted ` #` (a YAML comment), missing fields, stale and oversized pages, pages the recall has not pointed to in the last 30 days, the `hot.md` byte budget. "Copy for Claude" puts the filtered list on the clipboard as a Markdown checklist. |
| **Recall** | Runs `scripts/retrieve.py` from [vault-engine](https://github.com/svdepasquale/vault-engine) — a checkout next to the vault, `VAULT_ENGINE`, or a vault that still carries its own `scripts/` — the same hybrid retrieval Claude uses — and shows the passages it returns, to read, to open at their line, or to light up on the map. |

The page panel (any view) shows frontmatter, typed relations from that page's side (one-sided ones flagged), backlinks, links out, the rendered page with working `[[wikilinks]]`, and its git history. ⌘K finds a page by name, tag, title or description, or hands the question to Recall.

## Run it

Requirements: Node ≥ 24 (developed on 26 — the server is TypeScript run natively), `git`. Optional: `python3` and the vault's retrieval index for the Recall view; macOS for the native folder picker and "Open file / Reveal in Finder".

```bash
git clone git@github.com:svdepasquale/vault-explorer.git ~/projects/vault-explorer
cd ~/projects/vault-explorer
npm ci && npm run build

npm start -- --vault ~/projects/knowledge-vault   # opens http://127.0.0.1:7418/
```

The last vault opened is remembered, so later runs are just `npm start`. Without `--vault` and with nothing remembered, the page asks for the vault folder (a path, a recent one, or **Browse…** on macOS). The vault can be switched from the name in the top bar.

| Flag / variable | Meaning |
|---|---|
| `--vault <path>`, `-v` / `VAULT_EXPLORER_VAULT` | Vault repository root (the folder that contains `wiki/`) |
| `--port <n>`, `-p` / `VAULT_EXPLORER_PORT` | Port on 127.0.0.1, default 7418 |
| `--no-open` | Do not open the browser |
| `--dev` | Serve the UI through Vite with hot reload (implies `--no-open`) |

Starting it again while it runs just reopens the browser on the running instance, switched to the vault given with `--vault`, if any. The page updates by itself when the vault changes on disk or gets a new commit.

**As an app:** in Safari, *File → Add to Dock* (or Chrome, *⋮ → Cast, save and share → Install page as app*) gives the page its own window and Dock icon. **As a command:** `npm link` once exposes `vault-explorer` on the `PATH`.

**From a release:** each `v*` tag publishes a tarball with the source and the built UI, plus its build-provenance attestation (`gh attestation verify <tarball> -R svdepasquale/vault-explorer`). Extract it anywhere outside `node_modules`, run `npm ci --omit=dev` (only `yaml` is needed at runtime) and `node bin/vault-explorer.js --vault <path>`.

## What it reads, and what it never does

- Pages: every `.md` under `wiki/` (dot-folders and symlinks skipped). Frontmatter is parsed as YAML, with a line-based fallback for invalid blocks (reported in Health). Kinds come from folder + `type` (`runbooks/` and `folds/` are `type: meta` in the vault).
- Links: `[[page]]`, `[[folder/page]]`, `[[page|alias]]`, `[[page#section]]`, outside code. Bare names resolve by file name, path links by path; an ambiguous `_index` prefers the same folder.
- Relations: the vault's typed predicates (`hosted_on`/`hosts`, `documented_in`/`documents`, …). An inverse declaration is folded into one canonical edge that remembers which pages declared it.
- History: `git log` on `wiki/`, run with `--no-optional-locks` so it never touches the index another process may be writing.
- **Never writes inside the vault.** The only side effects are the app's own config (`~/.config/vault-explorer/config.json`, recent vaults) and, when Recall runs, whatever the vault's `retrieve.py` does on any Claude query (it may fill its untracked embedding cache).
- Listens on `127.0.0.1` only, answers only requests addressed to its own host and port (DNS-rebinding guard), and POST routes refuse foreign origins and non-JSON bodies. See [SECURITY.md](SECURITY.md).

## Development

```bash
npm run dev     # server + Vite middleware with hot reload, http://127.0.0.1:7418/
npm run check   # typecheck, lint + format check (Biome), Node type-stripping smoke test, tests, build
npm run format  # apply the Biome formatting
```

```
src/shared/   the contract: VaultModel and API types, wikilink resolver
src/core/     vault parser: frontmatter, markdown, relations, git, health, model builder
src/server/   HTTP server, vault service + file watcher, recall bridge, macOS picker
src/web/      React SPA: app shell, page panel, views/{graph,timeline,overview,health,recall} (graph is Explore, timeline is Changes)
test/         vitest: synthetic fixture vault, scripted git history, HTTP guard tests
```

Conventions and gotchas for working on it: [CLAUDE.md](CLAUDE.md). Contributing: [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
