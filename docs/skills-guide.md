# Installing skills in Pi

Keep skills in the repository when they ship with the setup. Install personal or optional skills globally. The [README](../README.md#what-i-recommend-installing-globally) lists what I recommend adding separately.

## Global and project skills

| Scope | Location |
| --- | --- |
| Pi user profile | `~/.pi/agent/skills/<name>/SKILL.md` (use the active agent directory for a custom profile) |
| Shared across compatible agents | `~/.agents/skills/<name>/SKILL.md` |
| Project | `.pi/skills/<name>/SKILL.md` or `.agents/skills/<name>/SKILL.md` |
| Installed Pi package | The skill paths in the package manifest |

Restart Pi or run `/reload`, then try `/skill:<name>` in a session. Add a description that says what the skill does and when the agent should reach for it. To keep it manual-only, set `disable-model-invocation: true`.

For example, install `handoff` and `writing-for-agents` in sibling folders under your global skills directory. If you want the same setup as mine, add a step to `handoff/SKILL.md` that reads `../writing-for-agents/SKILL.md` before drafting. Keep `handoff` manual-only and call it as `/skill:handoff <next session's focus>`.

## Duplicate names or missing skills

Pi keeps the first discovered skill with a given name and reports a collision. Check the paths in the warning. Keep one copy if you don't need the duplicate. For a missing skill, check the installed path, `SKILL.md` frontmatter, ignore rules (`.gitignore`, `.ignore`, or `.fdignore`), and project trust before reinstalling.

To add a bundled skill, create `skills/<name>/SKILL.md`, start Pi with the package loaded, and verify that `/skill:<name>` resolves to the new file.

See [Pi's skill guide](https://docs.pi.dev/latest/skills) and [package docs](https://docs.pi.dev/latest/packages).
