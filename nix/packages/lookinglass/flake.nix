{
  description = "lookinglass: desktop wrapper for Urbit's localhost web apps";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    jonabron.url = "github:silrypboltec/jonabron";
  };

  outputs =
    {
      self,
      nixpkgs,
      jonabron,
    }:
    let
      systems = [ "x86_64-linux" ];
      forAllSystems = nixpkgs.lib.genAttrs systems;
    in
    {
      packages = forAllSystems (system: rec {
        lookinglass = import ./default.nix {
          pkgs = nixpkgs.legacyPackages.${system};
          inherit (jonabron.packages.${system}) sovbus;
        };
        default = lookinglass;
      });
    };
}
