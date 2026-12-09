{ pkgs ? import <nixpkgs> { } }:
let
  python = pkgs.python3.withPackages (ps: [
    ps.cairosvg
  ]);
in
pkgs.stdenvNoCC.mkDerivation {
  pname = "urbit-sigil";
  version = "0.1.0";
  src = ./urbit-sigil.py;
  dontUnpack = true;
  installPhase = ''
    runHook preInstall
    install -Dm755 $src $out/bin/urbit-sigil
    substituteInPlace $out/bin/urbit-sigil \
      --replace-fail "#!/usr/bin/env python3" "#!${python}/bin/python3"
    runHook postInstall
  '';
  meta = with pkgs.lib; {
    description = "Generate Urbit sigils (galaxy/star/planet) as PNG, offline";
    license = licenses.mit;
    mainProgram = "urbit-sigil";
    platforms = platforms.linux;
  };
}
