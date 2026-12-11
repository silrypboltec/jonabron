{ pkgs ? import <nixpkgs> {} }:
let
  pname = "talon";
  version = "1.8.58";
  src = pkgs.fetchurl {
    url = "https://github.com/nisfeb/talon/releases/download/v${version}/Talon-x86_64.AppImage";
    hash = "sha256-xeaIP3/gslmN6BaRboAQVkJBUIKV85UrSNz1Yzi9hio=";
  };
  meta = {
    description = "Native chat client for Urbit — Android, Linux, macOS, Windows.";
    homepage = "https://talon.nisfeb.com/";
    license = {
      fullName = "PolyForm Noncommercial License 1.0.0";
      spdxId = "PolyForm-Noncommercial-1.0.0";
      url = "https://polyformproject.org";
      free = false;
      redistributable = false;
    };
    sourceProvenance = with pkgs.lib.sourceTypes; [
      binaryNativeCode
    ];
    maintainers = with pkgs.lib.maintainers; [
      silrypboltec
    ];
    mainProgram = "talon";
    platforms = [
      "x86_64-linux"
    ];
  };
  passthru.updateScript = ./update.sh;
  appimageContents = pkgs.appimageTools.extract {
    inherit pname version src;
    postExtract = ''
      find -L "$out" -type f \( -name "java" -o -name "jspawnhelper" \) -exec \
        patchelf --set-interpreter "${pkgs.stdenv.cc.bintools.dynamicLinker}" {} +
      find -L "$out" -type f -executable -exec \
        patchelf --set-interpreter "${pkgs.stdenv.cc.bintools.dynamicLinker}" {} + 2>/dev/null || true
      '';
  };
in
pkgs.appimageTools.wrapAppImage {
  inherit pname version meta passthru;
  src = appimageContents;
  extraPkgs = pkgs: with pkgs; [
    icu
    libvlc
    zlib
    stdenv.cc.cc.lib
    openssl
    ncurses
  ];
  extraInstallCommands = ''
    . ${pkgs.makeWrapper}/nix-support/setup-hook
    install -m 444 -D ${appimageContents}/${pname}.desktop -t $out/share/applications
    substituteInPlace $out/share/applications/${pname}.desktop \
      --replace-fail 'Exec=Talon' 'Exec=${pname}'
    wrapProgram $out/bin/${pname} \
      --set SKIKO_RENDER_API "SOFTWARE" \
      --set _JAVA_AWT_WM_NONREPARENTING "1" \
      --prefix LD_LIBRARY_PATH : "${pkgs.lib.makeLibraryPath [ pkgs.libvlc pkgs.zlib pkgs.stdenv.cc.cc.lib ]}" \
      --set VLC_PLUGIN_PATH "${pkgs.libvlc}/lib/vlc/plugins"
    for i in 16 32 48 64 96 128 256 512 1024; do
      install -D ${appimageContents}/${pname}.png $out/share/icons/hicolor/''${i}x$i/apps/${pname}.png
    done
  '';
}
