{
  lib,
  stdenvNoCC,
  clickgen,
  python3Packages,
}:

stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "amigaos-retro-modern";
  version = "1.0.0";
  src = ./files;
  nativeBuildInputs = [
    clickgen
    python3Packages.attrs
  ];

  installPhase = ''
    runHook preInstall

    mkdir -p "$out/share/icons/AmigaOS Retro-Modern"
    cp -r $src/* "$out/share/icons/AmigaOS Retro-Modern"/

    # Plasma Fix
    cp $src/files/cursors/size_fdiag "$out/share/icons/AmigaOS Retro-Modern"/cursors/nw-resize 2>/dev/null || true
    cp $src/files/cursors/size_fdiag "$out/share/icons/AmigaOS Retro-Modern"/cursors/se-resize 2>/dev/null || true
    cp $src/files/cursors/size_bdiag "$out/share/icons/AmigaOS Retro-Modern"/cursors/ne-resize 2>/dev/null || true
    cp $src/files/cursors/size_bdiag "$out/share/icons/AmigaOS Retro-Modern"/cursors/sw-resize 2>/dev/null || true
    cp $src/files/cursors/default "$out/share/icons/AmigaOS Retro-Modern"/cursors/size-hor 2>/dev/null || true
    cp $src/files/cursors/default "$out/share/icons/AmigaOS Retro-Modern"/cursors/size-ver 2>/dev/null || true
    cp $src/files/cursors/openhand "$out/share/icons/AmigaOS Retro-Modern"/cursors/grab 2>/dev/null || true

    runHook postInstall
  '';

  meta = {
    description = "Amiga Cursor in Retro-Modern Style";
    homepage = "https://www.opendesktop.org/p/999414/";
    license = lib.licenses.gpl3Plus;
    maintainers = with lib.maintainers; [ librepup ];
    platforms = lib.platforms.linux;
  };
})
