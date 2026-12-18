# Movie Agent Instructions

Guidelines for coding agents working on this repository.

## No Backward Compatibility

Shading follows its owner's current idea of the ideal editor, so compatibility is not kept:

- Only the latest editor is built and deployed. There are no archived engine versions, version releases or engine switching.
- Old `.shade` files, saved opcodes, menu names and plugin APIs may stop working when a change needs it. Do not add migrations, legacy aliases or fallbacks for old data unless the user asks for them, and remove existing compatibility code when it gets in the way.
- `SHADING_PROJECT_VERSION` in `scratch-vm/src/lib/project-format.js` only marks a file as `.shade`; do not bump it per feature.

## Block Execution Must Not Add Delay

- New or modified Movie command blocks must return immediately and must not return a `Promise` to the Scratch VM.
- Start required asynchronous work with `MovieAssetManager.runWithoutWaiting` so the script stays in the current VM tick.
- Do not add waits, timers, artificial yields, or promise-wait behavior to blocks unless the user explicitly requests blocking semantics.
- Rendering and material blocks must be safe to run inside loops without exposing intermediate frames or causing visible flicker.
- In particular, sequences such as `erase all` → `render wall` (or another Movie render block) → `stamp` must finish without a VM yield between those blocks.
- Creation blocks used declaratively in a render loop, such as `add material`, must be idempotent and must not reset an existing resource every iteration.
- Cache decoded asynchronous assets separately from scene/material state so clearing and reapplying them in the same tick does not flash a fallback value.
- Add a regression test that asserts each new asynchronous command primitive returns `undefined`.
- `event_renderframe` is a custom hat without a command primitive. Compiled render-frame scripts may execute their full body synchronously from `runtime.startHats('event_renderframe')`; do not assume that starting the hat creates a VM yield.
- Do not implement automatic `erase all` by calling `pen_clear` from the timeline `BEFORE_EXECUTE` or `AFTER_EXECUTE` hooks. That clears the pen layer outside the render-frame transaction, so a slow Movie render can expose a blank intermediate frame or add apparent delay. A frame reset must be part of the same atomic render transaction and must be tested in both compiled and interpreter execution paths.
- Do not use a global `renderer.draw` suppression guard as a workaround for render-frame timing. Preserve the existing renderer scheduling and fix the block boundary that exposes the intermediate state.

Existing blocks with deliberately documented atomic behavior are compatibility exceptions. Do not introduce new exceptions without explicit user approval.

## Plugins

