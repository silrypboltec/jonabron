{ pkgs ? import <nixpkgs> {} }:
import ./mkAkuten.nix { inherit pkgs; } ./package.AKUTEN
