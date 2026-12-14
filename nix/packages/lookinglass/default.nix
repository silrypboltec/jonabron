# `nix-build` uses the same pinned inputs as flake.nix, read from flake.lock.
{ lock ? builtins.fromJSON (builtins.readFile ./flake.lock)
, pkgs ? (
    let n = lock.nodes.${lock.nodes.root.inputs.nixpkgs}.locked;
    in import
      (builtins.fetchTarball {
        url = "https://github.com/${n.owner}/${n.repo}/archive/${n.rev}.tar.gz";
        sha256 = n.narHash;
      })
      { }
  )
, sovbus ? (
    let j = lock.nodes.${lock.nodes.root.inputs.jonabron}.locked;
    in (builtins.getFlake "github:${j.owner}/${j.repo}/${j.rev}?narHash=${j.narHash}")
    .packages.${pkgs.stdenv.hostPlatform.system}.sovbus
  )
}:

let
  inherit (pkgs) lib;
in
pkgs.buildNpmPackage {
  pname = "lookinglass";
  version = "0.1.5";
  src = lib.fileset.toSource {
    root = ./.;
    fileset = lib.fileset.unions [
      ./package.json
      ./package-lock.json
      ./vite.config.js
      ./src
      ./ui
      ./test
    ];
  };
  # The React UI (ui/) is built with Vite into dist/; Electron comes from nixpkgs.
  npmDepsHash = "sha256-TwbZBN7cLqEPflbKcSK2psYfG4LL9wruvHPcBOhcfI8=";
  dontNpmInstall = true;
  nativeBuildInputs = with pkgs; [
    makeWrapper
    copyDesktopItems
  ];
  nativeCheckInputs = with pkgs; [
    nodejs
  ];
  doCheck = true;
  checkPhase = ''
    runHook preCheck
    node --test test/*.test.js
    runHook postCheck
  '';
  installPhase = ''
    runHook preInstall
    mkdir -p $out/share/lookinglass
    cp -r package.json src dist $out/share/lookinglass/
    cp ${./urbitapps.md} $out/share/lookinglass/urbitapps.md
    makeWrapper ${lib.getExe pkgs.electron} $out/bin/lookinglass \
      --unset LD_LIBRARY_PATH \
      --suffix PATH : ${lib.makeBinPath [ pkgs.bash pkgs.util-linux ]} \
      --set-default LOOKINGLASS_SOVBUS ${sovbus}/bin/sovbus \
      --add-flags $out/share/lookinglass
    runHook postInstall
  '';
  desktopItems = [
    (pkgs.makeDesktopItem {
      name = "lookinglass";
      desktopName = "lookinglass";
      exec = "lookinglass";
      comment = "Urbit Wrapper and Interface for the new Generation.";
      categories = [ "Network" ];
    })
  ];
  passthru.company = "Fogbus Bismut Corporation";
  meta = {
    description = "Urbit Wrapper and Interface for the new Generation.";
    mainProgram = "lookinglass";
    maintaintainers = with lib; [
      maintainers.silrypboltec
    ];
    platforms = lib.platforms.linux;
    license = lib.licenses.gpl3Plus;
  };
}
