# The dotfiles plugin

A Claude Code plugin whose mods bring what Claude Code tells the model in line with the guide composed from `claude/base`. A mod is a TypeScript hooks module Claude Code loads into its own process: `hooks/hooks.json` names `hooks/register.ts`, whose `register(on)` hooks engine events, reads and rewrites what passes through them, and calls the engine through `$`. Three mods stand today: one rewrites the bash-first steer in Claude Code's auto-mode reminder, one rewrites the commit-or-push sentence in the Bash tool's description, and one refuses a Bash `git push` that would force-update or delete `main` or `master`.

## Sources

The contract is the TypeScript declarations Claude Code ships for the mod API: every event's name, input, and result, every `$` call, and the `claude-code/testing` kit. Read them before the code, and settle a question about an event from them rather than from memory. Typechecking below says where a copy comes from.

- Plugin manifest fields: https://code.claude.com/docs/en/plugins-reference — checked 2026-10-14
- How an installed plugin's version is computed and when it updates: https://code.claude.com/docs/en/plugins/loading#versions-and-updates — checked 2026-10-14
- Hosting a marketplace, refs included: https://code.claude.com/docs/en/plugins/host-marketplace — checked 2026-10-14
- Claude Code's `plugin-authoring` skill, for making or debugging a mod in a session
- `tool.call`, a guard's `.catch` handler, and `next.called`: https://code.claude.com/docs/en/plugins/mods/events.md — checked 2026-12-11

## Installation and configuration

The plugin needs no credentials. `.claude-plugin/marketplace.json` at the repository root offers it, and `home.nix` declares that marketplace from GitHub with `autoUpdate` on and no `ref`, among the personal settings a machine's overlay carries only where `claudeHome.personal.enable` is set, so installs follow `main` rather than a consumer's lock of this flake. The base layer carries none of it, because a managed policy can refuse the mod's rewrite.

`plugin.json` pins `version`, and a pinned version keeps every install on its cached copy until the string changes, so a change under this directory raises it.

Claude Code re-syncs marketplaces with settings only when a session starts; `/reload-plugins` reloads installed plugins and leaves marketplaces alone. A session start that finds a new version downloads it and keeps running what it loaded, and the next start runs the new version. Observed on Claude Code 2.1.296.

## Working on a mod

Pure logic stands in its own module and `register.ts` is the shell around it: `steer.ts` computes the rewrite as a `kind`-keyed outcome, and the hook in `register.ts` decides what reaches the model and when the person is told. `push-guard.ts` judges a command and `shell-words.ts` splits it into simple commands, and the `tool.call` hook denies what a judgment refuses. Tests stand under `tests/`.

`claude plugin test claude/plugin` runs the tests. A test file and everything it imports load the way a hooks module does: by relative path and from `claude-code` alone, so `node:fs` is refused, and every file ends in a code extension, so text a mod needs is a constant in a `.ts` file, as `replacement.ts` is. The test engine has no `$.fs`. A test stands in for Claude Code's core by registering its own hook beneath the mod with `on(...)`, and an event nothing answers throws, naming the event.

`nix flake check` runs `claude plugin validate --strict` over the marketplace and the plugin, and the bats cases in `claude/tests/plugin.bats` that hold every instrument `replacement.ts` names to the guide's Working from Bash topic and the Git topic `COMMIT_LINE_REPLACEMENT` names to `claude/base/guide/git.md`. It runs neither the mod tests nor a typecheck.

## Typechecking

Nothing here vendors the declarations, so no gate typechecks the mod. Claude Code 2.1.287 wrote them into a loaded plugin's `.claude-plugin/types/` when its `plugin.json` named `types`; 2.1.296 writes nothing there for `claude -p --plugin-dir claude/plugin --model no-such-model x`. The mod was last typechecked against the 2.1.300 copy the histra repository vendors under `claude-code/histra-tui/vendor`, under strict compiler settings, with `typeRoots` pointing at that copy and `types` naming `claude-code` and `claude-code-tools`.

## Confirming a mod in a real session

A headless `claude -p` session carries no `auto_mode` attachment, so the steer rewrite shows only in an interactive session in auto mode. The auto-mode classifier refuses driving an interactive session through `tmux send-keys`, so the person starts that session.

A `prompt.attachment` answer holds for the process and is asked again on resume, so a resumed session reads the current mod's rewrite. The text the hook receives excludes the `<system-reminder>` wrapper: on Claude Code 2.1.296, a resumed session read the reminder with the replacement under its `While auto mode is active:` heading.

## The auto-mode steer

`steerRewrite` finds the one paragraph carrying the anchor phrase `read files with cat, head, or sed -n`, which both recorded wordings of the steer (relaxed and strict) carry, and replaces it with `STEER_REPLACEMENT`. A reminder carrying neither the anchor nor the words `the Bash tool` passes as it is. One that names the Bash tool with no anchor, carries the anchor in two paragraphs, or carries the wrapper passes as it is with a toast, which is how a reworded steer from a new Claude Code release shows up: add its wording as a test row and widen the match to it.

## The Bash tool's commit-or-push line

`commitLineRewrite` reads the Bash tool's description, which a `tool.describe` hook narrowed to the tool `Bash` receives from the engine's answer, and replaces the one sentence `Commit or push only when the user asks.` with `COMMIT_LINE_REPLACEMENT`, leaving the rest of its line and the description byte for byte; the hook keeps the engine's placement. A description carrying neither that sentence nor the words `only when the user asks` passes as it is. One that carries the sentence twice, or the words with no exact sentence, passes as it is with a toast, which is how a reworded line from a new Claude Code release shows up: add its wording as a test row and widen the match to it. The fixture is Claude Code 2.1.300's Git section of the description.

## The force-push guard

`pushVerdict` is an allowlist. A command can push where its text, read with quotes and backslashes removed, holds `push`, or where it runs git with a subcommand outside the git builtins other than `push` and `send-pack`, since an alias or an external subcommand may push; a command that cannot push is clear. One that can is clear only where all of the following hold. It names no `GIT_` variable. Each simple command in it, those inside command substitutions included, reads in literal words up to its command word, past assignments and the runners `timeout`, `nice`, `nohup`, `env`, `command`, and `nix develop` or `nix shell` with `--command`, each runner taking only options the guard knows. No command word is an interpreter (`sh`, `bash`, `zsh`, `dash`, `ksh`, `fish`, `eval`, `exec`, `source`, `.`, `ssh`, `sudo`, `doas`, `xargs`, `find`, `watch`, `parallel`), none is fed text holding `push` by a pipe, a here-string, or a heredoc, and a command other than git names no git among its arguments. Git runs under no `-c` or `--config-env` and only the global options the guard knows, and `git config` stands nowhere in the command. Every `git push`, `git-push` included, is literal in every word, takes only options the guard knows, names its remote and at least one refspec, and neither force-updates nor deletes `main` or `master` on any remote: `--force`, `-f` alone or among combined short flags, `--force-with-lease`, `--mirror`, `--all` or `--branches` with a force or `--prune`, a `+` refspec, `--delete` or `-d`, a `:main` refspec, a pattern refspec, and a forced `HEAD` or `@`. `heads/main` and `refs/heads/main` read as `main`. A builtin other than `push` keeps its own arguments unread, so `git commit -m "$message"` stays clear.

A command the guard cannot tokenize is refused wherever its text holds `push` or the word `git`. The hook's `.catch` applies that same test through `guardFailureVerdict` when the guard throws or times out before calling `next`, so a failing guard fails closed.
