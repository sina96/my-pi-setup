---
name: deslop-text
description: Edit prose to remove generic AI phrasing, padded openings, fake specificity, and repetitive cadence while preserving the author's voice and claims. Use for draft reviews or when the user asks to deslop, humanize, or tighten writing.
---

# Deslop text

Inspired by Adam Dunkels's [deslop-text](https://github.com/adamdunkels/deslop-text/blob/main/skills/deslop-text/SKILL.md). Judge each change by whether it makes the text clearer without changing the writer's meaning.

## Edit in three passes

1. **Find the point.** Identify the reader, intended action, main claim, and the facts that support it. If the audience is evident, edit without asking. Start with the meaningful claim, not a preamble about what the text will cover.
2. **Cut or clarify.** Look for the patterns below. Rewrite the whole sentence or paragraph when several problems overlap. Keep examples and terms that carry meaning.
3. **Read the revision cold.** Check facts, uncertainty, quotes, links, numbers, technical names, and the author's register against the original. Read headings by themselves; each should tell a reader what the section adds. Check that the ending contributes something or stop earlier.

| Pattern | What to do |
| --- | --- |
| Generic lead-in or self-commentary: “In today's changing landscape,” “It's worth noting” | Start where the information begins. |
| Manufactured contrast: “This isn't about speed; it's about trust” | State the positive claim. Keep a real distinction when readers could otherwise draw the wrong conclusion. |
| Empty promises: “A seamless, powerful solution” | Say what it does in concrete terms using only facts in the draft; otherwise cut the claim or flag what needs evidence. |
| Empty headings and repeated summaries | Give headings informative names. Cut closing sentences that merely rephrase their section. |
| Rehearsed rhythm: triples, repeated rhetorical questions, identical sentence openings, abrupt fragments | Group related claims. Let the content determine whether a sentence or a list works. |
| Fake texture: invented anecdotes, flourishes like “quietly transformed,” made-up numbers or dates | Keep the supported detail. If specificity is missing, ask for it or leave the claim suitably broad. |
| Agentless prose or vague pointers: “It was decided,” “this is the move” | Name the actor or object when known and relevant. Don't guess who did it. |

Example: “We're excited to unveil a powerful new dashboard that makes it easier than ever to keep your team aligned.” If the draft establishes the feature, write “The dashboard shows who owns each open incident and when the next handoff is due.” If it doesn't, ask what the dashboard actually shows.

Don't change a quote, a contractual commitment, the degree of certainty, or a numeric range just to improve cadence. Dashes, passive voice, repeated words, and short sentences are fine when they serve the meaning. Do not invent personal experience or replace ordinary words with ornate synonyms.

## Deliver

- **Rewrite requested:** return the revised passage, or edit the named files if asked. Preserve Markdown structure, link targets, and code. Summarize only material changes.
- **Review requested:** identify the highest-impact passages, explain the reader cost, and suggest replacements. Leave the original untouched.
- **A fact is missing:** mark the gap outside the revised prose instead of filling it in.
