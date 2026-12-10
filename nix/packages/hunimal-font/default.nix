{ pkgs ? import <nixpkgs> {} }:
rec {
  mkFont = { name, files }: pkgs.stdenv.mkDerivation {
    inherit name;
    version = "1.0";
    src = builtins.path {
      path = ./files;
      name = "${name}-src";
      filter = (path: type:
        let
          filename = baseNameOf path;
        in
          builtins.elem filename files
      );
    };
    meta = with pkgs.lib; {
      description = "Hunimal (Base-100) Font";
      homepage = "https://github.com/silrypboltec/jonabron";
      maintainers = [ maintainers.librepup ];
      license = licenses.gpl3Plus;
    };
    dontBuild = true;
    installPhase = ''
      mkdir -p $out/share/fonts/truetype
      cp -v $src/HunimalSansv1.5.ttf $out/share/fonts/truetype
    '';
  };
  hunimal = mkFont {
    name = "Hunimal";
    files = [
      "HunimalSansv1.5.ttf"
    ];
  };
  default = hunimal;
}