- Effects and other specialised features are plugins in the separate `shading-plugins` repository (one zippable folder per plugin), loaded through `src/lib/plugins/`. Do not add effect-specific code, shaders or assets back into the core; extend the plugin API instead. See `docs/PLUGINS.md`.
- The block rules above apply to plugin blocks. Plugin tests load the official plugins from `../shading-plugins` (or `SHADING_PLUGINS_DIR`).
- The legacy Looks opcodes and `penfx_menu_shader_penfx_builtins_*` menu names exist only for old projects; they may be renamed or removed (see [No Backward Compatibility](#no-backward-compatibility)).

## Code Map

`scratch-vm/`, `scratch-render/` and `scratch-blocks/` are part of this repository: change them in place. Their own `test/` folders come from upstream and do not run here; every test of Shading is in `test/unit`.

| To change | Look in |
| --- | --- |
| Which blocks the palette shows | `src/lib/make-toolbox-xml.js` |
| An Objects block | opcode, text and inputs: `scratch-vm/src/lib/object-block-definitions.js`; behavior: `scratch-vm/src/lib/object-blocks.js`; look and media picker: `src/lib/object-blocks-ui.js`, `src/lib/object-media-picker.js` |
| A block added to a built-in category | look: `src/lib/movie-block-definitions.js`; behavior: `scratch-vm/src/lib/movie-asset-manager-primitives.js` |
| Drawing, timeline, media, models, export | `scratch-vm/src/lib/movie-asset-manager.js`. One class whose methods are split by topic over `movie-asset-manager-*.js`; every field it holds is listed with its initial value in `movie-asset-manager-state.js` |
| Mixing the exported sound | `scratch-vm/src/lib/movie-audio-mix.js` (pure functions) |
| 3D rendering | `scratch-render/src/model-runtime.js` |
| Groups, blending and shader effects | `scratch-render/src/pen-fx/` (GPU); `scratch-vm/src/lib/pen-fx/` (blocks and shader packages) |
| Simulations | `scratch-vm/src/lib/simulation-blocks.js`, `scratch-vm/src/lib/simulation/` |
| The plugin system | `src/lib/plugins/`; blocks that plugins add: `scratch-vm/src/lib/block-contributions.js` |
| Timeline panel | `src/components/timeline/` |
| `.shade` files | `scratch-vm/src/lib/project-format.js`, `scratch-vm/src/lib/movie-asset-manager-serialization.js` |

`docs/SHADING_SPECIFICATION.md` describes the behavior feature by feature and lists the source file of each. Update it together with the behavior.

### Checks

| Command | Notes |
| --- | --- |
| `npm run test:lint` | Covers the whole repository except `test/` and upstream folders. |
| `npm run test:unit` | Without a `shading-plugins` checkout in `../shading-plugins` (or `SHADING_PLUGINS_DIR`) the tests that need plugins are left out and their number is printed. |
| `npx jest test/unit/util/movie-asset-manager` | One area while working. |
| `npm run build` | With Java installed it also regenerates tracked files in `scratch-blocks/`; do not commit those with unrelated work. |

Unit tests use stubs for WebGL and scratch-blocks, so open the editor (`npm start`) after changing drawing, blocks or layout.

## Core workflow
1. Before editing, read the relevant documentation and inspect the repository, current branch, `git status`, and recent commits.
2. Break the requested work into small, independently verifiable milestones. Prefer milestones that leave the repository in a working state.
3. Implement one milestone at a time. Keep changes focused and avoid unrelated refactoring.
4. At each milestone, run the relevant checks (format, lint, typecheck, tests, build, or a targeted manual check). Fix failures caused by the changes before committing.
5. Review `git diff` and `git status`. Stage **only files related to that milestone**, then create a commit with a descriptive message.
6. Continue to the next milestone and repeat.
7. Report the changes, checks performed, commit hashes, and any remaining issues.

## Branches
- Commit directly to `develop`. Do not create new branches (feature, fix or any other), even when the default branch is checked out.
- Do not open pull requests unless the user explicitly asks for one; work lands on `develop` as plain commits.

## When to commit
Commit at a natural boundary, such as:
- Completing a coherent feature or subfeature.
- Finishing a bug fix with regression coverage.
- Adding or updating a discrete module, API, or UI component.
- Completing a migration or configuration change that can be verified independently.
- Finishing a documentation update associated with a completed change.

**Do not** commit after every file edit or arbitrary number of lines. **Do not** postpone all commits until the end of a multi-stage task. For long tasks, seek several meaningful checkpoints.

## Commit quality rules
- Each commit should represent one understandable logical change.
- Prefer a clean, testable state at every commit; do not knowingly commit broken code unless the task explicitly requires an intermediate nonworking state and that state is clearly identified.
- Use concise commit messages in the format `type(scope): summary` where useful. Typical types: `feat`, `fix`, `refactor`, `test`, `docs`, `build`, `chore`.
- Keep commits easy to review and revert independently.
- Never include secrets, credentials, local environment files, build artifacts, or unrelated changes.
- Do not amend, squash, rebase, reset, or overwrite existing commits unless explicitly instructed.
- Never push to a remote or create a release unless explicitly requested.

## Handling existing changes
- Treat pre-existing uncommitted changes as user-owned. Do not discard, rewrite, or accidentally commit them.
- If the working tree is dirty, isolate and stage only the agent's own modifications (use selective staging when needed).
- Avoid destructive Git commands such as `git reset --hard`, `git clean -fd`, and force-push.
- If safe separation of changes is impossible, explain the blocker instead of creating a mixed commit.

## Verification and exceptions
- Run the most relevant available verification before each commit; do not claim checks passed unless they actually ran successfully.
- If a check cannot run due to missing tooling or external dependencies, document the limitation and run whatever local checks are feasible.
- If a milestone cannot be safely committed, leave its changes uncommitted, explain why, and continue only when doing so is safe.
- Follow any repository-specific instructions and user requirements that are more specific than this file.

## Final report
Provide a concise summary including:
- Completed milestones and corresponding commit hashes/messages.
- Tests/builds/checks executed and their results.
- Uncommitted changes (if any), blockers, and recommended next steps.
