{ pkgs ? import <nixpkgs> {} }:
let
  pythonEnv = pkgs.python313.withPackages (ps: [
    ps.pip
    ps.setuptools
    ps.wheel
    ps.requests
  ]);
in
pkgs.stdenv.mkDerivation rec {
  pname = "walletinfo";
  version = "1.0";

  src = ./files;

  nativeBuildInputs = with pkgs; [
    makeWrapper
  ];

  buildInputs = [
    pythonEnv
    pkgs.gcc
  ];

  dontBuild = true;
  buildCommand = let
    script = pkgs.writeShellApplication {
      name = pname;
      runtimeInputs = [
        pythonEnv
        pkgs.makeWrapper
      ];
      text = ''
        exec ${pythonEnv}/bin/python3 ${./files/main.py} "$@"
      '';
    };
    desktopEntry = pkgs.makeDesktopItem {
      name = pname;
      desktopName = pname;
      exec = "${script}/bin/${pname} %f";
      terminal = true;
    };
  in ''
    runHook preInstall
    mkdir -p $out/bin $out/share/applications $out/etc
    cp ${script}/bin/walletinfo $out/bin/walletinfo
    cp ${desktopEntry}/share/applications/walletinfo.desktop $out/share/applications/walletinfo.desktop
    cp ${./files/main.py} $out/etc/walletinfo.py
    runHook postInstall
  '';
  meta = with pkgs.lib; {
    description = "CLI Tool for Crypto Wallet Information";
    platforms = platforms.linux;
  };
}
