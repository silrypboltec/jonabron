{
  description = "Shijima-QT Claude Workspace Flake";
  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
  };
  outputs =
    {
      self,
      nixpkgs,
      ...
    }:
    let
      systems = [ "x86_64-linux" ];
      forAllSystems = nixpkgs.lib.genAttrs systems;
    in
    {
      devShells = forAllSystems (
        system:
        let
          pkgs = import nixpkgs {
            inherit system;
            config.allowUnfree = true;
          };
        in
        {
          default = pkgs.mkShell {
            packages = with pkgs; [
              bun
              claude-code
              coreutils-full
              quickshell
              cmake
              glibc
              ninja
              qt6.qtbase
              qt6.qtdeclarative
              gccNGPackages.libstdcxx
              libgcc
              icu
              openssl
              curl
              glib
              libx11
              libxcb
              hyprland
            ];
            shellHook = ''
              exec ${pkgs.bashInteractive}/bin/bash
            '';
          };
        }
      );
    };
}
