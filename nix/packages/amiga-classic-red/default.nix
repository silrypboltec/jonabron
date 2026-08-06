{
  lib,
  stdenvNoCC,
  clickgen,
  python3Packages,
}:

stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "amiga-classic-red";
  version = "1.0.0";
  src = ./files;
  nativeBuildInputs = [
    clickgen
    python3Packages.attrs
  ];

  installPhase = ''
    runHook preInstall
    mkdir -p $out/share/icons/Amiga-Classic-Red
    cp -r $src/* $out/share/icons/Amiga-Classic-Red/
    runHook postInstall
  '';

  meta = {
    description = "Amiga Cursor in Classic Red Style";
    homepage = "https://store.kde.org/p/999732/";
    license = lib.licenses.gpl3Plus;
    maintainers = with lib.maintainers; [ librepup ];
    platforms = lib.platforms.linux;
  };
})
