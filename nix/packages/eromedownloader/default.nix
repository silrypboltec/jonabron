{ pkgs ? import <nixpkgs> {} }:
let
  pythonWrapped = pkgs.python3.withPackages (ps: [
    ps.pip
    ps.beautifulsoup4
    ps.requests
    ps.rich
  ]);
in
pkgs.stdenv.mkDerivation rec {
  pname = "eromedownloader";
  version = "1.0.5";
  src = pkgs.fetchFromGitHub {
    owner = "Lysagxra";
    repo = "EromeDownloader";
    rev = "df5ba78cb9575b62c5b3b4e59ae28d5cd89ef94a";
    sha256 = "sha256-SqSOlhej7u+bAyvamcexBiferI++Eqs1JW0VHpLakJ0=";
  };
  extraPkgs = [
    pythonWrapped
  ];
  dontBuild = true;
  dontFixup = true;
  installPhase = ''
    runHook preInstall

    mkdir -p $out/share $out/bin
    cp -r $src $out/share/EromeDownloader

    cat <<'EOF' > $out/bin/erome
    #!${pkgs.runtimeShell}

    exec ${pythonWrapped}/bin/python3 $out/share/EromeDownloader/main.py "$@"
    EOF

    substituteInPlace $out/bin/erome \
      --replace '${pkgs.runtimeShell}' "${pkgs.runtimeShell}" \
      --replace '${pythonWrapped}' "${pythonWrapped}" \
      --replace '$out' "$out"

    chmod a+x $out/bin/erome
    runHook postInstall
  '';
  meta = with pkgs.lib; {
    description = "Efficient downloader for Erome";
    license = licenses.gpl3Plus;
    mainProgram = "erome";
    platforms = platforms.linux;
    maintainers = [
      maintainers.silrypboltec
    ];
  };
}
