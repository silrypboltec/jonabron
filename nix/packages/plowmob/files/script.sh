#! /usr/bin/env bash

show_help() {
    cat <<'EOF'
Usage: plowmob [OPTIONS] QUERY...

Options:
  -h, --help          Show this help
  -b, --backend NAME  'nps' (default) or 'nix'
  -t, --try           Pipe output to Plowmob Try
EOF
}

totry=false
backend="nps"
terms=()

if [[ "$@" == "" ]] || [[ "$#" == "" ]]; then
    cat <<'EOF'
Error: No Arguments supplied.

Try: plowmob --help
EOF
    exit 1
fi

while (($#)); do
    case "$1" in
        -h|--help)
            show_help
            exit 0
            ;;
        -b|--backend)
            (($# >= 2)) || { echo "Error: $1 needs 'nps' or 'nix'." >&2; exit 2; }
            case "$2" in
                nps|nix)
                    backend="$2"
                    ;;
                *)
                    echo "Invalid Backend: $2" >&2
                    exit 2
                    ;;
            esac
            shift 2
            ;;
        -t|--try)
            totry=true
            shift
            ;;
        --)
            shift
            terms+=("$@")
            break
            ;;
        -*)
            echo "Unknown option: $1" >&2
            show_help >&2
            exit 2
            ;;
        *)
            terms+=("$1")
            shift
            ;;
    esac
done

((${#terms[@]})) || { show_help; exit 0; }
search="${terms[*]}"

flakes=false
nix config show 2>/dev/null \
    | grep \
          -qE 'experimental-features.*flakes' \
    && flakes=true

pick() {
    local input selection
    input=$(cat)
    [[ -n $input ]] || { echo "No results for: ${terms[*]}" >&2; return 1; }

    selection=$(gum filter \
                    --indicator="->" \
                    --header="Search Results" \
                    --placeholder="nixpkgs" <<<"$input") || return 1
    [[ -n $selection ]] || return 1

    if [[ "$totry" == "true" ]]; then
        printf '%s\n' "$selection" | try-plowmob
    else
        printf '%s\n' "$selection"
    fi
}

if [[ $backend == nps ]]; then
    extra=()
    $flakes && extra+=(-e=true)
    out=$(nps --quiet=true --flip=true -c=never --ignore-case \
              "${extra[@]}" "${terms[0]}" \
              | sed -E 's/ {3,}/ : /g')
    for t in "${terms[@]:1}"; do
        out=$(grep -iE -- "$t" <<<"$out")
    done
    pick <<<"$out"
else
    if $flakes; then
        nix search nixpkgs "${terms[@]}" --json 2>/dev/null \
            | jq -r 'to_entries[] | "\(.key | sub("^legacyPackages\\.[^.]+\\.";"")) : \(.value.description)"' \
            | pick
    else
        out=$(nix-env -qaP --description -f '<nixpkgs>' '.*' 2>/dev/null)
        for t in "${terms[@]}"; do
            out=$(grep -iE -- "$t" <<<"$out")
        done
        pick <<<"$out"
    fi
fi
