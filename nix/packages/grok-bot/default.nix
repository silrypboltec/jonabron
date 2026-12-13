{ pkgs ? import <nixpkgs> {} }:
let
  # Resolve the latest release at evaluation time (impure; needs network).
  # builtins.fetchurl without a hash is re-fetched after the tarball-ttl expires.
  api = builtins.fromJSON (builtins.readFile (builtins.fetchurl {
    name = "grok-bot-latest.json";
    url = "https://api2.cursor.sh/updates/api/download/stable/linux-x64/sand";
  }));
  pname = "grok-bot";
  version = api.version;
  # Download once unhashed to compute the sha256, then pin it in a fixed-output fetch.
  src = pkgs.fetchurl {
    url = api.downloadUrl;
    sha256 = builtins.hashFile "sha256" (builtins.fetchurl {
      name = "grok-bot-${api.version}.AppImage";
      url = api.downloadUrl;
    });
  };
  appimageContents = pkgs.appimageTools.extract {
    inherit pname version src;
    postExtract = ''
      find -L "$out" -type f -executable -exec \
        patchelf --set-interpreter "${pkgs.stdenv.cc.bintools.dynamicLinker}" {} + 2>/dev/null || true
      '';
  };
  passthru.updateScript = ./update.sh;
  meta = with pkgs.lib; {
    homepage = "https://grok.com/product/bot";
    description = "AI teammates that get work done.";
    platforms = [
      "x86_64-linux"
    ];
    maintainers = with maintainers; [
      silrypboltec
    ];
    sourceProvenance = with sourceTypes; [
      binaryNativeCode
    ];
    mainProgram = "grok-bot";
    license = licenses.unfree;
  };
  runtimeLibs = with pkgs; [
    zlib
    stdenv.cc.cc.lib
    xorg.libXtst
    xorg.libXScrnSaver
    libnotify
    gnome2.GConf
    libappindicator-gtk2
    libindicator-gtk2
    alsa-lib
    at-spi2-atk
    at-spi2-core
    cairo
    cups
    dbus
    expat
    glib
    gtk3
    libdrm
    libgbm
    libGL
    libxkbcommon
    nspr
    nss
    pango
    xorg.libxshmfence
    vulkan-loader
    systemd
    xorg.libX11
    xorg.libXcomposite
    xorg.libXdamage
    xorg.libXext
    xorg.libXfixes
    xorg.libXrandr
    xorg.libxcb
  ];
in
pkgs.appimageTools.wrapAppImage {
  inherit pname version meta passthru;
  src = appimageContents;
  nativeBuildInputs = with pkgs; [
    autoPatchelfHook
    makeShellWrapper
    icu
    openssl
  ];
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
