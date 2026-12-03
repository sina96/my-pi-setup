# pi-fff

[`@ff-labs/pi-fff`](https://pi.dev/packages/@ff-labs/pi-fff) is a published Pi package from [dmtrKovalenko/fff](https://github.com/dmtrKovalenko/fff). It indexes files and content in Rust, ranks results by recency and frequency, and supports Git-aware ranking, cursor pagination, multi-pattern grep, and optional `@` completion.

## Try without installing

Default tools plus FFF-backed `@` autocomplete:

```bash
pi -e npm:@ff-labs/pi-fff
```

Tools only, preserving Pi's default `@` autocomplete:

```bash
pi -e npm:@ff-labs/pi-fff --fff-mode tools-only
```

To try it alongside this repository's simpler `fd`/`rg`/`fzf` extension:

```bash
pi \
  -e npm:@ff-labs/pi-fff \
  -e ./extensions/simply-file-search \
  --fff-mode tools-only
```

## Install

```bash
pi install npm:@ff-labs/pi-fff
```

Project-local:

```bash
pi install -l npm:@ff-labs/pi-fff
```

Remove it with:

```bash
pi remove npm:@ff-labs/pi-fff
```

## Modes

- `tools-and-ui` (default): adds `fffind`, `ffgrep`, and `fff-multi-grep`, and
  replaces `@` autocomplete.
- `tools-only`: adds the tools but leaves default autocomplete alone.
- `override`: replaces built-in `find` and `grep`; avoid this mode while comparing
  fallback behavior with `simply-file-search`.

## Security and state

Pi packages execute with your user permissions. Review the upstream source before
installing. Upstream states that the extension runs locally with no shell execution,
network calls, telemetry, or credential handling; optional search state is stored
under `~/.pi/agent/fff/`.
