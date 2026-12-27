#!/bin/sh
# blood-spell uninstaller: removes exactly what install.sh added.
# Usage: uninstall.sh [--prefix DIR] [--purge]
set -eu

PREFIX="${HOME}/.local"
PURGE=0
while [ $# -gt 0 ]; do
    case "$1" in
        --prefix) PREFIX="$2"; shift 2 ;;
        --purge) PURGE=1; shift ;;
        *) echo "uninstall.sh: unknown flag: $1" >&2; exit 2 ;;
    esac
done

CONFIG_DIR="${XDG_CONFIG_HOME:-${HOME}/.config}/blood-spell"
MARKER_BEGIN='# >>> blood-spell >>>'
MARKER_END='# <<< blood-spell <<<'

rm -f "${PREFIX}/bin/blood-spell"
echo "removed ${PREFIX}/bin/blood-spell"

FISH_FN="${XDG_CONFIG_HOME:-${HOME}/.config}/fish/functions/blood_spell_check.fish"
if [ -f "$FISH_FN" ]; then
    rm -f "$FISH_FN"
    echo "removed ${FISH_FN}"
fi

strip_block() { # strip_block RC_FILE LABEL
    [ -f "$1" ] || return 0
    grep -q "${MARKER_BEGIN}" "$1" || return 0
    TMP="$(mktemp)"
    awk -v b="$MARKER_BEGIN" -v e="$MARKER_END" '
        $0 == b { skip = 1 }
        !skip { print }
        $0 == e { skip = 0 }
    ' "$1" > "$TMP"
    cat "$TMP" > "$1"
    rm -f "$TMP"
    echo "$2: removed blood-spell block from $1"
}
strip_block "${HOME}/.zshrc" "zsh"
strip_block "${HOME}/.bashrc" "bash"

if [ "$PURGE" = 1 ]; then
    rm -rf "$CONFIG_DIR"
    echo "purged ${CONFIG_DIR}"
else
    echo "kept ${CONFIG_DIR}/words.add (use --purge to remove)"
fi
echo "blood-spell uninstalled"
