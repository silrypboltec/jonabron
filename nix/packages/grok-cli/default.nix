{ pkgs ? import <nixpkgs> {} }:
pkgs.buildNpmPackage rec {
  pname = "grok-cli";
  version = "0.0.33";

  src = pkgs.fetchFromGitHub {
    owner = "superagent-ai";
    repo = "grok-cli";
    tag = "@vibe-kit/grok-cli@${version}";
    hash = "sha256-4+be/H/LEMNxNTYHW7L4wDIKPm09yuYo4r08ZeBiJ4w=";
  };

  npmDepsHash = "sha256-Yl51fCnI3soQ4sGBg4dr+kVak8zYEkMTgyUKDaRK6N0=";

  nativeBuildInputs = with pkgs; [
    nodejs_latest
  ];


  passthru.tests = {
    help-command = pkgs.runCommand "grok-help-test" { } ''
      output="$(${pkgs.self.grok-cli}/bin/grok --help)"
      echo "$output" > $out

      echo "$output" | grep -Eq "Usage: grok.+"
    '';
  };

  meta = with pkgs.lib; {
    description = "Agentic CLI powered by xAI/Grok";
    homepage = "https://github.com/superagent-ai/grok-cli";
    license = licenses.mit;
    maintainers = [
      maintainers.silrypboltec
    ];
    mainProgram = "grok";
    platforms = platforms.all;
  };
}
