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
      excerpt,
      splice,
      meter,
    }:
    let
      systems = [
        "aarch64-darwin"
        "x86_64-darwin"
        "aarch64-linux"
        "x86_64-linux"
      ];
      forEachSystem = nixpkgs.lib.genAttrs systems;

      pluginToolModules = import ./plugin-tools.nix { inherit excerpt splice meter; };

      ownMarketplace = (builtins.fromJSON (builtins.readFile ./.claude-plugin/marketplace.json)).name;

      # Every plugin the base layer enables from another repository's
      # marketplace, by name, with its marketplace dropped. A plugin from this
      # repository's own marketplace ships in this tree and is held to no binary.
      basePluginNames =
        let
          baseSettings = builtins.fromJSON (builtins.readFile ./claude/base/settings.json);
          enabledPlugins = nixpkgs.lib.filterAttrs (_: enabled: enabled) baseSettings.enabledPlugins;
          isForeign = id: !(nixpkgs.lib.hasSuffix "@${ownMarketplace}" id);
          pluginIds = builtins.filter isForeign (builtins.attrNames enabledPlugins);
        in
        map (id: builtins.head (nixpkgs.lib.splitString "@" id)) pluginIds;
      pluginsWithoutTools = builtins.filter (
        name: !(builtins.hasAttr name pluginToolModules)
      ) basePluginNames;
      pluginsWithTools = builtins.filter (name: builtins.hasAttr name pluginToolModules) basePluginNames;

      baseMarketplaces =
        (builtins.fromJSON (builtins.readFile ./claude/base/settings.json)).extraKnownMarketplaces;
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
          # Claude Code is unfree, and the plugin check runs it.
          unfreePkgs = import nixpkgs {
            inherit system;
            config.allowUnfreePredicate = package: nixpkgs.lib.getName package == "claude-code";
          };
          homeConfiguration =
            module:
            home-manager.lib.homeManagerConfiguration {
              inherit pkgs;
              modules = [
                module
                (checkHome pkgs)
              ];
            };
          activationPackage = module: (homeConfiguration module).activationPackage;
          overlaySettingsFile =
            module: (homeConfiguration module).config.home.file.".claude/overlay/settings.json".source;
          personalModule = {
            imports = [ self.homeManagerModules.default ];
            claudeHome.personal.enable = true;
          };
          personalGatedModule = moduleWith {
            claudeHome.personal.enable = true;
            claudeHome.mergeApproval.enable = true;
          };
          personalElsewhereModule = moduleWith {
            claudeHome.personal.enable = true;
            claudeHome.personal.histraCheckout = "/srv/histra";
          };
          checkHomeDirectory = (checkHome pkgs).home.homeDirectory;
          mergeApprovalOffModule = {
            imports = [ self.homeManagerModules.default ];
            claudeHome.mergeApproval.enable = false;
          };
          overlayGitGuidePath = ".claude/overlay/guide/git.md";
          overlayCommentsReplacementPath = ".claude/overlay/replacements/comments.md";
          overlayRustRulePath = ".claude/overlay/rules/rust/comments.md";
          commentsReplacedModule = moduleWith {
            claudeHome.overlay.replacements.comments = "# Comments\n\n- Write none.";
          };
          homeFiles = module: (homeConfiguration module).config.home.file;
          # The overlay layer exactly as activation links it into a home.
          overlayLayer = module: "${(homeConfiguration module).config.home-files}/.claude/overlay";
          # home-manager throws on reading any part of a configuration whose
          # assertions fail, and a conflict between two home.file sources throws
          # only once that file's source is read, so a refusal is observable only
          # as a generation whose files fail to evaluate, and each refused module
          # is paired with an accepted one differing only in the definition under
          # test.
          evaluates = module: (builtins.tryEval (homeConfiguration module).config.home-files.drvPath).success;
          moduleWith = definitions: {
            imports = [
              self.homeManagerModules.default
              definitions
            ];
          };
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
          # Builds every package and the generated files, so a module that
          # evaluates but links a missing path or a broken package fails here.
          module = activationPackage self.homeManagerModules.default;

          # The personal overlay's settings are the personal settings' alone: a
          # machine that enables them gets the dotfiles and histra plugins, the histra
          # read verbs' allow entries, and the auto-mode entries through its
          # overlay, and no merge ask entry unless it turns the gate back on; the
          # base layer and a machine that does not enable them carry none of it.
          personal = pkgs.runCommand "dotfiles-personal" { nativeBuildInputs = [ pkgs.jq ]; } ''
            personal=${overlaySettingsFile personalModule}
            jq --exit-status '.enabledPlugins["dotfiles@dotfiles"] == true' "$personal"
            jq --exit-status '.extraKnownMarketplaces.dotfiles.source.repo == "Danglebary/dotfiles"' "$personal"
            jq --exit-status '.enabledPlugins["histra@histra"] == true' "$personal"
            jq --exit-status '.enabledPlugins["histra-tui@histra"] == true' "$personal"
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

            jq --exit-status '.permissions.ask | index("Bash(gh pr merge:*)") != null' ${overlaySettingsFile personalGatedModule}
            jq --exit-status '.extraKnownMarketplaces.histra.source.path == "/srv/histra"' ${overlaySettingsFile personalElsewhereModule}

            impersonal=${overlaySettingsFile self.homeManagerModules.default}
            jq --exit-status '.enabledPlugins // {} | has("dotfiles@dotfiles") | not' "$impersonal"
            jq --exit-status '.enabledPlugins // {} | has("histra@histra") | not' "$impersonal"
            jq --exit-status '.enabledPlugins // {} | has("histra-tui@histra") | not' "$impersonal"
            jq --exit-status '.extraKnownMarketplaces // {} | has("histra") | not' "$impersonal"
            jq --exit-status 'has("autoMode") | not' "$impersonal"
            jq --exit-status '[.permissions.allow[]? | select(startswith("Bash(pirr "))] == []' "$impersonal"
            jq --exit-status '[.permissions.allow[]? | select(startswith("Bash(histra "))] == []' "$impersonal"
            jq --exit-status '.enabledPlugins | has("dotfiles@dotfiles") | not' ${./claude/base/settings.json}
            jq --exit-status '.enabledPlugins | has("histra@histra") | not' ${./claude/base/settings.json}
            jq --exit-status '.enabledPlugins | has("histra-tui@histra") | not' ${./claude/base/settings.json}
            jq --exit-status '[.permissions.allow[]? | select(startswith("Bash(pirr "))] == []' ${./claude/base/settings.json}
            jq --exit-status '[.permissions.allow[]? | select(startswith("Bash(histra "))] == []' ${./claude/base/settings.json}
            jq --exit-status '.extraKnownMarketplaces | has("dotfiles") | not' ${./claude/base/settings.json}
            jq --exit-status '.extraKnownMarketplaces | has("histra") | not' ${./claude/base/settings.json}
            jq --exit-status '.permissions.deny | index("AskUserQuestion") != null' ${./claude/base/settings.json}
            touch $out
          '';

          personalGuide =
            if builtins.hasAttr overlayCommentsReplacementPath (homeFiles self.homeManagerModules.default) then
              throw "claudeHome.personal.enable = false still writes ~/${overlayCommentsReplacementPath}."
            else if builtins.hasAttr overlayRustRulePath (homeFiles self.homeManagerModules.default) then
              throw "claudeHome.personal.enable = false still writes ~/${overlayRustRulePath}."
            else
              pkgs.runCommand "dotfiles-personal-guide" { nativeBuildInputs = [ pkgs.jq ]; } ''
                overlay=${overlayLayer personalModule}
                bash ${./claude/bin}/compose personal ${./claude/base} "$overlay"
                bash ${./claude/bin}/compose gated ${./claude/base} ${overlayLayer personalGatedModule}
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

                bash ${./claude/bin}/compose impersonal ${./claude/base} ${overlayLayer self.homeManagerModules.default}
                if [ -e impersonal/topics/machines.md ]; then
                  printf 'claudeHome.personal.enable = false composes the Machines topic\n' >&2
                  exit 1
                fi
                personal_bullets="$(cat "$overlay/guide/git.md" "$overlay/guide/machines.md" "$overlay/replacements/comments.md" "$rust_rule" | grep --extended-regexp '^- \*\*')"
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

          # The merge gate is the overlay's alone: the base layer composed with
          # the overlay the default module links carries the go-ahead rule at the
          # end of the Git topic and its ask entry, and composed with the overlay
          # of a machine that turns the option off carries no bullet leading with
          # merging and no ask entry naming gh pr merge.
          mergeApproval =
            if builtins.hasAttr overlayGitGuidePath (homeFiles mergeApprovalOffModule) then
              throw "claudeHome.mergeApproval.enable = false still writes ~/${overlayGitGuidePath}."
            else
              pkgs.runCommand "dotfiles-merge-approval" { nativeBuildInputs = [ pkgs.jq ]; } ''
                gated_overlay=${overlayLayer self.homeManagerModules.default}
                bash ${./claude/bin}/compose gated ${./claude/base} "$gated_overlay"
                bash ${./claude/bin}/compose ungated ${./claude/base} ${overlayLayer mergeApprovalOffModule}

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

          # A replacement the module writes composes in place of the base's
          # topic, and the manifest records it as the overlay's.
          overlayReplacement =
            if !(builtins.hasAttr overlayCommentsReplacementPath (homeFiles commentsReplacedModule)) then
              throw "claudeHome.overlay.replacements.comments does not write ~/${overlayCommentsReplacementPath}."
            else
              pkgs.runCommand "dotfiles-overlay-replacement" { nativeBuildInputs = [ pkgs.jq ]; } ''
                overlay=${overlayLayer commentsReplacedModule}
                bash ${./claude/bin}/compose composed ${./claude/base} "$overlay"

                [ "$(cat composed/topics/comments.md)" = "$(cat "$overlay/replacements/comments.md")" ]
                jq --exit-status '.topics[] | select(.name == "comments") | .layers == ["overlay"]' composed/manifest.json
                jq --exit-status '.topics[] | select(.name == "comments") | .replacements | map(.layer) == ["overlay"]' composed/manifest.json
                touch $out
              '';

          overlayRefusals =
            if rejectedAccepted != [ ] then
              throw "The module refuses the accepted side of ${builtins.concatStringsSep ", " rejectedAccepted}."
            else if acceptedRefused != [ ] then
              throw "The module accepts ${builtins.concatStringsSep ", " acceptedRefused}."
            else
              pkgs.runCommand "dotfiles-overlay-refusals" { } "touch $out";

          # The plugin tools are imported alone by a configuration that composes
          # ~/.claude itself, so they build without the default module, and a
          # plugin the base layer enables with no binary among them fails here.
          pluginTools =
            if pluginsWithoutTools == [ ] then
              activationPackage self.homeManagerModules.pluginTools
            else
              throw "claude/base/settings.json enables ${builtins.concatStringsSep ", " pluginsWithoutTools}, which plugin-tools.nix carries no binary for.";

          # A plugin whose binary this flake pins installs from its marketplace at
          # the tag that released that binary, so the skills and hooks it ships
          # describe the binary installed beside them.
          pluginRefs =
            if pluginRefMismatches system == [ ] then
              pkgs.runCommand "dotfiles-plugin-refs" { } "touch $out"
            else
              throw "claude/base/settings.json installs ${builtins.concatStringsSep ", " (pluginRefMismatches system)}.";

          # The scripts start with `#!/usr/bin/env bash`, which the build
          # sandbox lacks, so the suite runs against a copy with its
          # interpreters patched to store paths.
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
            nixfmt --check ${self}/*.nix
            touch $out
          '';

          # Claude Code's own check of the marketplace and the plugin it offers,
          # with warnings failing it. Claude Code writes state under HOME, which
          # the sandbox leaves unwritable.
          plugin =
            unfreePkgs.runCommand "dotfiles-plugin" { nativeBuildInputs = [ unfreePkgs.claude-code ]; }
              ''
                export HOME=$TMPDIR
                claude plugin validate --strict ${self}
                claude plugin validate --strict ${self}/claude/plugin
                touch $out
              '';
        };
    in
    {
      homeManagerModules.default = import ./home.nix {
        inherit nixpkgs;
        inherit (self.homeManagerModules) pluginTools;
      };
      homeManagerModules.pluginTools = {
        imports = builtins.attrValues pluginToolModules;
      };

      checks = forEachSystem checksFor;

      formatter = forEachSystem (system: nixpkgs.legacyPackages.${system}.nixfmt);
    };
}
