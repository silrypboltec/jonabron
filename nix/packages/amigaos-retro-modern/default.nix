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
