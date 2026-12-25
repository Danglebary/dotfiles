{
  description = "A software development environment as a home-manager module: the coding-agent tools and the Claude Code configuration composed from claude/.";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

    # Used by the checks alone; a consumer imports the module into its own
    # home-manager.
    home-manager = {
      url = "github:nix-community/home-manager";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    excerpt = {
      url = "github:Danglebary/excerpt";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    splice = {
      url = "github:Danglebary/splice";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    meter = {
      url = "github:Danglebary/meter";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs =
    inputs@{
      self,
      nixpkgs,
      home-manager,
      ...
    }:
    let
      systems = [
        "aarch64-darwin"
        "x86_64-darwin"
        "aarch64-linux"
        "x86_64-linux"
      ];
      forEachSystem = nixpkgs.lib.genAttrs systems;

      toolsFor =
        system:
        import nixpkgs {
          inherit system;
          config.allowUnfreePredicate = package: nixpkgs.lib.getName package == "claude-code";
        };

      pluginToolModules = import ./plugin-tools.nix inputs;

      ownMarketplace = (builtins.fromJSON (builtins.readFile ./.claude-plugin/marketplace.json)).name;
      baseSettingsDocument = builtins.fromJSON (builtins.readFile ./claude/base/settings.json);

      basePluginNames =
        let
          enabledPlugins = nixpkgs.lib.filterAttrs (_: enabled: enabled) baseSettingsDocument.enabledPlugins;
          isForeign = id: !(nixpkgs.lib.hasSuffix "@${ownMarketplace}" id);
          pluginIds = builtins.filter isForeign (builtins.attrNames enabledPlugins);
        in
        map (id: builtins.head (nixpkgs.lib.splitString "@" id)) pluginIds;
      basePluginsByTool = nixpkgs.lib.partition (
        name: builtins.hasAttr name pluginToolModules
      ) basePluginNames;
      pluginsWithTools = basePluginsByTool.right;
      pluginsWithoutTools = basePluginsByTool.wrong;

      baseMarketplaces = baseSettingsDocument.extraKnownMarketplaces;
      pluginRefMismatches =
        system:
        let
          expectedRef = name: "v${inputs.${name}.packages.${system}.default.version}";
          declaredRef = name: baseMarketplaces.${name}.source.ref or "no ref";
          isMismatched = name: declaredRef name != expectedRef name;
          describe = name: "${name} at ${declaredRef name} where the flake pins ${expectedRef name}";
        in
        map describe (builtins.filter isMismatched pluginsWithTools);

      # A home directory for the module check, on the platform's own layout.
      checkHome =
        pkgs:
        let
          homeRoot = if pkgs.stdenv.hostPlatform.isDarwin then "/Users" else "/home";
        in
        {
          home.username = "check";
          home.homeDirectory = "${homeRoot}/check";
          home.stateVersion = "26.05";
        };

      checksFor =
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          tools = toolsFor system;
          homeConfiguration =
            module:
            home-manager.lib.homeManagerConfiguration {
              inherit pkgs;
              modules = [
                module
                (checkHome pkgs)
              ];
            };
          moduleWith = definitions: {
            imports = [
              self.homeManagerModules.default
              definitions
            ];
          };
          defaultConfiguration = homeConfiguration self.homeManagerModules.default;
          personalConfiguration = homeConfiguration (moduleWith {
            claudeHome.personal.enable = true;
          });
          personalGatedConfiguration = homeConfiguration (moduleWith {
            claudeHome.personal.enable = true;
            claudeHome.mergeApproval.enable = true;
          });
          personalElsewhereConfiguration = homeConfiguration (moduleWith {
            claudeHome.personal.enable = true;
            claudeHome.personal.histraCheckout = "/srv/histra";
          });
          mergeApprovalOffConfiguration = homeConfiguration (moduleWith {
            claudeHome.mergeApproval.enable = false;
          });
          commentsReplacedConfiguration = homeConfiguration (moduleWith {
            claudeHome.overlay.replacements.comments = "# Comments\n\n- Write none.";
          });
          shellConfiguration = homeConfiguration (moduleWith {
            shellHome.enable = true;
          });
          switchedShellConfiguration = homeConfiguration (moduleWith {
            shellHome.enable = true;
            programs.bash.enable = pkgs.stdenv.hostPlatform.isDarwin;
            programs.zsh.enable = !pkgs.stdenv.hostPlatform.isDarwin;
          });
          shellCheckHomeDirectory = "/tmp/dotfiles-shell-check-home";
          ownSettingsShellConfiguration = homeConfiguration (moduleWith {
            shellHome.enable = true;
            home.shellAliases = {
              l = "ls -1";
              ll = "ls -la";
              ls = "ls --color=never";
            };
            programs.bash = {
              enable = true;
              enableCompletion = false;
              historyControl = [ "erasedups" ];
              historyFileSize = 60000;
              historySize = 50000;
              shellOptions = [ "globstar" ];
            };
            programs.zsh = {
              enable = true;
              enableCompletion = false;
              history = {
                append = false;
                extended = true;
                ignoreDups = false;
                ignoreSpace = true;
                save = 60000;
                share = true;
                size = 50000;
              };
            };
            programs.direnv = {
              enableBashIntegration = false;
              enableZshIntegration = false;
              nix-direnv.enable = false;
            };
          });
          direnvOffShellConfiguration = homeConfiguration (moduleWith {
            shellHome.enable = true;
            programs.direnv.enable = false;
          });
          bothShellsConfiguration = homeConfiguration (moduleWith {
            shellHome.enable = true;
            programs.bash.enable = true;
            programs.zsh.enable = true;
            home.sessionVariables.SHELL_CHECK_VARIABLE = "set once";
            home.homeDirectory = nixpkgs.lib.mkForce shellCheckHomeDirectory;
          });
          pluginToolsConfiguration = homeConfiguration self.homeManagerModules.pluginTools;
          checkHomeDirectory = (checkHome pkgs).home.homeDirectory;
          overlayGitGuidePath = ".claude/overlay/guide/git.md";
          overlayCommentsReplacementPath = ".claude/overlay/replacements/comments.md";
          overlayCleanupReachReplacementPath = ".claude/overlay/replacements/cleanup-reach.md";
          overlayRustRulePath = ".claude/overlay/rules/rust/comments.md";
          homeFiles = configuration: configuration.config.home.file;
          overlaySettingsFile =
            configuration: (homeFiles configuration).".claude/overlay/settings.json".source;
          overlayLayer = configuration: "${configuration.config.home-files}/.claude/overlay";
          personalPluginIds = [
            "dotfiles@dotfiles"
            "histra@histra"
            "histra-tui@histra"
          ];
          personalPluginIdArguments = nixpkgs.lib.escapeShellArgs personalPluginIds;
          refMismatches = pluginRefMismatches system;
          passed = name: pkgs.runCommand name { } "touch $out";
          checkWithoutFaults =
            { faults, check }:
            let
              found = builtins.filter (fault: fault.found) faults;
            in
            if found == [ ] then check else throw (builtins.head found).message;
          evaluates = module: (builtins.tryEval (homeConfiguration module).config.home-files.drvPath).success;
          refusalCases = {
            "a topic name that is no plain file name" = {
              accepted = moduleWith { claudeHome.overlay.guide.rules = "- A rule."; };
              refused = moduleWith { claudeHome.overlay.guide."Git/rules" = "- A rule."; };
            };
            "a replacement's topic name that is no plain file name" = {
              accepted = moduleWith { claudeHome.overlay.replacements.comments = "# Comments"; };
              refused = moduleWith { claudeHome.overlay.replacements."Comments/rules" = "# Comments"; };
            };
            "a rule path that is no plain path beneath rules/" = {
              accepted = moduleWith { claudeHome.overlay.rules."rust/comments" = "- A rule."; };
              refused = moduleWith { claudeHome.overlay.rules."../rust/comments" = "- A rule."; };
            };
            "a home.file text on an overlay rule file" = {
              accepted = moduleWith {
                claudeHome.overlay.rules."rust/comments" = "- A rule.";
                home.file.".claude/overlay/notes.md".text = "- A rule.";
              };
              refused = moduleWith {
                claudeHome.overlay.rules."rust/comments" = "- A rule.";
                home.file.${overlayRustRulePath}.text = "- A rule.";
              };
            };
            "a home.file text on the overlay's Comments replacement" = {
              accepted = moduleWith {
                claudeHome.overlay.replacements.comments = "# Comments";
                home.file.".claude/overlay/notes.md".text = "- A rule.";
              };
              refused = moduleWith {
                claudeHome.overlay.replacements.comments = "# Comments";
                home.file.${overlayCommentsReplacementPath}.text = "- A rule.";
              };
            };
            "a home.file entry linking the overlay's guide directory" = {
              accepted = moduleWith { home.file.".claude/overlay-guide".source = ./claude/base/guide; };
              refused = moduleWith { home.file.".claude/overlay/guide".source = ./claude/base/guide; };
            };
            "a home.file entry linking the overlay's rules directory" = {
              accepted = moduleWith {
                claudeHome.overlay.rules."rust/comments" = "- A rule.";
                home.file.".claude/overlay-rules".source = ./claude/base/rules;
              };
              refused = moduleWith {
                claudeHome.overlay.rules."rust/comments" = "- A rule.";
                home.file.".claude/overlay/rules".source = ./claude/base/rules;
              };
            };
            "a home.file entry linking the overlay's replacements directory" = {
              accepted = moduleWith {
                claudeHome.overlay.replacements.comments = "# Comments";
                home.file.".claude/overlay-replacements".source = ./claude/base/guide;
              };
              refused = moduleWith {
                claudeHome.overlay.replacements.comments = "# Comments";
                home.file.".claude/overlay/replacements".source = ./claude/base/guide;
              };
            };
            "a home.file text on the overlay's Git topic" = {
              accepted = moduleWith { home.file.".claude/overlay/notes.md".text = "- A rule."; };
              refused = moduleWith { home.file.${overlayGitGuidePath}.text = "- A rule."; };
            };
            "a home.file source on the overlay's Git topic" = {
              accepted = moduleWith { home.file.".claude/overlay/notes.md".source = ./claude/base/guide/git.md; };
              refused = moduleWith { home.file.${overlayGitGuidePath}.source = ./claude/base/guide/git.md; };
            };
            "a machine's auto-mode entries carrying a second $defaults beside the personal settings'" = {
              accepted = moduleWith {
                claudeHome.personal.enable = true;
                claudeHome.overlay.settings.autoMode.environment = [ "Host: a machine." ];
              };
              refused = moduleWith {
                claudeHome.personal.enable = true;
                claudeHome.overlay.settings.autoMode.environment = [
                  "$defaults"
                  "Host: a machine."
                ];
              };
            };
          };
          caseNamesWhere =
            predicate: builtins.attrNames (nixpkgs.lib.filterAttrs (_: predicate) refusalCases);
          rejectedAccepted = caseNamesWhere (case: !(evaluates case.accepted));
          acceptedRefused = caseNamesWhere (case: evaluates case.refused);
        in
        {
          module = defaultConfiguration.activationPackage;

          personal = pkgs.runCommand "dotfiles-personal" { nativeBuildInputs = [ pkgs.jq ]; } ''
            personal=${overlaySettingsFile personalConfiguration}
            for plugin in ${personalPluginIdArguments}; do
              jq --exit-status --arg plugin "$plugin" '.enabledPlugins[$plugin] == true' "$personal"
            done
            jq --exit-status '.extraKnownMarketplaces.dotfiles.source.repo == "Danglebary/dotfiles"' "$personal"
            jq --exit-status --arg path "${checkHomeDirectory}/projects/pirr" \
              '.extraKnownMarketplaces.histra.source == {source: "directory", path: $path}' "$personal"
            jq --exit-status '[.permissions.allow[]? | select(startswith("Bash(pirr "))] == []' "$personal"
            jq --exit-status '.permissions.allow | index("Bash(histra decisions --id:*)") != null' "$personal"
            jq --exit-status '.permissions.allow | index("Bash(histra decisions read:*)") != null' "$personal"
            jq --exit-status '.permissions.allow | index("Bash(histra guide:*)") != null' "$personal"
            jq --exit-status '.autoMode.environment[0] == "$defaults"' "$personal"
            jq --exit-status '.autoMode.allow[0] == "$defaults"' "$personal"
            jq --exit-status '.autoMode.allow | map(select(startswith("histra Workstream Merges:"))) | length == 1' "$personal"
            jq --exit-status --arg workstreams "under ~/.histra/workstreams," \
              '.autoMode.allow | map(select(startswith("histra Workstream Merges:")))[0] | contains($workstreams)' "$personal"
            jq --exit-status '[.permissions.ask[]? | select(contains("gh pr merge"))] == []' "$personal"
            jq --exit-status '.env.METER_RESTART_COMMANDS == "/histra:pickup /pirr:pickup"' "$personal"

            jq --exit-status '.permissions.ask | index("Bash(gh pr merge:*)") != null' ${overlaySettingsFile personalGatedConfiguration}
            jq --exit-status '.extraKnownMarketplaces.histra.source.path == "/srv/histra"' ${overlaySettingsFile personalElsewhereConfiguration}

            impersonal=${overlaySettingsFile defaultConfiguration}
            for plugin in ${personalPluginIdArguments}; do
              jq --exit-status --arg plugin "$plugin" '.enabledPlugins // {} | has($plugin) | not' "$impersonal"
            done
            jq --exit-status '.extraKnownMarketplaces // {} | has("histra") | not' "$impersonal"
            jq --exit-status 'has("autoMode") | not' "$impersonal"
            jq --exit-status '.env // {} | has("METER_RESTART_COMMANDS") | not' "$impersonal"
            jq --exit-status '[.permissions.allow[]? | select(startswith("Bash(pirr "))] == []' "$impersonal"
            jq --exit-status '[.permissions.allow[]? | select(startswith("Bash(histra "))] == []' "$impersonal"
            touch $out
          '';

          baseSettings = pkgs.runCommand "dotfiles-base-settings" { nativeBuildInputs = [ pkgs.jq ]; } ''
            base=${./claude/base/settings.json}
            for plugin in ${personalPluginIdArguments}; do
              jq --exit-status --arg plugin "$plugin" '.enabledPlugins | has($plugin) | not' "$base"
            done
            jq --exit-status '[.permissions.allow[]? | select(startswith("Bash(pirr "))] == []' "$base"
            jq --exit-status '[.permissions.allow[]? | select(startswith("Bash(histra "))] == []' "$base"
            jq --exit-status '.extraKnownMarketplaces | has("dotfiles") | not' "$base"
            jq --exit-status '.extraKnownMarketplaces | has("histra") | not' "$base"
            jq --exit-status '.env | has("METER_RESTART_COMMANDS") | not' "$base"
            jq --exit-status '.permissions.deny | index("AskUserQuestion") != null' "$base"
            touch $out
          '';

          personalGuide = checkWithoutFaults {
            faults = [
              {
                found = builtins.hasAttr overlayCommentsReplacementPath (homeFiles defaultConfiguration);
                message = "claudeHome.personal.enable = false still writes ~/${overlayCommentsReplacementPath}.";
              }
              {
                found = builtins.hasAttr overlayCleanupReachReplacementPath (homeFiles defaultConfiguration);
                message = "claudeHome.personal.enable = false still writes ~/${overlayCleanupReachReplacementPath}.";
              }
              {
                found = builtins.hasAttr overlayRustRulePath (homeFiles defaultConfiguration);
                message = "claudeHome.personal.enable = false still writes ~/${overlayRustRulePath}.";
              }
            ];
            check = pkgs.runCommand "dotfiles-personal-guide" { nativeBuildInputs = [ pkgs.jq ]; } ''
              overlay=${overlayLayer personalConfiguration}
              bash ${./claude/bin}/compose personal ${./claude/base} "$overlay"
              bash ${./claude/bin}/compose gated ${./claude/base} ${overlayLayer personalGatedConfiguration}
              instructions="$(cat personal/CLAUDE.md)"

              comments_topic="$(cat personal/topics/comments.md)"
              [ "$comments_topic" = "$(cat "$overlay/replacements/comments.md")" ]
              [[ "$instructions" == *"$comments_topic"* ]]
              grep --quiet --fixed-strings '**Source carries two kinds of comment and no other.**' personal/CLAUDE.md
              if grep --quiet --fixed-strings '**The admission list is closed.**' personal/CLAUDE.md; then
                printf 'the personal composition still carries the base Comments topic\n' >&2
                exit 1
              fi
              jq --exit-status '.topics[] | select(.name == "comments") | .layers == ["overlay"]' personal/manifest.json

              cleanup_reach_topic="$(cat personal/topics/cleanup-reach.md)"
              [ "$cleanup_reach_topic" = "$(cat "$overlay/replacements/cleanup-reach.md")" ]
              [[ "$instructions" == *"$cleanup_reach_topic"* ]]
              jq --exit-status '.topics[] | select(.name == "cleanup-reach") | .layers == ["overlay"]' personal/manifest.json
              cleanup_limit='nything wider is proposed, not performed'
              if grep --quiet --recursive --fixed-strings "$cleanup_limit" personal; then
                printf 'the personal composition still confines cleanup to what a change touches\n' >&2
                exit 1
              fi

              git_topic="$(cat ${./claude/base/guide/git.md})"$'\n\n'"$(cat "$overlay/guide/git.md")"
              [ "$(cat personal/topics/git.md)" = "$git_topic" ]
              [[ "$instructions" == *"$git_topic"* ]]
              trailer_rule='**A commit in a repository holding a Histra store carries the trailers'
              grep --quiet --fixed-strings "$trailer_rule" personal/topics/git.md
              if grep --quiet --fixed-strings '**Merging is gated on my go-ahead' personal/topics/git.md; then
                printf 'the personal composition carries the merge gate it turns off\n' >&2
                exit 1
              fi
              grep --quiet --fixed-strings "$trailer_rule" gated/topics/git.md
              grep --quiet --fixed-strings '**Merging is gated on my go-ahead' gated/topics/git.md

              rust_rule=personal/rules/overlay/rust/comments.md
              cmp "$rust_rule" "$overlay/rules/rust/comments.md"
              [ "$(head --lines=1 "$rust_rule")" = "---" ]
              grep --quiet --line-regexp --fixed-strings '  - "**/*.rs"' "$rust_rule"
              grep --quiet --fixed-strings '#[expect(lint, reason = "…")]' "$rust_rule"

              machines_topic="$(cat personal/topics/machines.md)"
              [ "$machines_topic" = "$(cat "$overlay/guide/machines.md")" ]
              [[ "$instructions" == *"$machines_topic"* ]]
              machines_rule='checked out at `/opt/homelab`'
              grep --quiet --fixed-strings -- "$machines_rule" personal/topics/machines.md
              jq --exit-status '.topics[] | select(.name == "machines") | .layers == ["overlay"]' personal/manifest.json

              bash ${./claude/bin}/compose impersonal ${./claude/base} ${overlayLayer defaultConfiguration}
              if [ -e impersonal/topics/machines.md ]; then
                printf 'claudeHome.personal.enable = false composes the Machines topic\n' >&2
                exit 1
              fi
              limited_topics="$(grep --recursive --files-with-matches --fixed-strings "$cleanup_limit" impersonal/topics)"
              [ "$limited_topics" = "impersonal/topics/cleanup-reach.md" ]
              personal_bullets="$(cat "$overlay/guide/git.md" "$overlay/guide/machines.md" "$overlay/replacements/comments.md" "$overlay/replacements/cleanup-reach.md" "$rust_rule" | grep --extended-regexp '^- \*\*')"
              grep --quiet --fixed-strings -- "$trailer_rule" <<< "$personal_bullets"
              grep --quiet --fixed-strings -- "$machines_rule" <<< "$personal_bullets"
              while IFS= read -r bullet; do
                if grep --quiet --recursive --fixed-strings -- "$bullet" impersonal; then
                  printf 'claudeHome.personal.enable = false composes the personal overlay line %s into the guide\n' "$bullet" >&2
                  exit 1
                fi
              done <<< "$personal_bullets"
              touch $out
            '';
          };

          mergeApproval = checkWithoutFaults {
            faults = [
              {
                found = builtins.hasAttr overlayGitGuidePath (homeFiles mergeApprovalOffConfiguration);
                message = "claudeHome.mergeApproval.enable = false still writes ~/${overlayGitGuidePath}.";
              }
            ];
            check = pkgs.runCommand "dotfiles-merge-approval" { nativeBuildInputs = [ pkgs.jq ]; } ''
              gated_overlay=${overlayLayer defaultConfiguration}
              bash ${./claude/bin}/compose gated ${./claude/base} "$gated_overlay"
              bash ${./claude/bin}/compose ungated ${./claude/base} ${overlayLayer mergeApprovalOffConfiguration}

              gated_topic="$(cat ${./claude/base/guide/git.md})"$'\n\n'"$(cat "$gated_overlay/guide/git.md")"
              [ "$(cat gated/topics/git.md)" = "$gated_topic" ]
              grep --quiet --fixed-strings '**Merging is gated on my go-ahead, every time.**' gated/topics/git.md
              jq --exit-status '.permissions.ask | index("Bash(gh pr merge:*)") != null' gated/settings.json

              if grep --quiet --extended-regexp '^- \*\*[^*]*[Mm]erg' ungated/topics/git.md; then
                printf 'the ungated composition still carries a bullet leading with merging\n' >&2
                exit 1
              fi
              jq --exit-status '[.permissions.ask[] | select(contains("gh pr merge"))] == []' ungated/settings.json
              touch $out
            '';
          };

          overlayReplacement = checkWithoutFaults {
            faults = [
              {
                found =
                  !(builtins.hasAttr overlayCommentsReplacementPath (homeFiles commentsReplacedConfiguration));
                message = "claudeHome.overlay.replacements.comments does not write ~/${overlayCommentsReplacementPath}.";
              }
            ];
            check = pkgs.runCommand "dotfiles-overlay-replacement" { nativeBuildInputs = [ pkgs.jq ]; } ''
              overlay=${overlayLayer commentsReplacedConfiguration}
              bash ${./claude/bin}/compose composed ${./claude/base} "$overlay"

              [ "$(cat composed/topics/comments.md)" = "$(cat "$overlay/replacements/comments.md")" ]
              jq --exit-status '.topics[] | select(.name == "comments") | .layers == ["overlay"]' composed/manifest.json
              jq --exit-status '.topics[] | select(.name == "comments") | .replacements | map(.layer) == ["overlay"]' composed/manifest.json
              touch $out
            '';
          };

          overlayRefusals = checkWithoutFaults {
            faults = [
              {
                found = rejectedAccepted != [ ];
                message = "The module refuses the accepted side of ${builtins.concatStringsSep ", " rejectedAccepted}.";
              }
              {
                found = acceptedRefused != [ ];
                message = "The module accepts ${builtins.concatStringsSep ", " acceptedRefused}.";
              }
            ];
            check = passed "dotfiles-overlay-refusals";
          };

          pluginTools = checkWithoutFaults {
            faults = [
              {
                found = pluginsWithoutTools != [ ];
                message = "claude/base/settings.json enables ${builtins.concatStringsSep ", " pluginsWithoutTools}, which plugin-tools.nix carries no binary for.";
              }
            ];
            check = pluginToolsConfiguration.activationPackage;
          };

          pluginRefs = checkWithoutFaults {
            faults = [
              {
                found = refMismatches != [ ];
                message = "claude/base/settings.json installs ${builtins.concatStringsSep ", " refMismatches}.";
              }
            ];
            check = passed "dotfiles-plugin-refs";
          };

          claude =
            pkgs.runCommand "dotfiles-claude-tests"
              {
                nativeBuildInputs = [
                  pkgs.bats
                  pkgs.jq
                ];
              }
              ''
                cp --recursive ${./claude} claude
                chmod --recursive u+w claude
                patchShebangs claude
                bats claude/tests
                touch $out
              '';

          format = pkgs.runCommand "dotfiles-format" { nativeBuildInputs = [ pkgs.nixfmt ]; } ''
            find ${self} -type f -name '*.nix' -exec nixfmt --check {} +
            touch $out
          '';

          shell =
            let
              isDarwin = pkgs.stdenv.hostPlatform.isDarwin;
            in
            pkgs.runCommand "dotfiles-shell-tests"
              {
                nativeBuildInputs = [
                  pkgs.bats
                  pkgs.bashInteractive
                  pkgs.zsh
                  pkgs.direnv
                ];
                SHELL_HOME_FILES = bothShellsConfiguration.config.home-files;
                SHELL_HOME_DIRECTORY = shellCheckHomeDirectory;
                UNSET_HOME_FILES = defaultConfiguration.config.home-files;
                PLATFORM_HOME_FILES = shellConfiguration.config.home-files;
                PLATFORM_SHELL = if isDarwin then "zsh" else "bash";
                SWITCHED_HOME_FILES = switchedShellConfiguration.config.home-files;
                SWITCHED_SHELL = if isDarwin then "bash" else "zsh";
                OWN_SETTINGS_HOME_FILES = ownSettingsShellConfiguration.config.home-files;
                DIRENV_OFF_HOME_FILES = direnvOffShellConfiguration.config.home-files;
              }
              ''
                bats ${./shell/tests}
                touch $out
              '';

          plugin = tools.runCommand "dotfiles-plugin" { nativeBuildInputs = [ tools.claude-code ]; } ''
            export HOME=$TMPDIR
            claude plugin validate --strict ${self}
            claude plugin validate --strict ${self}/claude/plugin
            touch $out
          '';
        };
    in
    {
      homeManagerModules.default = import ./home.nix {
        inherit toolsFor;
        inherit (self.homeManagerModules) pluginTools;
      };
      homeManagerModules.pluginTools = {
        imports = builtins.attrValues pluginToolModules;
      };

      checks = forEachSystem checksFor;

      formatter = forEachSystem (system: nixpkgs.legacyPackages.${system}.nixfmt);
    };
}
