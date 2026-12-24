{
  config,
  lib,
  pkgs,
  ...
}:

let
  inherit (lib) mkDefault;

  historyLinesMax = 10000;
  isDarwin = pkgs.stdenv.hostPlatform.isDarwin;
in
{
  options.shellHome.enable = lib.mkOption {
    type = lib.types.bool;
    default = false;
    description = ''
      Whether home-manager writes this machine's shell startup files: a command
      history of ${toString historyLinesMax} lines that saves a command repeated in a row
      once, the aliases l, ll, and a colored ls, and direnv with nix-direnv. It
      configures bash on Linux and zsh on macOS, and a machine whose user runs
      the other shell sets programs.bash.enable and programs.zsh.enable itself.
      Every value is a default, so a machine's own value for the same
      home-manager option wins, an alias's through home.shellAliases.
      home-manager stops an activation that would replace a file it did not
      write, so a machine holding shell startup files of its own, such as
      ~/.bashrc or ~/.zshrc, moves them aside first.
    '';
  };

  config = lib.mkIf config.shellHome.enable {
    home.shellAliases = {
      l = mkDefault "ls -alh";
      ll = mkDefault "ls -l";
      ls = mkDefault "ls --color=auto";
    };

    programs.bash = {
      enable = mkDefault (!isDarwin);
      enableCompletion = mkDefault true;
      historyControl = mkDefault [ "ignoredups" ];
      historyFileSize = mkDefault historyLinesMax;
      historySize = mkDefault historyLinesMax;
      shellOptions = mkDefault [ "histappend" ];
    };

    programs.zsh = {
      enable = mkDefault isDarwin;
      enableCompletion = mkDefault true;
      history = {
        append = mkDefault true;
        extended = mkDefault false;
        ignoreDups = mkDefault true;
        ignoreSpace = mkDefault false;
        save = mkDefault historyLinesMax;
        share = mkDefault false;
        size = mkDefault historyLinesMax;
      };
    };

    programs.direnv = {
      enable = mkDefault true;
      enableBashIntegration = mkDefault true;
      enableZshIntegration = mkDefault true;
      nix-direnv.enable = mkDefault true;
    };
  };
}
