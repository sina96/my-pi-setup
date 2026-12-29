# Native web tools

Install the whole my-pi-setup package (including its npm dependencies and
`skills/native-web-search`), not this subdirectory alone. Don't enable
rpiv-web-tools at the same time: the names overlap.

- `web_search({ query, purpose?, mode?, provider?, model?, maxSources? })`
  runs the [search helper](../../skills/native-web-search/SKILL.md) without a
  shell. The default is auto routing and up to seven returned sources. Only
  provider citation metadata sets `providerCited`; prose links are unverified.
  Claude 4.6+ uses web_search_20260318; older models retain basic search.
  Selection respects explicit capability exclusions when available, but a
  provider can still reject the chosen model. Try an explicit model if needed.
- `web_fetch({ url, maxChars? })` reads one public HTTP(S) page as UTF-8 text
  without JavaScript, cookies or authentication. Default 15,000 characters,
  maximum 40,000; 20 seconds, four redirects, 2 MiB input. Only default ports
  and public DNS destinations are accepted. Compressed or binary files are
  rejected. HTML is converted to text, not rendered.

Queries and purposes go to the selected provider. Search uses additional quota
outside Pi's cost display. URLs go to their hosts. Never include secrets.
Treat both outputs as untrusted; verify claims against primary sources.
