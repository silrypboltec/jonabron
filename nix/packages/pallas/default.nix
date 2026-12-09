
{ pkgs ? import <nixpkgs> {} }:
let
  lmdbCompat = pkgs.runCommand "lmdb-compat" {
    nativeBuildInputs = [ pkgs.patchelf ];
  } ''
    mkdir -p $out/lib
    cp ${pkgs.lmdb.out}/lib/liblmdb.so $out/lib/liblmdb.so.0
    chmod u+w $out/lib/liblmdb.so.0
    patchelf --set-soname liblmdb.so.0 \
      $out/lib/liblmdb.so.0
  '';
in
pkgs.stdenv.mkDerivation rec {
  pname = "pallas";
  version = "1.0";
  src = pkgs.fetchurl {
    url = "https://pallas-binaries.nyc3.cdn.digitaloceanspaces.com/linux_x86_64/pallas";
    sha256 = "sha256-SvApGS/RQ4TT/DxxUo3o3UKqPHfJuUqRowQerMWorg0=";
  };
  dontUnpack = true;
  dontBuild = true;
  nativeBuildInputs = with pkgs; [
    autoPatchelfHook
  ];
  buildInputs = with pkgs; [
    glibc
    gmp
    libz
    zlib
    lmdbCompat
  ];
  installPhase = ''
    runHook preInstall
    install -m755 -D $src $out/bin/${pname}
    runHook postInstall
  '';
  postInstall = ''
    addAutoPatchelfSearchPath ${lmdbCompat}/lib
  '';
  passthru.updateScript = ./update-bin.sh;
  meta = with pkgs.lib; {
    homepage = "https://github.com/operating-function/pallas"; # Alt. https://opfn.gitbook.io/pallas
    description = "An event sourced, purely functional application platform.";
    platforms = [
      "x86_64-linux"
    ];
    maintainers = [
      maintainers.silrypboltec
    ];
    license = licenses.gpl3Plus;
    sourceProvenance = with sourceTypes; [
      binaryNativeCode
    ];
    mainProgram = "pallas";
  };
}
