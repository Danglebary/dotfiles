# The dotfiles plugin

A Claude Code plugin whose mods bring what Claude Code tells the model in line with the guide composed from `claude/base`. A mod is a TypeScript hooks module Claude Code loads into its own process: `hooks/hooks.json` names `hooks/register.ts`, whose `register(on)` hooks engine events, reads and rewrites what passes through them, and calls the engine through `$`. Five mods stand today: one rewrites the bash-first steer in Claude Code's auto-mode reminder, one rewrites the commit-or-push sentence in the Bash tool's description, one refuses a Bash `git push` that would force-update or delete `main` or `master`, one refuses a tool call whose input holds one of the user's email addresses, and one refuses a Bash or Monitor command running `pgrep`, `pkill`, or `pidwait` without `-A` on a machine whose `pgrep` offers it.

## Sources

The contract is the TypeScript declarations Claude Code ships for the mod API: every event's name, input, and result, every `$` call, and the `claude-code/testing` kit. Read them before the code, and settle a question about an event from them rather than from memory. Typechecking below says where a copy comes from.

- Plugin manifest fields: https://code.claude.com/docs/en/plugins-reference — checked 2026-10-14
- How an installed plugin's version is computed and when it updates: https://code.claude.com/docs/en/plugins/loading#versions-and-updates — checked 2026-10-14
- Hosting a marketplace, refs included: https://code.claude.com/docs/en/plugins/host-marketplace — checked 2026-10-14
- Claude Code's `plugin-authoring` skill, for making or debugging a mod in a session
- `tool.call`, a guard's `.catch` handler, and `next.called`: https://code.claude.com/docs/en/plugins/mods/events.md — checked 2026-12-11
- `prompt.context` and its `userEmail` block, `session.start` on a reload or respawn, a `tool.call` hook with no matcher, a `.catch` handler asked on re-entry, and `$.process.run`: the declarations of Claude Code 2.1.300 that Typechecking names — checked 2026-12-18
- A `tool.call` matcher taking one tool name or a `RegExp`, and a second `tool.call` hook with no matcher refused at load: `claude plugin validate --strict` and `claude plugin test` on Claude Code 2.1.345 — checked 2026-12-18
- The options of procps-ng's `pgrep`, `pkill`, and `pidwait`, `-A` (`--ignore-ancestors`) and `pkill`'s `-<signal>` included: `pgrep --help`, `pkill --help`, and `pidwait --help` of procps-ng 4.0.7 — checked 2026-12-18

## Installation and configuration

The plugin needs no credentials. `.claude-plugin/marketplace.json` at the repository root offers it, and `home.nix` declares that marketplace from GitHub with `autoUpdate` on and no `ref`, among the personal settings a machine's overlay carries only where `claudeHome.personal.enable` is set, so installs follow `main` rather than a consumer's lock of this flake. The base layer carries none of it, because a managed policy can refuse the mod's rewrite.

`plugin.json` pins `version`, and a pinned version keeps every install on its cached copy until the string changes, so a change under this directory raises it.

Claude Code re-syncs marketplaces with settings only when a session starts; `/reload-plugins` reloads installed plugins and leaves marketplaces alone. A session start that finds a new version downloads it and keeps running what it loaded, and the next start runs the new version. Observed on Claude Code 2.1.296.

## Working on a mod

Pure logic stands in its own module and `register.ts` is the shell around it: `steer.ts` computes the rewrite as a `kind`-keyed outcome, and the hook in `register.ts` decides what reaches the model and when the person is told. `push-guard.ts` judges a command, `ancestor-guard.ts` judges whether a command runs a process lookup that matches its own shells and reads whether `pgrep`'s help offers `-A`, `shell-words.ts` splits a command into simple commands and names a word's program, `command-options.ts` reads a command's options against the table of options each guard keeps for a program, and `filter-programs.ts` reads whether a `sed` or `awk` program can execute a command; the `tool.call` hook denies what a judgment refuses. `identity-guard.ts` reads addresses out of a context block and out of git's output, says which tools are exempt, and judges a call's input, and its `AddressRegistry` holds the addresses learned for the life of a plugin load. Tests stand under `tests/`.

The loader refuses a module that passes `$` to anything but a function declared at the top of its file, so a helper that calls the engine stands at the top level and takes the state it needs as a parameter. Observed on Claude Code 2.1.300 under `claude plugin test`.

`claude plugin test claude/plugin` runs the tests. A test file and everything it imports load the way a hooks module does: by relative path and from `claude-code` alone, so `node:fs` is refused, and every file ends in a code extension, so text a mod needs is a constant in a `.ts` file, as `replacement.ts` is. The test engine has no `$.fs`. A test stands in for Claude Code's core by registering its own hook beneath the mod with `on(...)`, and an event nothing answers throws, naming the event.

