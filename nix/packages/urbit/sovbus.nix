{ pkgs ? import <nixpkgs> {} }:
pkgs.stdenv.mkDerivation rec {
  name = "urbit-sovbus";
  pname = "sovbus";
  version = "5.0";
  src = ./sovbus;

  dontUnpack = true;
  dontBuild = true;

  installPhase = ''
    runHook preInstall
    install -Dm755 "$src" "$out/bin/sovbus"
    cat <<EOF > $out/bin/sovrun
#!/usr/bin/env bash

$out/bin/sovbus --loom 33 --snap-time 25 "$@"
EOF
    chmod 755 "$out/bin/sovrun"
    runHook postInstall
  '';

  meta = with pkgs.lib; {
    name = "Urbit Sovbus";
    homepage = "https://github.com/yapishu/vere/tree/review/noun-runtime";
    changelog = "https://github.com/yapishu/vere/blob/review/noun-runtime/benches.md";
    description = "Optimized Developer Build of Urbit: A clean slate OS for the 21st Century.";
    longDescription = "An implementation of the Urbit Runtime: Noun Runtime";
    platforms = [
      "x86_64-linux"
    ];
    maintainers = [
      maintainers.silrypboltec
    ];
    license = licenses.mit;
    sourceProvenance = with sourceTypes; [
      binaryNativeCode
    ];
    mainProgram = "sovbus";
  };
}
