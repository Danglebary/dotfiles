{
  description = "A software development environment as a home-manager module: the coding-agent tools and the Claude Code configuration built from claude/.";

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
          mergeApprovalOffConfiguration = homeConfiguration (moduleWith {
            claudeHome.mergeApproval.enable = false;
          });
          commentsReplacedConfiguration = homeConfiguration (moduleWith {
            claudeHome.overlay.replacements.comments = "# Comments\n\n- Write none.";
          });
          introducedTopicConfiguration = homeConfiguration (moduleWith {
            claudeHome.overlay.guide.machines = "# Machines\n\n- One.";
          });
          onDemandTopicExtendedConfiguration = homeConfiguration (moduleWith {
            claudeHome.personal.enable = true;
            claudeHome.overlay.guide.observability = "- A rule of the machine's own.";
          });
          pointerExtendedConfiguration = homeConfiguration {
            imports = [
              self.homeManagerModules.default
              {
                claudeHome.personal.enable = true;
                claudeHome.overlay.guide.on-demand = "- A pointer of the machine's own.";
              }
            ];
          };
          impersonalOnDemandConfiguration = homeConfiguration (moduleWith {
            claudeHome.overlay.onDemand = [ "numbers" ];
            claudeHome.overlay.guide.prose = "- Read `~/.claude/on-demand/numbers.md`.";
          });
          allTopicsLoadedConfiguration = homeConfiguration (moduleWith {
            claudeHome.personal.enable = true;
            claudeHome.overlay.onDemand = nixpkgs.lib.mkForce [ ];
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
          claudeHomeFiles = configuration: "${configuration.config.home-files}/.claude";
          rulesDirectory = configuration: "${claudeHomeFiles configuration}/rules/dotfiles";
          overlaySettingsFile =
            configuration: configuration.config.home.file.".claude/overlay/settings.json".source;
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
              accepted = moduleWith { claudeHome.overlay.guide.rules = "# Rules"; };
              refused = moduleWith { claudeHome.overlay.guide."Git/rules" = "# Rules"; };
            };
            "text adding to a base topic that opens with a heading" = {
              accepted = moduleWith { claudeHome.overlay.guide.naming = "- A rule."; };
              refused = moduleWith { claudeHome.overlay.guide.naming = "# Naming"; };
            };
            "text introducing a topic that opens without a heading" = {
              accepted = moduleWith { claudeHome.overlay.guide.machines = "# Machines"; };
              refused = moduleWith { claudeHome.overlay.guide.machines = "- A machine."; };
            };
            "a replacement for a topic the base guide does not carry" = {
              accepted = moduleWith { claudeHome.overlay.replacements.naming = "# Naming"; };
              refused = moduleWith { claudeHome.overlay.replacements.machines = "# Machines"; };
            };
            "a replacement that opens without a heading" = {
              accepted = moduleWith { claudeHome.overlay.replacements.naming = "# Naming"; };
              refused = moduleWith { claudeHome.overlay.replacements.naming = "- A rule."; };
            };
            "a replacement for a topic the overlay also adds to" = {
              accepted = moduleWith {
                claudeHome.overlay.replacements.naming = "# Naming";
                claudeHome.overlay.guide.prose = "- A rule.";
              };
              refused = moduleWith {
                claudeHome.overlay.replacements.naming = "# Naming";
                claudeHome.overlay.guide.naming = "- A rule.";
              };
            };
            "an on-demand topic the guide does not carry" = {
              accepted = moduleWith {
                claudeHome.overlay.onDemand = [ "numbers" ];
                claudeHome.overlay.guide.prose = "- Read `~/.claude/on-demand/numbers.md`.";
              };
              refused = moduleWith {
                claudeHome.overlay.onDemand = [ "machines" ];
                claudeHome.overlay.guide.prose = "- Read `~/.claude/on-demand/machines.md`.";
              };
            };
            "an on-demand topic no loaded topic points to" = {
              accepted = moduleWith {
                claudeHome.overlay.onDemand = [ "numbers" ];
                claudeHome.overlay.guide.prose = "- Read `~/.claude/on-demand/numbers.md`.";
              };
              refused = moduleWith {
                claudeHome.overlay.onDemand = [ "numbers" ];
              };
            };
            "an on-demand topic only an on-demand topic points to" = {
              accepted = moduleWith {
                claudeHome.overlay.onDemand = [ "numbers" ];
                claudeHome.overlay.guide.prose = "- Read `~/.claude/on-demand/numbers.md`.";
              };
              refused = moduleWith {
                claudeHome.overlay.onDemand = [ "numbers" ];
                claudeHome.overlay.guide.numbers = "- Read `~/.claude/on-demand/numbers.md`.";
              };
            };
            "a home.file entry in the directory of the module's on-demand topics" = {
              accepted = moduleWith {
                home.file.".claude/on-demand/notes.md".text = "- A note.";
              };
              refused = moduleWith {
                claudeHome.personal.enable = true;
                home.file.".claude/on-demand/notes.md".text = "- A note.";
              };
            };
            "a home.file text on the module's on-demand topics" = {
              accepted = moduleWith {
                claudeHome.personal.enable = true;
                home.file.".claude/own".text = "- A note.";
              };
              refused = moduleWith {
                claudeHome.personal.enable = true;
                home.file.".claude/on-demand".text = "- A note.";
              };
            };
            "a replacement's topic name that is no plain file name" = {
              accepted = moduleWith { claudeHome.overlay.replacements.comments = "# Comments"; };
              refused = moduleWith { claudeHome.overlay.replacements."Comments/rules" = "# Comments"; };
            };
            "a rule path that is no plain path beneath rules/" = {
              accepted = moduleWith { claudeHome.overlay.rules."rust/comments" = "- A rule."; };
              refused = moduleWith { claudeHome.overlay.rules."../rust/comments" = "- A rule."; };
            };
            "a home.file entry in the overlay's guide directory, which nothing reads" = {
              accepted = moduleWith { home.file.".claude/overlay/notes.md".text = "- A rule."; };
              refused = moduleWith { home.file.".claude/overlay/guide/git.md".text = "- A rule."; };
            };
            "a home.file entry in the overlay's replacements directory, which nothing reads" = {
              accepted = moduleWith { home.file.".claude/overlay/notes.md".text = "- A rule."; };
              refused = moduleWith {
                home.file.".claude/overlay/replacements/comments.md".text = "# Comments";
              };
            };
            "a home.file entry in the overlay's rules directory, which nothing reads" = {
              accepted = moduleWith { home.file.".claude/overlay/notes.md".text = "- A rule."; };
              refused = moduleWith {
                home.file.".claude/overlay/rules/rust/comments.md".text = "- A rule.";
              };
            };
            "a home.file entry linking the overlay's guide directory, which nothing reads" = {
              accepted = moduleWith { home.file.".claude/overlay-guide".source = ./claude/base/guide; };
              refused = moduleWith { home.file.".claude/overlay/guide".source = ./claude/base/guide; };
            };
            "a home.file entry linking a directory over the module's rules" = {
              accepted = moduleWith { home.file.".claude/rules/own".source = ./claude/base/rules; };
              refused = moduleWith { home.file.".claude/rules".source = ./claude/base/rules; };
            };
            "a home.file entry linking a directory over the overlay's settings" = {
              accepted = moduleWith { home.file.".claude/overlay-settings".source = ./claude/base/rules; };
              refused = moduleWith { home.file.".claude/overlay".source = ./claude/base/rules; };
            };
            "a home.file entry on a topic the module writes" = {
              accepted = moduleWith { home.file.".claude/rules/own.md".text = "- A rule."; };
              refused = moduleWith { home.file.".claude/rules/dotfiles/guide/git.md".text = "- A rule."; };
            };
            "overlay settings that are no set of settings" = {
              accepted = moduleWith {
                claudeHome.mergeApproval.enable = false;
                claudeHome.overlay.settings = { };
              };
              refused = moduleWith {
                claudeHome.mergeApproval.enable = false;
                claudeHome.overlay.settings = [ "a setting" ];
              };
            };
            "a home.file text on the module's rules" = {
              accepted = moduleWith { home.file.".claude/rules/own.md".text = "- A rule."; };
              refused = moduleWith { home.file.".claude/rules/dotfiles".text = "- A rule."; };
            };
            "a home.file source on the module's rules" = {
              accepted = moduleWith { home.file.".claude/rules/own.md".source = ./claude/base/guide/git.md; };
              refused = moduleWith { home.file.".claude/rules/dotfiles".source = ./claude/base/rules; };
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
            jq --exit-status '.enabledPlugins == {"dotfiles@dotfiles": true}' "$personal"
            jq --exit-status '.extraKnownMarketplaces | keys == ["dotfiles"]' "$personal"
            jq --exit-status '.extraKnownMarketplaces.dotfiles.source.repo == "Danglebary/dotfiles"' "$personal"
            jq --exit-status 'keys == ["autoMode", "enabledPlugins", "extraKnownMarketplaces", "permissions"]' "$personal"
            jq --exit-status '.autoMode.environment[0] == "$defaults"' "$personal"
            jq --exit-status '.autoMode.allow[0] == "$defaults"' "$personal"
            jq --exit-status '[.autoMode.environment[] | split(":")[0]] == ["$defaults", "Host", "Source control"]' "$personal"
            jq --exit-status '[.autoMode.allow[] | split(":")[0]] == ["$defaults", "Restricted Nested Claude", "Handoff Notes", "Own Repository Merges"]' "$personal"
            jq --exit-status '[.permissions.ask[]? | select(contains("gh pr merge"))] == []' "$personal"

            on_demand_target="$(realpath ${claudeHomeFiles personalConfiguration}/on-demand)"
            jq --exit-status --arg target "$on_demand_target" '.permissions.allow == ["Read(~/.claude/on-demand/**)", "Read(/\($target)/**)"]' "$personal"
            jq --exit-status 'has("permissions") | not' ${overlaySettingsFile allTopicsLoadedConfiguration}
            jq --exit-status '.permissions | has("allow") | not' ${overlaySettingsFile impersonalOnDemandConfiguration}

            jq --exit-status '.permissions.ask | index("Bash(gh pr merge:*)") != null' ${overlaySettingsFile personalGatedConfiguration}

            jq --exit-status '. == {permissions: {ask: ["Bash(gh pr merge:*)"]}}' ${overlaySettingsFile defaultConfiguration}
            touch $out
          '';

          baseSettings = pkgs.runCommand "dotfiles-base-settings" { nativeBuildInputs = [ pkgs.jq ]; } ''
            base=${./claude/base/settings.json}
            jq --exit-status '.enabledPlugins == {"cc-plugin-plan@builtin": false, "excerpt@excerpt": true, "splice@splice": true}' "$base"
            jq --exit-status '.extraKnownMarketplaces | keys == ["excerpt", "splice"]' "$base"
            jq --exit-status '[.permissions.allow[] | select(test("^Bash\\((git|gh) ") | not)] == []' "$base"
            jq --exit-status '.env | keys == ["CLAUDE_CODE_DISABLE_ADAPTIVE_THINKING", "CLAUDE_CODE_DISABLE_AUTO_MEMORY"]' "$base"
            jq --exit-status '[.autoMode.allow[] | split(":")[0]] == ["$defaults", "Read-Only Inspection", "Credential Presence Checks", "Working-Tree Edits From Bash"]' "$base"
            jq --exit-status '.permissions.deny | index("AskUserQuestion") != null' "$base"
            touch $out
          '';

          personalGuide = pkgs.runCommand "dotfiles-personal-guide" { } ''
            base=${./claude/base}
            overlay=${./claude/personal}
            personal=${rulesDirectory personalConfiguration}
            gated=${rulesDirectory personalGatedConfiguration}
            impersonal=${rulesDirectory defaultConfiguration}

            loaded_base_topics="$(ls "$base/guide" | grep --invert-match --line-regexp --regexp=evals.md --regexp=external-apis.md --regexp=observability.md)"
            expected_topics="$(printf '%s\n' "$loaded_base_topics" on-demand.md | sort)"
            [ "$(ls "$personal/guide" | sort)" = "$expected_topics" ]
            diff --recursive "$base/rules" "$personal/base"
            diff --recursive "$overlay/rules" "$personal/overlay"

            cmp "$personal/guide/naming.md" "$base/guide/naming.md"
            cmp "$personal/guide/comments.md" "$overlay/replacements/comments.md"
            cmp "$personal/guide/cleanup-reach.md" "$overlay/replacements/cleanup-reach.md"
            errors_topic="$(cat "$base/guide/errors.md")"$'\n\n'"$(cat "$overlay/guide/errors.md")"
            [ "$(cat "$personal/guide/errors.md")" = "$errors_topic" ]

            cleanup_limit='nything wider is proposed, not performed'
            if grep --quiet --dereference-recursive --fixed-strings "$cleanup_limit" "$personal"; then
              printf 'the personal guide still confines cleanup to what a change touches\n' >&2
              exit 1
            fi
            limited_topics="$(grep --dereference-recursive --files-with-matches --fixed-strings "$cleanup_limit" "$impersonal")"
            [ "$limited_topics" = "$impersonal/guide/cleanup-reach.md" ]

            base_git_topic="$(cat "$base/guide/git.md")"
            personal_git_topic="$(cat "$personal/guide/git.md")"
            [[ "$personal_git_topic" == "$base_git_topic"$'\n\n- **'* ]]
            landing_rule='**Landing your work on the default branch of my repositories is upkeep'
            merge_gate='**Merging is gated on my go-ahead'
            private_rule="$(cat "$overlay/guide/git.md")"
            grep --quiet --fixed-strings -- "$private_rule" "$personal/guide/git.md"
            grep --quiet --fixed-strings -- "$private_rule" "$gated/guide/git.md"
            grep --quiet --fixed-strings "$landing_rule" "$personal/guide/git.md"
            grep --quiet --fixed-strings "$merge_gate" "$gated/guide/git.md"
            if grep --quiet --fixed-strings "$merge_gate" "$personal/guide/git.md"; then
              printf 'the personal guide carries the merge gate it turns off\n' >&2
              exit 1
            fi
            if grep --quiet --fixed-strings "$landing_rule" "$gated/guide/git.md"; then
              printf 'the gated guide carries the rule that landing on the default branch is upkeep\n' >&2
              exit 1
            fi

            for rust_rule in "$personal"/overlay/rust/*.md; do
              [ "$(head --lines=1 "$rust_rule")" = "---" ]
              grep --quiet --line-regexp --fixed-strings '  - "**/*.rs"' "$rust_rule"
            done

            personal_bullets="$(cat "$overlay"/guide/*.md "$overlay"/replacements/*.md "$overlay"/rules/rust/*.md | grep --extended-regexp '^- \*\*')"
            personal_bullets="$personal_bullets"$'\n'"$(grep --fixed-strings "$landing_rule" "$personal/guide/git.md")"
            while IFS= read -r bullet; do
              grep --quiet --dereference-recursive --fixed-strings -- "$bullet" "$personal"
              if grep --quiet --dereference-recursive --fixed-strings -- "$bullet" "$impersonal"; then
                printf 'claudeHome.personal.enable = false writes the personal overlay line %s into the guide\n' "$bullet" >&2
                exit 1
              fi
            done <<< "$personal_bullets"
            touch $out
          '';

          mergeApproval = pkgs.runCommand "dotfiles-merge-approval" { nativeBuildInputs = [ pkgs.jq ]; } ''
            base_git_topic=${./claude/base/guide/git.md}
            gated=${rulesDirectory defaultConfiguration}
            ungated=${rulesDirectory mergeApprovalOffConfiguration}
            gated_home=${claudeHomeFiles defaultConfiguration}
            ungated_home=${claudeHomeFiles mergeApprovalOffConfiguration}
            bash "$gated_home/bin/compose-settings" gated "$gated_home/base" "$gated_home/overlay"
            bash "$ungated_home/bin/compose-settings" ungated "$ungated_home/base" "$ungated_home/overlay"

            [[ "$(cat "$gated/guide/git.md")" == "$(cat "$base_git_topic")"$'\n\n- **Merging is gated on my go-ahead, every time.**'* ]]
            jq --exit-status '.permissions.ask | index("Bash(gh pr merge:*)") != null' gated/settings.json

            cmp "$ungated/guide/git.md" "$base_git_topic"
            if grep --quiet --extended-regexp '^- \*\*[^*]*[Mm]erg' "$ungated/guide/git.md"; then
              printf 'the ungated guide still carries a bullet leading with merging\n' >&2
              exit 1
            fi
            jq --exit-status '[.permissions.ask[] | select(contains("gh pr merge"))] == []' ungated/settings.json
            touch $out
          '';

          onDemandTopics = pkgs.runCommand "dotfiles-on-demand-topics" { } ''
            base=${./claude/base/guide}
            personal_home=${claudeHomeFiles personalConfiguration}
            impersonal_home=${claudeHomeFiles defaultConfiguration}
            loaded=$personal_home/rules/dotfiles/guide
            impersonal_loaded=$impersonal_home/rules/dotfiles/guide

            [ "$(ls "$personal_home/on-demand")" = $'evals.md\nexternal-apis.md\nobservability.md' ]
            for topic_file in "$personal_home"/on-demand/*.md; do
              file_name="$(basename "$topic_file")"
              cmp "$topic_file" "$base/$file_name"
              [ ! -e "$loaded/$file_name" ]
              grep --quiet --fixed-strings "\`~/.claude/on-demand/$file_name\`" "$loaded/on-demand.md"
              cmp "$impersonal_loaded/$file_name" "$base/$file_name"
            done
            [ ! -e "$impersonal_home/on-demand" ]
            [ ! -e "$impersonal_loaded/on-demand.md" ]

            extended_home=${claudeHomeFiles onDemandTopicExtendedConfiguration}
            extended_topic="$(cat "$base/observability.md")"$'\n\n- A rule of the machine'"'"'s own.'
            [ "$(cat "$extended_home/on-demand/observability.md")" = "$extended_topic" ]
            [ ! -e "$extended_home/rules/dotfiles/guide/observability.md" ]

            pointer_topic=${rulesDirectory pointerExtendedConfiguration}/guide/on-demand.md
            extended_pointer="$(cat ${./claude/personal/guide/on-demand.md})"$'\n- A pointer of the machine'"'"'s own.'
            [ "$(grep --invert-match '^$' "$pointer_topic")" = "$(grep --invert-match '^$' <<< "$extended_pointer")" ]

            all_loaded_home=${claudeHomeFiles allTopicsLoadedConfiguration}
            [ "$(ls "$all_loaded_home/rules/dotfiles/guide")" = "$(ls "$base")" ]
            [ ! -e "$all_loaded_home/on-demand" ]
            touch $out
          '';

          overlayTopics = pkgs.runCommand "dotfiles-overlay-topics" { } ''
            replaced=${rulesDirectory commentsReplacedConfiguration}
            [ "$(cat "$replaced/guide/comments.md")" = $'# Comments\n\n- Write none.' ]
            introduced=${rulesDirectory introducedTopicConfiguration}
            [ "$(cat "$introduced/guide/machines.md")" = $'# Machines\n\n- One.' ]
            touch $out
          '';

          joinedGuideReplacement =
            pkgs.runCommand "dotfiles-joined-guide-replacement" { nativeBuildInputs = [ pkgs.jq ]; }
              ''
                export HOME=$TMPDIR/home
                claude_home=$HOME/.claude
                home_files=${claudeHomeFiles personalConfiguration}
                bash ${./claude}/bin/compose "$claude_home" ${./claude}/base
                [ -e "$claude_home/CLAUDE.md" ]
                [ -e "$claude_home/rules/base" ]
                mkdir "$claude_home/overlay"
                for linked in base bin overlay/settings.json rules/dotfiles; do
                  ln --symbolic "$home_files/$linked" "$claude_home/$linked"
                done

                run() { "$@"; }
                ${personalConfiguration.config.home.activation.composeClaudeHome.data}

                [ "$(cd "$claude_home" && find . -type f)" = ./settings.json ]
                [ "$(ls "$claude_home/rules")" = dotfiles ]
                cmp "$claude_home/rules/dotfiles/guide/naming.md" ${./claude/base/guide/naming.md}
                jq --exit-status '.enabledPlugins | has("dotfiles@dotfiles") and has("splice@splice")' "$claude_home/settings.json"
                touch $out
              '';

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
