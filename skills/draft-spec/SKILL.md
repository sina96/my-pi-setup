---
name: draft-spec
description: Draft a local spec for planned work. Suggest it before implementation when a change spans components, changes a contract, or needs agreement on scope, rollout, or acceptance criteria.
---

# Draft a spec

Adapted from Matt Pocock's MIT-licensed [`to-spec`](https://github.com/mattpocock/skills/blob/1f8d61cb8488f474a657391d7d7bdb78a36642d7/skills/engineering/to-spec/SKILL.md). This skill writes a local draft, not an issue.

1. **Synthesize.** Use the conversation, approved plan if any, and relevant project docs and code. Use the project's terms and respect its architecture decisions. Distinguish decisions from proposals. If unresolved trade-offs could change the design, mark them open and offer a grilling session. When the user asks to be grilled, load the available `grilling` skill (the manual entry point is `/skill:grill-me`). Keep the interview separate from drafting.
2. **Draft.** Describe the problem and solution from the user's perspective. Cover observable behavior and failure cases with checkable acceptance criteria. Prefer existing test entry points at the highest practical level that exercises the behavior. Use these sections; omit empty optional sections:
   - **Problem and outcome** — who needs what and why.
   - **Behavior and acceptance** — scenarios, expected results, and how to tell the work is done.
   - **Implementation decisions** — interfaces, constraints, and choices that matter. Link existing decisions instead of restating them.
   - **Validation and rollout** — test entry points, migration, and rollback as applicable.
   - **Out of scope** and **Open decisions** — boundaries and what still needs agreement.
3. **Save only when authorized.** If the skill was suggested, wait for the user to accept. In read-only PLAN or review mode, draft in chat and ask the user to leave that mode before saving. For a local draft, work from the Git root and choose `docs/_drafts/<short-topic>.md` unless the project or user specifies another draft location. If the directory is missing, ask before creating it, even if the user requested a spec. Check that the resolved destination stays inside the repository and does not already exist. Verify the proposed path is ignored (`git check-ignore -- <path>`); if it isn't, ask before adding a scoped ignore rule and verify again before writing. If approval is declined or the path can't be verified, keep the draft in chat.
4. **Report or promote.** Give the draft path and flag unresolved decisions. Promote a draft only when the user asks: confirm the destination if the repo doesn't make it clear. Verify the new path resolves under `docs/`, isn't ignored, and won't overwrite a file. Move the draft, fix any relative links, and confirm Git sees the new path. Do not stage, commit, or publish the spec.
