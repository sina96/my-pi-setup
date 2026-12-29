# minimal-statusline

The footer shows the project, Git state, model, thinking, context, session usage, and whether Codemode is enabled. It may run `java -version` at session start for Maven or Gradle projects without a declared JVM version; otherwise it reads Pi's data without starting subprocesses.

Use `/statusline limits` for reset times. The footer shows **remaining** subscription
percentages when Codex or Claude supplies explicit windows. Balanced mode adds
countdowns when space permits. Green means above 50%, yellow 20–50%, red below 20%.
No polling or storage: readings expire after 15 minutes, on reset or model change.
Ordinary token/request rate limits are not subscription windows. Some transports
omit headers and stream events, in which case nothing is displayed.

At 150,000 context tokens the footer suggests `/new for next spec`. This is a
reminder only: it never changes sessions or compaction settings.

## Layouts

**Balanced** (default):

```text
 my-pi-setup on  add-model-thinking-etc via  v22.20.0     openai-codex → GPT-5.6 Terra ◆ medium  codemode⚡  0% ↑0/↓272k $0.000
```

**Minimal**:

```text
 my-pi-setup  add-model-thinking-etc     GPT-5.6 Terra ◆ medium  codemode:off  0% $0.000
```

The footer reads model and thinking state directly from Pi. `/thinking` and
Shift+Tab update the displayed level immediately; it supports `off`,
`minimal`, `low`, `medium`, `high`, `xhigh`, and `max`.

The folder glyph requires a Nerd Font, like the existing Git/runtime icons.
`codemode⚡` means the codemode tool is active (`on` or `only` presentation);
`codemode:off` means it is not active. The indicator reads the live loadout on
every redraw, including MCP activation and session tool changes. It does not
enable codemode or claim that scripts are restricted to read-only actions.

## Controls

```text
/statusline balanced
/statusline minimal
```

Run `/statusline` without an argument to choose interactively. The selection
is stored in `~/.pi/agent/minimal-statusline.json`.

## Data and performance

- Project name and Node runtime version are local process metadata. Balanced
  mode also recognizes Node projects using npm, pnpm, Yarn, or Bun lockfiles.
- It displays project-declared Go (`go.mod`), Java/Kotlin (`.java-version`,
  asdf, Maven, or Gradle), Rust (toolchain/Cargo), and Python/uv
  (`.python-version`, asdf, `pyproject.toml`, or `uv.lock`) versions when
  available. For Maven and Gradle projects without a declared JVM version, it
  runs `java -version` once at session start as a fallback.
- Pi provides the watched Git branch, active model, thinking level, and context
  usage through its public extension API.
- Costs and token totals cover assistant messages, nested model tool results,
  compactions, and branch summaries, matching Pi's native-footer accounting.
- The render path only formats in-memory data; it performs no filesystem,
  Git, or shell work.

At narrow terminal widths, the left project/Git side truncates before the
right-side model, thinking, context, and cost indicators.
