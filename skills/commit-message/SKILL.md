---
name: commit-message
description: Propose a short Git commit message for the current diff. Use when the user asks for a commit message or subject.
---

# Propose a commit message

1. Run `git status --short`. If anything is staged, inspect `git diff --cached --stat` and `git diff --cached` and summarize only the staged changes. Otherwise inspect `git diff --stat` and `git diff` for tracked working-tree changes; mention that they aren't staged. If the user asks to include untracked files, or if those are the only changes, inspect the relevant files and call out that they aren't tracked yet. If there's no relevant change, say so instead of guessing.
2. Follow explicit repo rules. If the convention is unclear, check `git log -8 --format=%s` for a consistent prefix, scope, or capitalization. Don't invent a convention from one commit.
3. Return one imperative subject, preferably 50 characters or fewer and usually no more than 72. Name the main effect with exact technical terms. Cut filler, vague verbs like “update” when a more specific verb fits, and redundant words. Add a short body only when the user asks or a breaking change or migration needs explanation. If unrelated staged work would make the subject misleading, suggest splitting it in one sentence below the subject.

Examples: `Use Rex for side conversations` · `fix(search): pick the newest Luna model`

Propose the message only. Leave the index, working tree, and history unchanged.
