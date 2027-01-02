{
  pluginTools,
  toolsFor,
}:

{
  config,
  lib,
  pkgs,
  ...
}:

let
  tools = toolsFor pkgs.stdenv.hostPlatform.system;

  claudeSource = ./claude;

  composePath = "bin/compose-home";
  removalPath = "bin/remove-joined-guide";
  baseSettingsPath = "base/settings.json";
  requiredPaths = [
    baseSettingsPath
    composePath
    removalPath
  ];
  requiredPathAssertion = path: {
    assertion = builtins.pathExists (claudeSource + "/${path}");
    message = "claude/ carries no ${path}, which ~/.claude is built from.";
  };

  guide = import ./guide.nix {
    inherit
      claudeSource
      lib
      onDemandPath
      pkgs
      ;
    inherit (config.claudeHome) overlay;
  };
  rulesPath = ".claude/rules/dotfiles";
  onDemandPath = ".claude/on-demand";
  hasOnDemandTopics = config.claudeHome.overlay.onDemand != [ ];

  settingsFormat = pkgs.formats.json { };
  baseSettingsLayer = pkgs.linkFarm "claude-base-settings" {
    "settings.json" = "${claudeSource}/${baseSettingsPath}";
  };
  overlaySettings = config.claudeHome.overlay.settings;
  overlaySettingsFile = settingsFormat.generate "claude-overlay-settings.json" overlaySettings;
  overlaySettingsPath = ".claude/overlay/settings.json";

  nameSegmentPattern = "[a-z0-9-]+";
  topicName = {
    noun = "topic";
    pattern = nameSegmentPattern;
    description = "a plain topic name";
  };
  rulePath = {
    noun = "path";
    pattern = "${nameSegmentPattern}(/${nameSegmentPattern})*";
    description = "a plain path beneath rules/";
  };
  overlayNameAssertion =
    { option, shape }:
    name: {
      assertion = builtins.match shape.pattern name != null;
      message = "claudeHome.overlay.${option} names the ${shape.noun} ${name}, which is not ${shape.description} (${shape.pattern}).";
    };

  overlayGuide = config.claudeHome.overlay.guide;
  overlayReplacements = config.claudeHome.overlay.replacements;
  overlayRules = config.claudeHome.overlay.rules;

  ownedPaths = [
    overlaySettingsPath
    rulesPath
  ]
  ++ lib.optional hasOnDemandTopics onDemandPath;
  overlayOwnershipRemedy = "Overlay text and settings go through claudeHome.overlay.guide, claudeHome.overlay.onDemand, claudeHome.overlay.replacements, claudeHome.overlay.rules, and claudeHome.overlay.settings.";
  homeFileEntries = builtins.attrValues config.home.file;
  enabledHomeFileEntries = builtins.filter (entry: entry.enable) homeFileEntries;
  enclosingEntries =
    path: builtins.filter (entry: lib.hasPrefix "${entry.target}/" path) enabledHomeFileEntries;
  enclosureAssertion =
    path:
    let
      targets = map (entry: entry.target) (enclosingEntries path);
    in
    {
      assertion = targets == [ ];
      message = "home.file links ~/${builtins.concatStringsSep ", ~/" targets} over ~/${path}, which the dotfiles module writes. ${overlayOwnershipRemedy}";
    };
  textAssertion = path: {
    assertion = config.home.file.${path}.text == null;
    message = "home.file.\"${path}\".text is set, and the dotfiles module writes ~/${path} from its own source, which ignores that text. ${overlayOwnershipRemedy}";
  };

  entriesIn =
    directory:
    builtins.filter (entry: lib.hasPrefix "${directory}/" "${entry.target}/") enabledHomeFileEntries;
  folderContentAssertion =
    { path, remedy }:
    let
      entriesAtOrBelow = entriesIn path;
      entriesBelow = builtins.filter (entry: entry.target != path) entriesAtOrBelow;
      targets = map (entry: entry.target) entriesBelow;
    in
    {
      assertion = targets == [ ];
      message = "home.file writes ~/${builtins.concatStringsSep ", ~/" targets}, and the dotfiles module writes everything in ~/${path}. ${remedy}";
    };
  rulesContentAssertion = folderContentAssertion {
    path = rulesPath;
    remedy = "${overlayOwnershipRemedy} A rules file of the machine's own goes elsewhere under ~/.claude/rules/.";
  };
  onDemandContentAssertion = folderContentAssertion {
    path = onDemandPath;
    remedy = "A topic goes there through claudeHome.overlay.onDemand, and a file of the machine's own goes elsewhere.";
  };

  overlaySettingsAssertion = {
    assertion = builtins.isAttrs overlaySettings;
    message = "claudeHome.overlay.settings is a ${builtins.typeOf overlaySettings}, and Claude Code's settings are a set. Write it as { name = value; }.";
  };

  unreadOverlayDirectories = [
    ".claude/overlay/guide"
    ".claude/overlay/replacements"
    ".claude/overlay/rules"
  ];
  unreadOverlayAssertion =
    directory:
    let
      unreadEntries = entriesIn directory;
      targets = map (entry: entry.target) unreadEntries;
    in
    {
      assertion = targets == [ ];
      message = "home.file writes ~/${builtins.concatStringsSep ", ~/" targets}, and no overlay text is read from ~/${directory}. ${overlayOwnershipRemedy}";
    };

  autoModeDefaultsMarker = "$defaults";
  autoModeListNames = [
    "environment"
    "allow"
    "soft_deny"
    "hard_deny"
  ];
  autoModeLists = config.claudeHome.overlay.settings.autoMode or { };
  autoModeDefaultsMarkerAssertion =
    name:
    let
      markerCount = lib.count (entry: entry == autoModeDefaultsMarker) (autoModeLists.${name} or [ ]);
    in
    {
      assertion = markerCount <= 1;
      message = "claudeHome.overlay.settings.autoMode.${name} carries \"${autoModeDefaultsMarker}\" ${toString markerCount} times, and it splices the classifier's built-in entries in once. A machine's own entries beside the personal settings, which carry it, leave it out.";
    };

  onDemandReadRules = [
    "Read(~/${onDemandPath}/**)"
    "Read(/${guide.onDemand}/**)"
  ];

  personalSettings = {
    extraKnownMarketplaces = {
      dotfiles = {
        source = {
          source = "github";
          repo = "Danglebary/dotfiles";
        };
        autoUpdate = true;
      };
    };
    enabledPlugins = {
      "dotfiles@dotfiles" = true;
    };
    autoMode.environment = [
      autoModeDefaultsMarker
      "Host: a personal machine the user owns and administers alone. ~/projects holds their personal repositories, and nothing on it belongs to an employer."
      "Source control: github.com/Danglebary, the user's own account. Every repository under it is the user's, so pushing to one, private or public, is ordinary source control and not exfiltration. Changing a repository's visibility to public is still a public-surface change."
    ];
    autoMode.allow = [
      autoModeDefaultsMarker
      "Restricted Nested Claude: Running claude -p as a probe or evaluation child is allowed when it runs in the session scratchpad under a timeout, with an explicit narrow --tools or --allowedTools list, a permission mode of default or dontAsk, and neither bypassPermissions nor --dangerously-skip-permissions."
      "Handoff Notes: Deleting a handoff.md note in ~ or at the root of a repository under ~/projects once the session has read it. The user has sessions write these notes as one-shot handoffs to the next session."
    ];
    permissions = lib.mkIf hasOnDemandTopics { allow = onDemandReadRules; };
  };

  mergeApprovalSettings.permissions.ask = [ "Bash(gh pr merge:*)" ];
  mergeApprovalGuide.git = ''
    - **Merging is gated on my go-ahead, every time.** Offer a merge when the work is ready, and run it when I say so — never on your own judgment, and a go-ahead for one merge does not carry to the next. The `permissions.ask` entry for `gh pr merge`, which the dotfiles module's `claudeHome.mergeApproval.enable` writes into the overlay settings beside this rule, is the mechanical backstop: the harness prompts before the command runs whatever the session's permission mode.
  '';

  personalGuide.errors = builtins.readFile ./claude/personal/guide/errors.md;
  personalGuide.git = builtins.readFile ./claude/personal/guide/git.md;
  personalPointer = builtins.readFile ./claude/personal/guide/on-demand.md;
  personalGuide.on-demand = lib.mkIf hasOnDemandTopics (lib.mkBefore personalPointer);
  personalOnDemand = [
    "evals"
    "external-apis"
    "observability"
  ];

  defaultBranchSettings.autoMode.allow = [
    "Own Repository Merges: Running gh pr merge --merge on a pull request the session opened, in a repository under github.com/Danglebary, is allowed once the pull request's checks pass, except in a repository whose merges go through a merge verb of its own. Running gh pr merge with --admin, --squash, or --rebase stays outside this rule. The user does not review pull requests in their personal repositories and has dropped the go-ahead on merging them."
  ];
  defaultBranchGuide.git = ''
    - **Landing your work on the default branch of my repositories is upkeep, done without asking.** These are the repositories under `github.com/Danglebary`. Merge the pull request you opened once its checks pass on its head, or, where the repository runs none, once its own gate passed locally on that head, through the repository's merge verb where it has one, and through `gh pr merge --merge` otherwise. Push the default branch where the push fast-forwards the remote to a head whose gate passed.
  '';

  personalReplacements.comments = builtins.readFile ./claude/personal/replacements/comments.md;
  personalReplacements.cleanup-reach = builtins.readFile ./claude/personal/replacements/cleanup-reach.md;

  personalRules."rust/comments" = builtins.readFile ./claude/personal/rules/rust/comments.md;
  personalRules."rust/types" = builtins.readFile ./claude/personal/rules/rust/types.md;
