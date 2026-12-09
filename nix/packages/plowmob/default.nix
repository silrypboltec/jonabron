{ pkgs ? import <nixpkgs> {} }:
pkgs.stdenv.mkDerivation rec {
  pname = "plowmob";
  version = "1.0";
  src = ./files;
  nativeBuildInputs = with pkgs; [
    makeWrapper
  ];
  installPhase = ''
    mkdir -p $out/bin $out/share/applications
    cp $src/script.sh $out/bin/plowmob
    cp $src/try.sh $out/bin/try-plowmob
    wrapProgram $out/bin/plowmob \
      --prefix PATH : ${pkgs.lib.makeBinPath [
        pkgs.bash
        pkgs.nix
        pkgs.jq
        pkgs.gum
        pkgs.gnugrep
        pkgs.gnused
        pkgs.nps
        pkgs.cached-nix-shell
      ]}
    wrapProgram $out/bin/try-plowmob \
      --prefix PATH : ${pkgs.lib.makeBinPath [
        pkgs.bash
        pkgs.nix
        pkgs.jq
        pkgs.gum
        pkgs.gnugrep
        pkgs.gnused
        pkgs.nps
        pkgs.cached-nix-shell
      ]}
    chmod a+x $out/bin/*

    cp ${pkgs.makeDesktopItem {
      name = pname;
      desktopName = "Plowmob";
      exec = "plowmob";
      icon = "plowmob";
      terminal = true;
      categories = [ "System" "X-Utilities" ];
    }}/share/applications/* $out/share/applications/

    runHook postInstall
  '';
  meta = with pkgs.lib;  {
    homepage = "https://github.com/silrypboltec/jonabron";
    description = "NixOS Package Search and Interactive Try-Out Script.";
    platforms = [
      "x86_64-linux"
    ];
    maintainers = [
      maintainers.silrypboltec
    ];
    license = licenses.gpl3Plus;
    mainProgram = "plowmob";
  };
}
