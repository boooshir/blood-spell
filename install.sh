#!/bin/sh
# blood-spell installer: downloads a prebuilt release binary (no Blood needed).
# Usage: install.sh [--prefix DIR] [--repo OWNER/REPO] [--version TAG]
#                  [--from-file PATH] [--from-source]
set -eu

PREFIX="${HOME}/.local"
REPO="${BLOOD_SPELL_REPO:-}"
VERSION="${BLOOD_SPELL_VERSION:-latest}"
FROM_FILE=""
FROM_SOURCE=0
RELEASE_BASE="${BLOOD_SPELL_RELEASE_BASE:-}"

while [ $# -gt 0 ]; do
    case "$1" in
        --prefix) PREFIX="$2"; shift 2 ;;
        --repo) REPO="$2"; shift 2 ;;
        --version) VERSION="$2"; shift 2 ;;
        --from-file) FROM_FILE="$2"; shift 2 ;;
        --from-source) FROM_SOURCE=1; shift ;;
        *) echo "install.sh: unknown flag: $1" >&2; exit 2 ;;
    esac
done

CONFIG_DIR="${XDG_CONFIG_HOME:-${HOME}/.config}/blood-spell"
MARKER_BEGIN='# >>> blood-spell >>>'
MARKER_END='# <<< blood-spell <<<'

die() { echo "install.sh: $*" >&2; exit 1; }

# --- asset name for this OS/arch -------------------------------------------------
case "$(uname -s)" in
    Linux) OS=linux ;;
    *) die "unsupported OS: $(uname -s) (Linux only for now)" ;;
esac
case "$(uname -m)" in
    x86_64|amd64) ARCH=x86_64 ;;
    aarch64|arm64) ARCH=aarch64 ;;
    *) die "unsupported architecture: $(uname -m)" ;;
esac
ASSET="blood-spell-${OS}-${ARCH}"

TMPDIR_WORK="$(mktemp -d)"
trap 'rm -rf "$TMPDIR_WORK"' EXIT
BIN="${TMPDIR_WORK}/${ASSET}"

fetch() { # fetch URL DEST
    if command -v curl >/dev/null 2>&1; then
        curl -fsSL "$1" -o "$2"
    elif command -v wget >/dev/null 2>&1; then
        wget -q "$1" -O "$2"
    else
        die "need curl or wget to download"
    fi
}

# --- obtain binary ----------------------------------------------------------------
if [ -n "$FROM_FILE" ]; then
    [ -f "$FROM_FILE" ] || die "no such file: $FROM_FILE"
    cp "$FROM_FILE" "$BIN"
elif [ "$FROM_SOURCE" = 1 ]; then
    command -v blood >/dev/null 2>&1 || die "Blood toolchain not found in PATH (needed for --from-source)"
    SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
    [ -f "${SCRIPT_DIR}/main.blood" ] || die "--from-source must run from a blood-spell checkout"
    ( cd "$SCRIPT_DIR" && blood check && blood test && blood build -o "${BIN}" )
else
    if [ -z "$RELEASE_BASE" ]; then
        if [ -z "$REPO" ]; then
            SCRIPT_DIR="$(cd "$(dirname "$0")" 2>/dev/null && pwd || echo .)"
            REMOTE="$(git -C "$SCRIPT_DIR" remote get-url origin 2>/dev/null || true)"
            case "$REMOTE" in
                *github.com[:/]*)
                    REPO="$(printf %s "$REMOTE" | sed -E 's#.*github\.com[:/]##; s#\.git$##')" ;;
            esac
        fi
        [ -n "$REPO" ] || die "pass --repo OWNER/REPO (or set BLOOD_SPELL_REPO)"
        if [ "$VERSION" = latest ]; then
            VERSION="$(fetch "https://api.github.com/repos/${REPO}/releases/latest" "${TMPDIR_WORK}/rel.json" && sed -n 's/.*"tag_name": *"\([^"]*\)".*/\1/p' "${TMPDIR_WORK}/rel.json" | head -n1)"
            [ -n "$VERSION" ] || die "could not resolve latest release for ${REPO}"
        fi
        RELEASE_BASE="https://github.com/${REPO}/releases/download/${VERSION}"
    fi
    fetch "${RELEASE_BASE}/${ASSET}" "$BIN" || die "download failed: ${RELEASE_BASE}/${ASSET}"
    fetch "${RELEASE_BASE}/checksums.txt" "${TMPDIR_WORK}/checksums.txt" || die "download failed: checksums.txt"
    ( cd "$TMPDIR_WORK" && grep " ${ASSET}\$" checksums.txt | sha256sum -c - >/dev/null ) \
        || die "checksum mismatch for ${ASSET} — aborting"