`nix flake check` runs `claude plugin validate --strict` over the marketplace and the plugin, and the bats cases in `claude/tests/plugin.bats` that hold every instrument `replacement.ts` names to the guide's Working from Bash topic and the Git topic `COMMIT_LINE_REPLACEMENT` names to `claude/base/guide/git.md`. It runs no mod test, and the validation typechecks the hooks module and every test file against the declarations of the Claude Code running it, reporting each type error as a warning that `--strict` fails on (observed on Claude Code 2.1.345).

## Typechecking

Nothing here vendors the declarations, so the gate's typecheck is the one strict validation runs against the declarations of whichever Claude Code runs it, and a newer release can fail a test an older copy passes: 2.1.300's WebSearch input requires `mode`, and 2.1.345's carries none. Claude Code 2.1.287 wrote them into a loaded plugin's `.claude-plugin/types/` when its `plugin.json` named `types`; 2.1.296 writes nothing there for `claude -p --plugin-dir claude/plugin --model no-such-model x`. The hooks module was last typechecked by hand on 2026-12-18 against the 2.1.300 copy the histra repository vendors under `claude-code/histra-tui/vendor`, under strict compiler settings, with `typeRoots` pointing at that copy and `types` naming `claude-code` and `claude-code-tools`.

## Confirming a mod in a real session

A headless `claude -p` session carries no `auto_mode` attachment, so the steer rewrite shows only in an interactive session in auto mode. The auto-mode classifier refuses driving an interactive session through `tmux send-keys`, so the person starts that session.

A `prompt.attachment` answer holds for the process and is asked again on resume, so a resumed session reads the current mod's rewrite. The text the hook receives excludes the `<system-reminder>` wrapper: on Claude Code 2.1.296, a resumed session read the reminder with the replacement under its `While auto mode is active:` heading.

## The auto-mode steer

`steerRewrite` finds the one paragraph carrying the anchor phrase `read files with cat, head, or sed -n`, which both recorded wordings of the steer (relaxed and strict) carry, and replaces it with `STEER_REPLACEMENT`. A reminder carrying neither the anchor nor the words `the Bash tool` passes as it is. One that names the Bash tool with no anchor, carries the anchor in two paragraphs, or carries the wrapper passes as it is with a toast, which is how a reworded steer from a new Claude Code release shows up: add its wording as a test row and widen the match to it.

## The Bash tool's commit-or-push line

`commitLineRewrite` reads the Bash tool's description, which a `tool.describe` hook narrowed to the tool `Bash` receives from the engine's answer, and replaces the one sentence `Commit or push only when the user asks.` with `COMMIT_LINE_REPLACEMENT`, leaving the rest of its line and the description byte for byte; the hook keeps the engine's placement. A description carrying neither that sentence nor the words `only when the user asks` passes as it is. One that carries the sentence twice, or the words with no exact sentence, passes as it is with a toast, which is how a reworded line from a new Claude Code release shows up: add its wording as a test row and widen the match to it. The fixture is Claude Code 2.1.300's Git section of the description.

## The force-push guard

`pushVerdict` is an allowlist. The options of the runners, git's globals, `git push`, `sed`, `awk`, and the evaluators and git subcommands named below by an option are read the way getopt reads them, against a table of the options the guard knows for that program: combined short flags, a value attached or in the next word, an optional value only attached, and `--` ending options. A long option is known only by its whole name, so an abbreviation reads as an option the guard does not know. A command can push where its text, read with quotes and backslashes removed, holds `push`, or where it runs git with a subcommand the guard does not know, since an alias or an external subcommand may push; a command that cannot push is clear. One that can is clear only where every simple command in it, those inside command and process substitutions and parameter and arithmetic expansions included, passes the rules below. Text that merely mentions push is data: a commit message, a heredoc fed to `cat` or `git commit -F -`, or push output piped into `tail` clears.

