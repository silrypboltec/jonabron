{ pkgs ? import <nixpkgs> {} }:
let
  pname = "realm";
  version = "0.0.13";
  src = pkgs.fetchurl {
    url = "https://github.com/infosovereignstack/realm/releases/download/v${version}/Realm-${version}.AppImage";
    hash = "sha256-clYJLpJjP5YqSpoEqggWCbdFi1g+XJnLMqdY9auLRXU=";
  };
  meta = {
    description = "Realm revived on current Urbit (Tlon chat, %trunk party lines, %pals)";
    homepage = "https://github.com/infosovereignstack/realm";
    license = {
      fullName = "Holium ";
      spdxId = "Holium";
      url = "https://github.com/infosovereignstack/realm/blob/phase0/LICENSE";
      free = false;
      redistributable = false;
    };
    sourceProvenance = with pkgs.lib.sourceTypes; [
      binaryNativeCode
    ];
    maintainers = with pkgs.lib.maintainers; [
      silrypboltec
    ];
    mainProgram = "realm";
    platforms = [
      "x86_64-linux"
    ];
  };
  passthru.updateScript = ./update.sh;
  appimageContents = pkgs.appimageTools.extract {
    inherit pname version src;
    postExtract = ''
      find -L "$out" -type f -executable -exec \
        patchelf --set-interpreter "${pkgs.stdenv.cc.bintools.dynamicLinker}" {} + 2>/dev/null || true
      '';
  };
  runtimeLibs = with pkgs; [
    libGL
    mesa
    alsa-lib-with-plugins
    at-spi2-atk
    cairo
    cups.lib
    dbus.lib
    expat
    glib
    gtk3
    libgbm
    libudev-zero
    libx11
    libxcb
    libxcomposite
    libxdamage
    libxext
    libxfixes
    libxkbcommon
    libxrandr
    nspr
    nss
    pango
    icu
    zlib
    stdenv.cc.cc.lib
    openssl
    ncurses
  ];
in
pkgs.appimageTools.wrapAppImage {
  inherit pname version meta passthru;
  src = appimageContents;
  extraPkgs = pkgs: runtimeLibs;
  extraInstallCommands = ''
    . ${pkgs.makeWrapper}/nix-support/setup-hook
    install -m 444 -D ${appimageContents}/${pname}.desktop -t $out/share/applications
    substituteInPlace $out/share/applications/${pname}.desktop \
      --replace-fail 'Exec=AppRun --no-sandbox' 'Exec=${pname} --no-sandbox'
    wrapProgram $out/bin/${pname} \
      --prefix LD_LIBRARY_PATH : "${pkgs.lib.makeLibraryPath runtimeLibs}"
    for i in 16 32 48 64 96 128 256 512 1024; do
      install -D ${appimageContents}/${pname}.png $out/share/icons/hicolor/''${i}x$i/apps/${pname}.png
    done
  '';
}
