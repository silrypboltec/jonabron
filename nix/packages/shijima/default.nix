{
  pkgs ? import <nixpkgs> { },
}:
pkgs.stdenv.mkDerivation {
  pname = "shijima";
  version = "0.1.1";
  src = pkgs.lib.cleanSourceWith {
    src = ./.;
    filter =
      path: type:
      let
        n = baseNameOf path;
      in
      !(builtins.elem n [
        "build"
        "result"
        ".git"
        ".claude"
      ]);
  };

  nativeBuildInputs = with pkgs; [
    cmake
    ninja
    qt6.wrapQtAppsHook
  ];
  buildInputs = with pkgs; [
    qt6.qtbase
    qt6.qtdeclarative
    quickshell
  ];

  cmakeFlags = [ "-DSHIJIMA_HYPR_TESTS=OFF" ];

  # `shijima` runs launch.sh's command against the installed shell and QML plugin.
  postInstall = ''
    cat > $out/bin/shijima <<SH
    #!${pkgs.runtimeShell}
    QML_IMPORT_PATH=$out/lib/shijima-hypr/qml\''${QML_IMPORT_PATH:+:\$QML_IMPORT_PATH} \\
      exec ${pkgs.quickshell}/bin/qs -p $out/share/shijima-hypr/shell -n "\$@"
    SH
    chmod +x $out/bin/shijima
  '';
}
