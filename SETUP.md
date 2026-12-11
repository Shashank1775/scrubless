# Setup: the steps only you can do

The code, pipeline, exports and checks are done and run locally (see [README.md](README.md)). These steps need your accounts, your judgment or your screen.

1. **Turn off AI training on the data (license section 4(c)).** In every AI tool that touched the GRID data (Claude / Claude Code, JetBrains AI Assistant or Junie if you use them), open the privacy or data-sharing settings and switch off model training and data collection. Take a screenshot of each setting for [AI_SHOWCASE.md](AI_SHOWCASE.md).

2. **Install the JetBrains tools.** Install JetBrains Toolbox from jetbrains.com/toolbox-app, sign in with your JetBrains account, then install PyCharm, WebStorm and DataGrip from it. IntelliJ IDEA Ultimate with the Python and Database plugins also works. Install JetBrains Air as well.

3. **Connect Claude Code in JetBrains Air.** Open the `scrubless` folder in Air, start a Claude Code agent session and sign in to your Anthropic account yourself. Use it for any follow-up change you want to show in the video, and take screenshots of the agent sessions as you go (step 8).

4. **PyCharm: pipeline.** Open the `scrubless` folder (the repo root, so the shared `.idea/runConfigurations` load).
   1. In a terminal, run `cd pipeline && uv sync`. Then set the project interpreter to `pipeline/.venv/bin/python` (Settings, Python Interpreter, Add Interpreter, Existing).
   2. Run `Pipeline: tests` from the run configuration menu. The shell configurations need the bundled Shell Script plugin and `uv` on the PATH that PyCharm sees; if PyCharm can't find `uv`, start PyCharm from a terminal or add uv's folder to the PATH in the run configuration.
   3. If the data is not built on this machine yet, run `Pipeline: ingest` (about 8 minutes the first time) and then `Pipeline: export`.

5. **WebStorm: app.** Open the same `scrubless` folder, run `npm install` in `web/`, then run `Web: dev` and open the printed URL. `Web: test` runs Vitest.

6. **DataGrip: explore the DuckDB file.**
   1. Open the `scrubless` folder as a project so it picks up the shared data source `scrubless.duckdb` (`.derived/scrubless.duckdb`).
   2. Download the DuckDB driver when DataGrip asks. The file was written by duckdb 2.0.1: if the driver can't open it, update the driver in the data source's Drivers tab.
   3. Open `sql/checks.sql` and run each query. Query 1 (the integrity gate) should return no rows.
   4. Disconnect before you re-run ingest or export. DuckDB allows one writer, and ingest deletes and rebuilds the file.

7. **Record the demo video.** Follow the demo path in [ARCHITECTURE.md](ARCHITECTURE.md): the scout board opens on Lotus defense against a Cloud9 GC opponent with the top row selected. Then press Play, draw around a site entrance on the map, press Play again and turn on onion skin with O. Finish with the Self-scout switch. Show the k of n, the interval strip and the league tick each time: Stage 1 needs a visual insight with its sample size.

8. **Capture the JetBrains and Air evidence** and paste it into the TODO markers in [AI_SHOWCASE.md](AI_SHOWCASE.md):
   1. Air: the agent sessions view, and one agent session working on this repo.
   2. PyCharm: a `Pipeline: ingest` or `Pipeline: export` run with its printed summary.
   3. DataGrip: the `scrubless.duckdb` data source tree and a result from `sql/checks.sql`.
   4. WebStorm: the `Web: test` run passing.
   5. The AI training settings from step 1.

9. **Decide whether to host the judge build.** The license lets you show the project to judges and include only small excerpts of the data in your submission.
   - No hosting: show the app in the video, and judges run it locally against their own copy of the data. Nothing derived from the data leaves your machine.
   - Host the excerpt: run `cd pipeline && uv run python export.py --judge`, then `cd ../web && npm run build`, and upload `web/dist/` (about 3 MB of featured-team Lotus games) to a static host you choose, ideally with access limited to judges. Run `uv run python export.py` afterwards to restore the full local data. In the excerpt each Cloud9 GC opponent has only one map, so opponent rows grade thin or fair there: open the hosted demo on Self-scout or on NRG (a Cloud9 opponent) for fuller samples.
   - A build made after a full export contains no data, so it can't leak the corpus. Still, never upload `.derived/` or `web/public/data/`.

10. **Commit and push yourself.** Nothing is committed yet. Stage files by name (not `git add -A`), check `git diff --cached --name-only`, and run the `git ls-files` check from the README before every push.

11. **Submit before Jan 12, 2027, 11:00 PT:** repo link, video, the AI-Powered Workflow write-up (AI_SHOWCASE.md with its TODOs filled in) and, if you chose to host it, the judge build URL.
