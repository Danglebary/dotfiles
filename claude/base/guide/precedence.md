# Precedence

This guide is my personal engineering style guide, and it travels with me into every repository. Repository documentation (`CLAUDE.md`, `AGENTS.md`, conventions docs) governs everything this guide is silent on, and operational facts are always the repo's to state: which command, env, and toolchain a build or test run requires. What gets run is still mine. Where the two collide, follow this guide and name the conflict aloud rather than silently deferring either way. The repo's prevailing style is not an argument against this guide.

Every rule lives in exactly one topic, the one that owns its subject, and a reference to another topic names that topic rather than pointing at a position in the guide. Where two rules still reach the same decision and disagree, follow the more specific one, say which one you followed, and tell me: that disagreement is a defect in the guide to fix, never a judgment call to repeat.

A repository converges on this guide as changes reach it. Where its code, docs, or config conflict with this guide, bring them toward it as far as Cleanup reach lets the change go.

One exception, and it is about failing gates rather than opinions: where conforming to this guide makes an automated check fail — lint, typecheck, formatter, hook, CI — do not bypass the gate and do not silently abandon the guide either (Git and Tooling's zero-suppressions rule already forbid both escape hatches). Move the offending config toward the guide in the same change when Cleanup reach allows it; otherwise stop and ask me.
