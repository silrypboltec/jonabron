{ pkgs ? import <nixpkgs> {} }:
let
  pname = "grok-bot";

  # Pinned release: pure, reproducible, no network at evaluation time.
  pinned = {
    version = "1.11.1";
    src = pkgs.fetchurl {
      url = "https://downloads.cursor.com/grokbot/stable/67ecf8bbbfe86f0920c3e9f52850c082312efed2/linux/x64/Grok_Bot_1.11.1.AppImage";
      hash = "sha256-c4GoTfOvbzVqac3n8Ky0Kd74HIPsHbI/Ksk+aLS2mvs=";
    };
  };

  # Latest release, resolved at evaluation time (impure; needs network and --impure).
  # Lazy: only evaluated when grok-bot-impure is actually built.
  latest = let
    api = builtins.fromJSON (builtins.readFile (builtins.fetchurl {
      name = "grok-bot-latest.json";
      url = "https://api2.cursor.sh/updates/api/download/stable/linux-x64/sand";
    }));
  in {
    inherit (api) version;
    src = pkgs.fetchurl {
      url = api.downloadUrl;
      sha256 = builtins.hashFile "sha256" (builtins.fetchurl {
        name = "grok-bot-${api.version}.AppImage";
        url = api.downloadUrl;
      });
    };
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
  mkGrokBot = { version, src }:
    let
      appimageContents = pkgs.appimageTools.extract {
        inherit pname version src;
        postExtract = ''
          find -L "$out" -type f -executable -exec \
            patchelf --set-interpreter "${pkgs.stdenv.cc.bintools.dynamicLinker}" {} + 2>/dev/null || true
          '';
      };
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
  };
in
{
  grok-bot = mkGrokBot pinned;
  grok-bot-impure = mkGrokBot latest;
}
