{
  excerpt,
  meter,
  splice,
  ...
}:

let
  toolModule =
    tool:
    { pkgs, ... }:
    {
      home.packages = [ tool.packages.${pkgs.stdenv.hostPlatform.system}.default ];
    };
in
{
  excerpt = toolModule excerpt;
  meter = toolModule meter;
  splice = toolModule splice;
}
