{
  lib,
  stdenv,
  python3,
  fetchFromGitHub,
  runtimeShell,
}:
let
  pythonEnv = python3.withPackages (ps: with ps; [
    beautifulsoup4
    croniter
    dateparser
    feedparser
    ipython
    pathlib2
    python-crontab
    requests
    rich
    urllib3
    w3lib
  ]);
in
stdenv.mkDerivation {
  pname = "erome";
  version = "1.0.5";

  src = fetchFromGitHub {
    owner = "Lysagxra";
    repo = "EromeDownloader";
    rev = "df5ba78cb9575b62c5b3b4e59ae28d5cd89ef94a";
    hash = "sha256-SqSOlhej7u+bAyvamcexBiferI++Eqs1JW0VHpLakJ0=";
    fetchSubmodules = true;
  };
  dontBuild = true;
  installPhase = ''
    mkdir -p "$out/share/erome" "$out/bin"
    cp -r . "$out/share/erome"

    cat > "$out/bin/erome" <<'EOF'
#!${runtimeShell}
main=${placeholder "out"}/share/erome/main.py
if [ "$1" = "--read" ]; then
  shift
  [ $# -gt 0 ] || { echo "erome: --read needs at least one URL" >&2; exit 2; }
  # The app reads ./URLs.txt and writes ./Downloads, so run in a temp dir
  # and point downloads back at the caller's directory.
  dest=$PWD
  tmp=$(mktemp -d) || exit 1
  trap 'rm -rf "$tmp"' EXIT
  printf '%s\n' "$@" > "$tmp/URLs.txt"
  cd "$tmp" || exit 1
  ${pythonEnv}/bin/python3 "$main" --custom-path "$dest"
  exit $?
fi
${pythonEnv}/bin/python3 "$main" "$@"
status=$?
for arg in "$@"; do
  case "$arg" in
    -h|--help)
      printf '\033[1;31mInformation:\033[39m Do not forget to add the '"'"'www'"'"' to your Links in the URLs.txt!\033[0m\n'
      break ;;
  esac
done
exit $status
EOF
    chmod +x "$out/bin/erome"
  '';
  meta = {
    description = "Efficient downloader for Erome";
    license = lib.licenses.gpl3Plus;
    mainProgram = "erome";
    platforms = lib.platforms.linux;
    maintainers = with lib.maintainers; [ silrypboltec ];
  };
}