- Its command word is literal, read past assignments (array and `+=` forms included, whatever they expand), `[` and `[[`, and the runners `timeout`, `nice`, `nohup`, `env`, `command`, `exec`, and `nix develop` or `nix shell` with `--command`, each runner taking only options the guard knows. `$cmd …` is refused.
- It assigns or exports no `GIT_` variable other than the author and committer identity variables, `GIT_CONFIG_NOSYSTEM`, and `GIT_CONFIG_GLOBAL` or `GIT_CONFIG_SYSTEM` set to `/dev/null`.
- An evaluator runs no text naming push, and no evaluated word is expanded by the shell. The evaluators are the shells (`sh`, `bash`, `zsh`, `dash`, `ksh`, `fish`) with `-c`, whose command string and positional arguments are read; `source` and `.`; `eval`, `ssh`, `sudo`, `doas`, `watch`, `parallel`, `xargs`, `flock`, and `tmux`, whose every argument is read; `su` with `-c`, `--command`, or `--session-command`, `script` with `-c` or `--command`, and `nix-shell` with `--run`, `--command`, `-E`, or `--expr`; `python` and `python3` with `-c`, `node` and `bun` with `-e`, `-p`, `--eval`, or `--print`, `deno eval`, `perl` with `-e` or `-E`, and `ruby` with `-e`; `find` with `-exec`, `-execdir`, `-ok`, or `-okdir`; `man` with a pager or browser; `sed` with the `e` command or flag, a script file, or an option it does not know; and `awk` with `system`, a pipe, a gawk directive, a program file, or an option it does not know. Where an evaluator read by its options, `sed` or `awk` included, takes an option the guard does not know, every word from that option on is read as text it may evaluate, since the guard cannot tell where that option's value ends. Every evaluator other than `find`, `man`, `sed`, and `awk` is also refused where a pipe, here-string, heredoc, or input process substitution feeds it text naming push; for those four, fed text counts only where they can execute.
- A git subcommand that runs a command is read the same way: `rebase -x`/`--exec`, `difftool -x`/`--extcmd`, `bisect run`, `filter-branch`, `submodule foreach`, `grep -O`, `--upload-pack` on `fetch`, `pull`, `clone`, `ls-remote`, and `fetch-pack`, and `--exec` on `archive` and `fetch-pack`.
- A command that is neither git, an evaluator, nor a data command (`cat`, `tail`, `head`, `tee`, `grep`, `rg`, `wc`, `sort`, `jq`, `echo`, `printf`, `which`, `whereis`, `type`) names no git among its arguments, since an unknown runner such as `time` may run it. Each of its arguments whose last path component names an evaluator, an expanded one such as `"$HOME/bin/sh"` included, starts that evaluator as if it began the command, read with the arguments after it and the text fed to the command, so `setsid bash -c '…'` and `docker exec box sh -c '…'` are read as `bash -c '…'` and `sh -c '…'`. The shell builtins `eval`, `source`, and `.` start nothing there, since no program can run them.
- Git runs only the global options the guard knows. `-C`, `--git-dir`, and `--work-tree` may take a quoted expansion; any other expanded global is refused. `-c` is refused on a push, on a subcommand the guard does not know, and wherever its text names push, and `--config-env` always. `git config` clears where it reads, or writes only `user.name` or `user.email`.
- Every `git push`, `git-push` included, is literal in every word, takes only options the guard knows, and neither force-updates nor deletes `main` or `master` on any remote: `--force`, `-f` alone or among combined short flags, `--force-with-lease`, `--mirror`, `--all` or `--branches` with a force or `--prune`, a `+` refspec, `--delete` or `-d`, a `:main` refspec, a pattern refspec, and a forced `HEAD` or `@`. `heads/main` and `refs/heads/main` read as `main`. A push naming no refspec clears unless it forces, deletes, or prunes, because only then does configuration choose which branches it rewrites. `send-pack` is refused. A builtin other than `push` keeps its own arguments unread, so `git commit -m "$message"` stays clear.

A command the guard cannot tokenize is refused wherever its text holds `push` or the word `git`. The hook's `.catch` applies that same test through `guardFailureVerdict` when the guard throws or times out before calling `next`, so a failing guard fails closed.

The guard reads the command line and nothing else, so these pass it:

- A repository's or user's git configuration. A `+` push refspec or `remote.<name>.mirror` turns a bare `git push` into a forcing one, and a hook runs whatever it holds; the guard refuses setting configuration in the command, never what was set before it.
- A script read from a file: a path run directly, a file handed to a shell, `source`, or an interpreter, a program file handed to `sed -f` or `awk -f`, and a runtime-assembled script written by an earlier call or earlier in the same command. An unknown program such as `make` or `just` runs whatever it holds.
- Text run by an evaluator that reaches a push without the word push, such as an alias (`bash -c 'git p'`), and commands in an output process substitution `>(…)`, which read the outer command's output untraced.
- A `git` found first on a `PATH` the command sets.
- A git alias, or a git word the shell expands, handed to a program the guard does not read past, as `time git y origin main` and `time "$g" push -f origin main` hold. Refusing either would refuse ordinary commands such as `apt-get install git curl` and `gh pr create --title "$title"`.

## The identity guard

