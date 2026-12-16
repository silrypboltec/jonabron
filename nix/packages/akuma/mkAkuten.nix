# Build a derivation from a package.AKUTEN file:
# variables -> attributes (dotted names nest), arrays -> lists, sh functions -> phases.
# Dependency arrays name attributes of pkgs. A "./path" src is relative to the file.
{ pkgs }: file:
let
  inherit (pkgs) lib;
  json = pkgs.runCommand "akuten.json" { } "${pkgs.python3}/bin/python3 ${./files/akuten} --json ${file} > $out";
  d = builtins.fromJSON (builtins.readFile json);
  depAttrs = [ "buildInputs" "nativeBuildInputs" "propagatedBuildInputs" "checkInputs" ];
  set = name: lib.setAttrByPath (lib.splitString "." name);
  conv = n: v:
    if n == "src" && lib.hasPrefix "./" v then builtins.dirOf file + "/${lib.removePrefix "./" v}"
    else if v == "true" then true
    else if v == "false" then false
    else v;
  dep = x: lib.attrByPath (lib.splitString "." x) (throw "akuten: pkgs.${x} not found") pkgs;
  attrs =
    lib.mapAttrsToList (n: v: set n (conv n v)) d.vars
    ++ lib.mapAttrsToList (n: l: set n (if lib.elem n depAttrs then map dep l else l)) d.arrays
    ++ lib.mapAttrsToList (n: f: set n f.body) d.fns;
in
pkgs.stdenv.mkDerivation (lib.foldl' lib.recursiveUpdate { } attrs)
