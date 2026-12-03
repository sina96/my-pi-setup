# simply-whimsical

`/whimsy` controls Pi's playful working messages. A separate pool sets the tone on the first turn; follow-ups draw from the full collection without immediate repeats.

Adapted from Armin Ronacher's Apache-2.0 [`whimsical.ts`](https://raw.githubusercontent.com/mitsuhiko/agent-stuff/refs/heads/main/extensions/whimsical.ts).

Follow-up messages also include original short verbs and longer phrases for
1990s nostalgia, board games, astronauts, absurdity, coffee, AI, noir,
gaming, Gen-Z, gym bro, hustle culture, food, chemistry, LinkedIn-speak,
Marvel, Lord of the Rings, mathematics, medieval knights, retro gaming,
NASA/space, and vibe checks.

```text
/whimsy          Toggle for the current session branch
/whimsy on       Enable
/whimsy off      Disable
/whimsy status   Show current state
```

The choice is stored in the Pi session and follows session branches. It does not
change global settings. The normal Pi working message is restored after each
turn and immediately when disabled.

## Try without installing

```bash
pi -e ./extensions/whimsical
```

## Install independently

```bash
pi install ./extensions/whimsical
```

Remove it with:

```bash
pi remove ./extensions/whimsical
```

Do not combine it with another extension that owns `setWorkingMessage`; the last
extension to update that shared UI slot wins.