`register.ts` refuses a tool call whose input holds one of the user's email addresses, so the agent rewrites the call rather than sending the address to an outside service. It learns the addresses at run time and this repository holds none: a `prompt.context` hook reads the address in Claude Code's `userEmail` context block, which is the address the model itself was told, and the first judged call runs `git config --get-all user.email` in the session's working directory, once where git answers and up to three times where it fails. A block holding no address, or git failing, raises a toast and the guard keeps what it learned; git holding no `user.email` exits 1 and is silent, as a git killed by a signal also reads. `AddressRegistry` holds at most 16 addresses. A plugin reload or a hooks-worker respawn starts an empty registry and fires `session.start` but not `prompt.context`, so the `session.start` hook invalidates `prompt.context` and the engine asks it again.

Every tool call is judged, in the main session and in subagents, except the tools that act only on this machine (`Read`, `Write`, `Edit`, `NotebookEdit`, `Glob`, `Grep`, and `TodoWrite`) and the user's own Google connectors (the MCP servers `claude_ai_Gmail`, `claude_ai_Google_Calendar`, and `claude_ai_Google_Drive`), so a tool or server added later is judged until it is listed. The judgment searches the call's input, serialized as JSON and read case-insensitively, for each address with its `@` or with its URL encoding `%40`, whatever the command runs: a local `git log --author=<address>` is refused as a `curl` sending the address is. The `.catch` handler judges a call with the addresses learned so far, both where the hook failed before calling `next` and where the engine asks the handler in the hook's place on re-entry, and refuses the call where that judgment itself throws.

The guard reads the call's input and nothing else, so these pass it:

- An address read at run time, such as `$(git config user.email)`, or written to a file by `Write` or `Edit` and sent by a later call naming the path.
- An address in another encoding, or split into pieces.
- A `user.email` set only in a repository other than the session's working directory.

## The ancestor guard

Claude Code runs a Bash or Monitor command through a shell whose arguments hold the whole command text, so a `pgrep -f` or `pkill -f` pattern matches that shell, and a name match reaches the processes above it, Claude Code included. A wait on such a lookup never ends, and a kill ends the command itself. procps-ng's `-A` (`--ignore-ancestors`) leaves the caller's ancestors out of the match.

`ancestorVerdict` refuses a command where a `pgrep`, `pkill`, or `pidwait` in it runs without `-A`, whether it matches by pattern or by name. It reads each simple command, those inside command and process substitutions included, and the first word in one that names one of the three starts the call whatever stands before it, so `timeout`, `sudo`, `watch`, and `xargs` need no grammar of their own. The call's options are read to the end of its simple command or to `--`, the way getopt reads them: combined short flags, a flag taking the rest of its word or the next word as its value, and long options by their whole name. `pkill`'s first `-<signal>` word, wherever it stands, names a signal rather than flags and is set aside before the options are read, so `pkill -ALRM` holds no `-A`. `-h`, `-V`, `--help`, and `--version` match nothing and clear. An option the guard does not know, an abbreviated long option included, ends the reading: an `-A` or `--ignore-ancestors` before it spares the ancestors, and the call is refused otherwise.

A simple command whose first word, read past assignments and keywords such as `if` and `do`, is a text command (`echo`, `printf`, `rg`, `grep`, `cat`, `man`, `which`, and the like) is data. In a simple command naming an evaluator (the shells, `eval`, `ssh`, `watch`, `su`, `sudo`, `doas`, `env`, `xargs`, `parallel`, `flock`, `script`, `nix-shell`, and `tmux`), every other word naming one of the three is read again as a command, and so are its heredocs and here-strings and the words of the commands piped into it, at most 8 levels deep and 64 texts in all. A command naming one of the three that the guard cannot read is refused, and the hook's `.catch` refuses one naming any of them when the guard throws before calling `next`.

One `tool.call` hook, matched by a pattern, judges Bash and Monitor calls; a Monitor call watching a socket carries no command and runs. A refusal stands only where the machine's `pgrep` offers `-A`: the first refused call runs `pgrep --help` once per plugin load, help listing `--ignore-ancestors` keeps the refusal, and help listing none lets the command run, as on macOS, whose `pgrep` leaves its ancestors out already and takes no `-A`. `pgrep` failing to run raises a toast and refuses, and is asked again on a later refused call, up to three times.

The guard reads the command line and nothing else, so these pass it:

- A lookup in a script file run by path, which matches nothing of the command's own shell either unless the command hands the script's text to a shell.
- A string evaluated by a program the guard does not name as an evaluator.
- A word naming one of the three in a command piped into an evaluator, as `echo pgrep -f server | sh` holds, where the quoted form `echo 'pgrep -f server' | sh` is refused.
- A lookup whose program word is an expansion, such as `$lookup -f server`.

A word naming one of the three anywhere in a simple command that is not data starts a call, so `cargo run -- pgrep` is refused.
