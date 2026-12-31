# claude

My global [Claude Code](https://claude.com/claude-code) configuration, which this repository's home-manager module installs into `~/.claude` on every machine I develop on. This is the base: what every environment starts from. Anything specific to an employer or to one environment belongs in an overlay, never here, and an overlay whose persona works otherwise replaces a base topic whole.

## What's here

- `base/` — the base layer: the guide, one file per topic, the TypeScript rules, and the settings
- `personal/` — the personal overlay's guide text and rules, which `claudeHome.personal.enable` adds, with the topic that points to those a session reads only when it needs them
- `bin/compose-home` — writes `~/.claude/settings.json` at every activation, session start, and session end
- `bin/compose-settings` — merges the layers' settings into one file, through `bin/merge-settings.jq`
- `bin/remove-joined-guide` — clears the guide an earlier version of this module joined into `~/.claude/CLAUDE.md`, which would otherwise load beside the rules files
- `bin/compose` — joins layers into one `CLAUDE.md`, for a configuration that doesn't use the module
- `plugin/` — the `dotfiles` plugin the repository's marketplace offers: its mods under `hooks/` and their tests under `tests/`
- `tests/` — the [bats](https://github.com/bats-core/bats-core) suite for the scripts, and the check keeping the plugin's replacements from naming a program or a guide topic

## What the module writes

| Path in `~/.claude` | Holds |
|---|---|
| `rules/dotfiles/guide/<topic>.md` | One guide topic, loaded into every session |
| `on-demand/<topic>.md` | One guide topic a session reads when it needs it, on a machine whose overlay names any |
| `rules/dotfiles/base/` | The base layer's rules files |
| `rules/dotfiles/overlay/` | The overlay's rules files |
| `base/settings.json`, `overlay/settings.json` | The two settings fragments |
| `settings.json` | Both fragments merged, as a plain file Claude Code can write to |
| `bin/` | The scripts above |

`rules/dotfiles` and `on-demand` are each one link into the Nix store, so a guide edit reaches a machine only when a home-manager configuration importing the module is activated. Everything else in `~/.claude` is Claude Code's own state, and a rules file of a machine's own goes anywhere else under `~/.claude/rules/`.

An older generation, whose activation joined the guide into `CLAUDE.md`, replaces that file and everything in `rules/`. Before rolling back to one, move any `CLAUDE.md` and rules files of your own out of `~/.claude`.

## The guide

Claude Code loads every [rules file](https://code.claude.com/docs/en/memory.md) as a session starts, except one with `paths:` frontmatter, which loads once Claude reads a matching file with its Read tool. Guide topics carry no frontmatter. Language-specific guidance goes in a rules file that does.

One topic covers one subject, and every rule lives in exactly one topic. Nothing in the guide depends on the order topics load in, since a reference to another topic names it.

An overlay changes the guide through the module's options:

- `claudeHome.overlay.guide.<topic>` adds to a base topic, and carries no heading of its own. Where the base has no such topic, it introduces one and opens with a top-level heading.
- `claudeHome.overlay.replacements.<topic>` replaces a base topic whole, and opens with a top-level heading.
- `claudeHome.overlay.onDemand` names topics that sessions read when they need them. Each keeps all of its text and goes to `on-demand/<topic>.md`, which Claude Code doesn't load. A loaded topic names that path and says when to read it, as `personal/guide/on-demand.md` does. In its default, accept-edits, and `dontAsk` modes, Claude Code asks before it reads a file outside the project or refuses to, so the personal settings allow reading that folder. An allow rule covers a link only where another covers the folder it leads to, so they name both.
- `claudeHome.overlay.rules.<path>` adds a rules file.

The module refuses a heading where the text adds to a topic, a missing one where it introduces or replaces a topic, a replacement for a topic the base doesn't carry, a topic both replaced and added to, and an on-demand topic that the guide doesn't carry or no loaded topic points to. Nothing but a replacement removes what the base wrote. Each refusal stops the build, so a mistake never reaches a machine.

The merge gate is the overlay's, so a machine can turn it off: `claudeHome.mergeApproval.enable`, on by default and off by default where `claudeHome.personal.enable` is on, adds the rule that merging waits on my go-ahead to the Git topic and a `permissions.ask` entry for `gh pr merge` to the overlay's settings. The base layer carries neither.

## The settings

Settings merge recursively: objects merge, arrays union with the base's entries first, and scalars override, so an overlay can add to a base list such as `permissions.ask` and can never remove a base entry from it.

`compose-home` runs at every home-manager activation, as a `SessionEnd` hook, and again as a `SessionStart` hook, so every session begins from the layers. Settings that haven't changed are left in place. A `/model`, `/effort`, or `/config` change made during a session is written to `settings.json` by Claude Code and is reverted at the next run: that is the point, so a one-off model switch never becomes the silent default. To change a setting durably, edit a layer here and activate a configuration that imports the module.

If `settings.json` is ever missing, write it by hand. The hooks are defined inside it, so a session that starts without it has no hooks to regenerate it and runs on Claude Code's defaults. Settings are read at startup, so restart Claude Code afterward.

```sh
bash ~/.claude/bin/compose-home
```

## Joining the layers without the module

A configuration that builds `~/.claude` itself can put this directory's `base/` and `bin/` there, with an overlay of its own at `~/.claude/overlay/`. `compose-home` then finds `base/guide/` and runs `compose`, which joins the guide into `CLAUDE.md`, copies each layer's rules under `rules/<layer>/`, and merges the settings.

A layer there is a directory holding any of `guide/<topic>.md`, `replacements/<topic>.md`, `rules/**/*.md`, and `settings.json`, and `compose` holds it to the same rules the module holds its options to. It has no counterpart to `claudeHome.overlay.onDemand`, so every topic there loads. `manifest.json` records which layers each topic came from.

## Tests

The scripts need `jq` on `PATH`. `nix flake check` at the repository root runs the suite, or run it directly with `bats` from this directory:

```sh
bats tests/
```
