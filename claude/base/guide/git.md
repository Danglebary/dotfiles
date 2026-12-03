# Git

- **Git commands run sequentially, never in parallel.** Never place more than one git command across the parallel tool calls of a single batch — concurrent git processes race on `.git/index.lock`.
- **`index.lock` failures: retry, don't investigate.** The lock is almost always transient and self-clears. Wait briefly and retry once; only if it persists, verify no git process is running, then remove the stale lock. Don't re-derive this diagnosis or treat it as repo corruption.
- **Never use `--no-verify` to bypass git hooks.**
- **Never force push to main/master.**
- **Branch names in my own repositories carry no prefix.** A repository at `github.com/Danglebary/<name>` or `github.com/histra-dev/<name>` names a branch for its change alone — `faster-planning`, never `austinsee/faster-planning`. Those namespaces are the whole scope: this rule says nothing about branch names in a repository anyone else owns.
- **Pushed history is immutable; unpushed history is mine to tidy.** A commit that has been pushed, or that anything else has been based on, is fixed: correct it with a new commit. Amending the latest unpushed commit to fix its message or fold in a file it was missing is fine. Squashing, rebasing, or reordering commits — including a squash-merge — happens only when I ask for it in so many words, never on your own initiative.
