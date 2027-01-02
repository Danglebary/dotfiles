# dotfiles

My software development environment, as a [home-manager](https://github.com/nix-community/home-manager) module that every machine I develop on imports: a home server whose NixOS configuration lives elsewhere, a laptop, and work machines whose own home-manager configuration adds this on top.

## What the module installs

- The coding-agent tools: `claude-code`, `herdr`, `gh`, `jq`, `bats`, [`excerpt`](https://github.com/Danglebary/excerpt), [`splice`](https://github.com/Danglebary/splice), and [`meter`](https://github.com/Danglebary/meter), whose `meter statusline` the base layer's status line runs. The base layer enables both tools' Claude Code plugins: excerpt's skill teaches agents to read code by item, and splice's hook runs the `splice` binary on every Bash call.
- This repository's own Claude Code plugin, `dotfiles`, offered by the marketplace at [`.claude-plugin/marketplace.json`](.claude-plugin/marketplace.json) and enabled by the personal settings, which a machine turns on as [Using it](#using-it) shows. Its mod replaces the steer in Claude Code's auto-mode reminder, the paragraph sending the model to `cat`, `sed`, and short scripts for reading and editing files, with a direction to use the tools the user's own instructions name. Claude Code installs it from this repository on GitHub with `autoUpdate` on, so it follows `main` rather than a consumer's lock of this flake.
- My Claude Code configuration, built from [`claude/`](claude/): the guide as one rules file per topic under `~/.claude/rules/dotfiles/`, with the machine's own text already in it, any topic the machine has sessions read only when they need it under `~/.claude/on-demand/`, and `~/.claude/settings.json`, which `compose-home` merges from the base's settings and the machine's on every activation. Everything else in `~/.claude` stays Claude Code's own. [`claude/README.md`](claude/README.md) covers what the module writes and how a machine changes it.

The packages come from this flake's own `nixpkgs`, pinned by `flake.lock`. A consumer that wants one package set makes it follow its own input.

## The shell

`shellHome.enable = true;` has home-manager write the machine's shell startup files. It is off by default. The settings live in [`shell/home.nix`](shell/home.nix), for bash and zsh alike: a command history of 10,000 lines that saves a command repeated in a row once, the aliases `l`, `ll`, and a colored `ls`, and direnv with nix-direnv. It configures bash on Linux and zsh on macOS, and a machine whose user runs the other shell sets `programs.bash.enable` and `programs.zsh.enable` itself.

home-manager stops an activation that would replace a file it did not write, so a machine holding shell startup files of its own, such as `~/.bashrc` or `~/.zshrc`, moves them aside before turning this on. Every value here is a default: a machine's own value for the same home-manager option wins. A machine's own aliases go through `home.shellAliases`, where they join these three or replace one by name.

## Using it

Add the flake as an input and import the module into a user's home-manager configuration. As a NixOS module:

```nix
inputs.dotfiles = {
  url = "github:Danglebary/dotfiles";
  inputs.nixpkgs.follows = "nixpkgs-unstable";
  inputs.home-manager.follows = "home-manager";
};

home-manager.users.me = {
  imports = [ dotfiles.homeManagerModules.default ];
  home.stateVersion = "26.05";
};
```

A configuration that builds `~/.claude` itself imports `dotfiles.homeManagerModules.pluginTools` instead, which installs the binary of every plugin the base layer enables and the status line's meter, and nothing else; the base layer's `settings.json` still enables the plugins, and `nix flake check` fails on an enabled plugin with no binary in that module.

A machine's own Claude Code settings go through `claudeHome.overlay.settings`. Every module's definitions merge into the one overlay fragment, which `compose-home` merges over the base layer:

```nix
claudeHome.overlay.settings = {
  extraKnownMarketplaces.my-plugins.source = {
    source = "directory";
    path = "/home/me/projects/my-plugins";
  };
  enabledPlugins."my-plugin@my-plugins" = true;
};
```

A personal machine sets `claudeHome.personal.enable = true;`, which adds the personal overlay: this repository's `dotfiles` plugin, auto-mode environment and allow entries describing a machine I own alone, and permission rules letting every session read its on-demand topics. Its guide text replaces the base Comments topic with one that keeps every why out of the source and sends it where the repository keeps its reasons, or else to the commit message, replaces the base Cleanup reach topic with one putting a whole codebase's upkeep in an agent's scope in my own repositories, adds a Rust rules file on the comments Rust admits, adds an Errors topic line on which errors say how to fix the problem, adds Git topic lines keeping a new repository private until I make it public and keeping every private repository out of what my other repositories hold, and has sessions read the Evals, External APIs, and Observability topics only when they need them. It also turns the merge gate below off. A machine under an employer's managed policy leaves it off: the `dotfiles` plugin's mod rewrites Claude Code's auto-mode reminder, and such a policy can refuse that rewrite. What holds on one machine alone, such as an auto-mode environment entry describing that host, stays in that machine's own `claudeHome.overlay.settings`, whose lists join the personal overlay's. Those auto-mode lists leave out `"$defaults"`, which the personal overlay's already carry, and the module refuses a second.

A machine's own guide text goes through `claudeHome.overlay.guide`, by topic name, which matches `[a-z0-9-]+`: an entry for a topic the base layer carries is added to that topic's file and carries no heading of its own, and any other entry becomes a topic of its own and opens with one. Text for the Git topic goes through `claudeHome.overlay.guide.git`, where it joins the merge rule below. A machine's own rules files go through `claudeHome.overlay.rules`, by path without the `.md` extension, each segment matching `[a-z0-9-]+`: each entry is written to `~/.claude/rules/dotfiles/overlay/<path>.md`. Nothing reads guide text or rules from `~/.claude/overlay/`, so the module refuses a `home.file` entry that writes them there, and one that covers `~/.claude/rules/dotfiles`.

Merging waits on my go-ahead wherever `claudeHome.mergeApproval.enable` is on: the overlay carries the rule in its Git topic and a `permissions.ask` entry for `gh pr merge`. It is on by default, and off by default on a machine that sets `claudeHome.personal.enable = true;`. A machine where it is off carries neither, and a personal machine that wants the gate sets `claudeHome.mergeApproval.enable = true;`.

home-manager refuses to replace a file it did not create, at a machine's first activation and at every later one. Where `~/.claude/base`, `~/.claude/bin`, `~/.claude/overlay/settings.json`, `~/.claude/rules/dotfiles`, or, on a machine with on-demand topics, `~/.claude/on-demand` already stands and home-manager did not create it, move it aside before activating a configuration that writes it.

## Updating

`nix flake update` moves every input. The base layer names a model and each model needs a minimum `claude-code` release, so a model change in `claude/base/settings.json` lands with a `nixpkgs` that carries that release; a consumer that makes `nixpkgs` follow its own input moves that input alongside this one.

A tool released from its own repository reaches the lock by pull request. `.github/workflows/update-input.yml` looks once a day for the newest release of `excerpt`, `splice`, and `meter`, and opens a pull request moving an input to the commit its release tags where the lock holds another and no branch `update-<input>-<version>` exists. `workflow_dispatch` asks for the same look by hand. The workflow pushes and opens the pull request with the `DOTFILES_TOKEN` secret, a token with Contents and Pull requests write here, so that CI runs on it.

Where the base layer installs the tool's plugin from a marketplace of the input's name, the same pull request moves that marketplace's `ref` to the release's tag, `v<version>`, and Claude Code, with the marketplace's `autoUpdate` on, fetches the plugin at that tag. `nix flake check` fails while a plugin's `ref` names any tag but its pinned binary's release, so the skills and hooks a plugin ships always describe the binary installed beside them.

## Adding a tool

A tool joins after its first release, in one pull request, because the daily look fails for a tool that has no release. The tool's repository is public by then, since nothing here gives that look, or a machine that builds this flake, a token for a private one.

1. Add the tool as an input to `flake.nix`, and lock it at the commit its release tags.
2. Add it to `plugin-tools.nix`, which installs its binary.
3. Add it to the list of inputs in `.github/workflows/update-input.yml`, through which every later release arrives, and to the tools this file names.
4. Where it has a Claude Code plugin, add the marketplace and the plugin to `claude/base/settings.json`, with the release's tag, such as `v0.1.0`, as the marketplace's `ref`, and to the check in `flake.nix` that lists both.

## Checks

```sh
nix flake check
```

It builds the module's whole activation package, every tool included, runs the `claude/tests` bats suite, runs the `shell/tests` one in real bash and zsh sessions, and checks the formatting. `nix fmt -- *.nix` formats.

It also runs Claude Code's own validation over the marketplace and the plugin, with warnings failing it. The plugin's mod tests run outside it, through Claude Code's test command:

```sh
claude plugin test claude/plugin
```

A change under `claude/plugin/` raises the `version` in its `plugin.json`: an installed copy updates when that version moves.

CI runs it on every pull request and every push to `main`, on x86_64 Linux.

## License

Licensed under the [MIT No Attribution license](LICENSE), so any part of it can be copied into another project without carrying a copyright notice.