fi
chmod +x "$BIN"

# --- dependency checks (before touching the prefix) -------------------------------
DIC="${BLOOD_SPELL_DIC:-/usr/share/hunspell/en_US.dic}"
if [ ! -f "$DIC" ]; then
    die "hunspell dictionary not found at ${DIC}
  Arch:  sudo pacman -S hunspell hunspell-en_us
  Debian: sudo apt install hunspell-en-us
  Or set BLOOD_SPELL_DIC=/path/to/your.dic (with matching .aff)"
fi
if command -v ldd >/dev/null 2>&1; then
    if ldd "$BIN" 2>/dev/null | grep -q "libhunspell.*not found"; then
        die "libhunspell not found. Install hunspell (Arch: pacman -S hunspell, Debian: apt install libhunspell-1.7-0)"
    fi
fi

# --- install binary + config --------------------------------------------------------
mkdir -p "${PREFIX}/bin" "$CONFIG_DIR"
install -m755 "$BIN" "${PREFIX}/bin/blood-spell"
[ -f "${CONFIG_DIR}/words.add" ] || touch "${CONFIG_DIR}/words.add"

# --- shell integration --------------------------------------------------------------
FISH_FN="${XDG_CONFIG_HOME:-${HOME}/.config}/fish/functions/blood_spell_check.fish"
if [ -d "${XDG_CONFIG_HOME:-${HOME}/.config}/fish" ]; then
    mkdir -p "$(dirname "$FISH_FN")"
    cat > "$FISH_FN" <<'FISH'
function blood_spell_check
    set -l bad (commandline --current-buffer | blood-spell)
    if test -n "$bad"
        echo "Misspelled: $bad" >&2
    else
        echo "No misspellings" >&2
    end
    commandline -f repaint
end
FISH
    echo "fish: installed ${FISH_FN} (bind Ctrl+T)"
fi

append_block() { # append_block RC_FILE SNIPPET_FILE
    [ -f "$1" ] || return 0
    grep -q "${MARKER_BEGIN}" "$1" && return 0
    { printf '\n%s\n' "$MARKER_BEGIN"; cat "$2"; printf '%s\n' "$MARKER_END"; } >> "$1"
    echo "$3: added blood-spell block to $1 (Ctrl+T)"
}

SNIP="${TMPDIR_WORK}/snippet.sh"
cat > "$SNIP" <<'ZSH'
blood_spell_check() {
  local bad
  bad=$(print -rn -- "$BUFFER" | blood-spell)
  if [[ -n "$bad" ]]; then
    zle -M "Misspelled: $bad"
  else
    zle -M "No misspellings"
  fi
}
zle -N blood_spell_check
bindkey '^T' blood_spell_check
ZSH
append_block "${HOME}/.zshrc" "$SNIP" "zsh"

cat > "$SNIP" <<'BASH'
blood_spell_check() {
  local bad
  bad=$(printf %s "$READLINE_LINE" | blood-spell)
  if [[ -n "$bad" ]]; then
    printf '\nMisspelled: %s\n' "$bad" >&2
  else
    printf '\nNo misspellings\n' >&2
  fi
}
bind -x '"\C-t": blood_spell_check'
BASH
append_block "${HOME}/.bashrc" "$SNIP" "bash"

echo "blood-spell installed: ${PREFIX}/bin/blood-spell"
"${PREFIX}/bin/blood-spell" --version || true
echo "Personal words: ${CONFIG_DIR}/words.add"