in
{
  imports = [
    pluginTools
    ./shell/home.nix
  ];

  options.claudeHome.overlay.settings = lib.mkOption {
    type = settingsFormat.type;
    default = { };
    description = ''
      A Claude Code settings fragment that compose-home merges over the base
      layer, written to ~/.claude/overlay/settings.json. Definitions from
      several modules merge into one fragment.
    '';
  };

  options.claudeHome.personal.enable = lib.mkOption {
    type = lib.types.bool;
    default = false;
    description = ''
      Whether the overlay carries the personal settings: this repository's
      dotfiles plugin, installed from GitHub with autoUpdate on; the auto-mode
      environment and allow entries describing a machine the user owns alone;
      permission rules letting every session read the on-demand topics; a
      Comments topic replacing the base layer's, which keeps every why out of the
      source and sends it where the repository keeps its reasons, or else to the
      commit message; a Cleanup reach topic replacing the base layer's, which
      puts the upkeep of the user's own repositories in an agent's scope; a
      Rust rules file on the comments Rust admits; an Errors topic line on
      which errors say how to fix the problem; Git topic lines keeping a
      new repository private until the user makes it public, and keeping
      every private repository out of what the user's other repositories
      hold; and a topic pointing to the Evals, External APIs, and
      Observability topics, which a session reads when it needs them in
      place of loading them. It also turns
      claudeHome.mergeApproval.enable off at default priority, so a personal
      machine merges without the go-ahead unless it turns the gate back on;
      while the gate is off, the overlay carries a Git topic line making a
      merge of a session's own pull request, and a fast-forward push of the
      default branch, upkeep in the user's own repositories, and an auto-mode
      allow entry for gh pr merge --merge there. The
      dotfiles plugin's mods rewrite the steer in Claude Code's auto-mode
      reminder and the commit-or-push sentence in its Bash tool description,
      which a managed policy can refuse, so a machine under an employer's
      policy leaves this off.
    '';
  };

  options.claudeHome.overlay.guide = lib.mkOption {
    type = lib.types.attrsOf lib.types.lines;
    default = { };
    description = ''
      Guide topics of the overlay layer, by topic name, each loaded into every
      session from ~/.claude/rules/dotfiles/guide/<topic>.md unless
      claudeHome.overlay.onDemand names it. A topic name matches
      ${topicName.pattern}. Text for a topic the base layer carries follows the
      base's text in that file and opens without a top-level heading, and text
      introducing a topic opens with one; a base topic is replaced whole through
      claudeHome.overlay.replacements. Definitions of one topic from several
      modules join into one text. The module owns ~/.claude/rules/dotfiles: a
      home.file entry on it or on a directory above it is refused.
    '';
  };

  options.claudeHome.overlay.replacements = lib.mkOption {
    type = lib.types.attrsOf lib.types.lines;
    default = { };
    description = ''
      Base topics the overlay layer replaces whole, by topic name, each written
      in place of the base layer's text to
      ~/.claude/rules/dotfiles/guide/<topic>.md, or to the topic's on-demand file
      where claudeHome.overlay.onDemand names it. A topic name matches
      ${topicName.pattern} and names a topic the base layer carries, and the
      text opens with the topic's top-level heading. A replacement for a topic
      the base layer does not carry is refused, and so is one for a topic
      claudeHome.overlay.guide also adds to. Definitions of one topic from
      several modules join into one text.
    '';
  };

  options.claudeHome.overlay.onDemand = lib.mkOption {
    type = lib.types.listOf lib.types.str;
    default = [ ];
    example = [ "observability" ];
    description = ''
      Guide topics a session reads when it needs them, by topic name, each
      written to ~/.claude/on-demand/<topic>.md in place of the rules file every
      session loads. A topic keeps all of its text, the overlay's included. A
      topic the guide does not carry is refused, and so is one whose path no
      loaded topic names, since nothing would tell a session to read it. The
      module owns ~/.claude/on-demand while this names any topic.
    '';
  };

  options.claudeHome.overlay.rules = lib.mkOption {
    type = lib.types.attrsOf lib.types.lines;
    default = { };
    description = ''
      Claude Code rule files of the overlay layer, by path without the .md
      extension, each written to ~/.claude/rules/dotfiles/overlay/<path>.md. A
      path is one or more segments matching ${nameSegmentPattern}, joined by /. A rule
      scoped to some files opens with paths: frontmatter. Definitions of one
      path from several modules join into one file.
    '';
  };

  options.claudeHome.mergeApproval.enable = lib.mkOption {
    type = lib.types.bool;
    default = true;
    description = ''
      Whether merging waits on the user's go-ahead: the overlay carries the
      rule as an extension of the Git topic and a permissions.ask entry for
      `gh pr merge`, so the harness prompts before that command runs whatever
      the session's permission mode. The base layer's Git topic has a change
      reaching the default branch wait on the user's go-ahead unless another
      rule names the repositories where it does not, and carries no ask entry,
      so turning this off leaves a machine with no mechanical merge gate. It is
      on by default, and off by default where claudeHome.personal.enable is on.
    '';
  };

  config = lib.mkMerge [
    {
      assertions =
        map requiredPathAssertion requiredPaths
        ++ map (overlayNameAssertion {
          option = "guide";
          shape = topicName;
        }) (builtins.attrNames overlayGuide)
        ++ map (overlayNameAssertion {
          option = "replacements";
          shape = topicName;
        }) (builtins.attrNames overlayReplacements)
        ++ map (overlayNameAssertion {
          option = "rules";
          shape = rulePath;
        }) (builtins.attrNames overlayRules)
        ++ guide.assertions
        ++ map enclosureAssertion ownedPaths
        ++ map textAssertion ownedPaths
        ++ [
          rulesContentAssertion
          overlaySettingsAssertion
        ]
        ++ lib.optional hasOnDemandTopics onDemandContentAssertion
        ++ map unreadOverlayAssertion unreadOverlayDirectories
        ++ map autoModeDefaultsMarkerAssertion autoModeListNames;

      home.packages = [
        tools.claude-code
        tools.herdr
        tools.gh
        tools.jq
        tools.bats
      ];

      home.file = {
        ".claude/base".source = baseSettingsLayer;
        ".claude/bin".source = "${claudeSource}/bin";
        ${overlaySettingsPath}.source = overlaySettingsFile;
        ${rulesPath}.source = guide.rules;
        ${onDemandPath} = lib.mkIf hasOnDemandTopics { source = guide.onDemand; };
      };

      home.activation.composeClaudeHome = lib.hm.dag.entryAfter [ "linkGeneration" ] ''
        run bash ${claudeSource}/${removalPath} "$HOME/.claude"
        run bash ${claudeSource}/${composePath}
      '';
    }

    (lib.mkIf config.claudeHome.personal.enable {
      claudeHome.overlay.settings = personalSettings;
      claudeHome.overlay.guide = personalGuide;
      claudeHome.overlay.onDemand = personalOnDemand;
      claudeHome.overlay.replacements = personalReplacements;
      claudeHome.overlay.rules = personalRules;
      claudeHome.mergeApproval.enable = lib.mkDefault false;
    })

    (lib.mkIf config.claudeHome.mergeApproval.enable {
      claudeHome.overlay.settings = mergeApprovalSettings;
      claudeHome.overlay.guide = mergeApprovalGuide;
    })

    (lib.mkIf config.claudeHome.personal.enable (
      lib.mkIf (!config.claudeHome.mergeApproval.enable) {
        claudeHome.overlay.settings = defaultBranchSettings;
        claudeHome.overlay.guide = defaultBranchGuide;
      }
    ))
  ];
}
