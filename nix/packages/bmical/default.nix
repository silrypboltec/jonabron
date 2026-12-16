{ pkgs ? import <nixpkgs> {} }:
pkgs.stdenv.mkDerivation {
  pname = "bmical";
  version = "0.1.0.0";
  src = ./files/app;
  nativeBuildInputs = [ pkgs.haskellPackages.ghc ];
  buildPhase = ''
    ghc -O1 -Wall -outputdir build -o bmical Main.hs
  '';
  installPhase = ''
    install -Dm755 bmical $out/bin/bmical
  '';
  meta = {
    description = "Calculate a person's weight in kg from height (cm) and BMI";
    license = pkgs.lib.licenses.gpl3Plus;
    mainProgram = "bmical";
  };
}
