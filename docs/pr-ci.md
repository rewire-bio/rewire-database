# Pull request CI

Pull requests run three independent jobs:

- `pr-tests`: prepare the pinned release (website files and the prepared SQLite file), then all website unit tests, lint and type checking.
- `pr-build`: prepare the same data, build the production image directory and run `npm run check:build`, which starts it through the container entrypoint and renders a representative sample of every page kind.
- `pr-api`: build the submission function and run its tests; no data download or emulator startup.

Current-only checkout begins with `/website/manifest.json` in Git non-cone sparse mode. `scripts/select-current-data.mjs` verifies its SHA-256 against the reviewed lock, then selects exact source paths with the same predicate used by hydration. Hydration still verifies revision, hashes and receipt consistency, and cached checkouts cannot bypass those checks.

PR jobs omit emulators, live deployment planning, packaging and deployment. Those run on main and manual workflows.

## Render comparison report

After `check:build`, `pr-build` runs `npm run render:report` (`scripts/render-report.ts`) to render a fixed list of pages from the pull request's standalone server and compare them with `https://benchmarks.rewirebio.io`.

What it reports for each page:

- Data release ID on both sides (read from `/release-manifest.json`), with a top-level note when they differ.
- HTTP status and HTML size in bytes with percent change.
- Page title, meta description, H1, and `h2`/`h3` headings in order with added, removed and moved headings marked.
- Visible text block differences (scripts, styles and JSON-LD excluded; `<details>` included), listing removed and added blocks while ignoring moved blocks.
- Table row counts by nearest preceding heading, JSON-LD `@type` and `ItemList` summaries, and broken-text or empty-table/empty-heading checks.

Where to find it:

- A concise Markdown summary is written to the `pr-build` GitHub Actions job summary and posted (or updated in place) as a single comment on same-repository pull requests. Fork pull requests receive the job summary and artifact without a comment.
- The full report (`report.md`), summary (`summary.md`), and saved responses from both sides (`pr/` and `live/`) are uploaded as the `render-report-...` workflow artifact and kept for 14 days.

To add or change a checked page, add its path (starting with `/`) to `scripts/render-pages.json`.
