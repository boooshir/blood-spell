# blood-spell

Fast spellchecker written in [Blood](https://blood-lang.org). Uses the system
`libhunspell` in-process — no `hunspell` process spawn per check, no bundled
wordlist. Press a key in your shell prompt, get misspelled words on demand.

```
$ echo "please fix teh recieve bug, runs are fine" | blood-spell
teh
recieve
```

Skips paths, `$vars`, `@mentions`, camelCase, acronyms, and digit-glued words.
Personal words live in `~/.config/blood-spell/words.add` (one word per line).

## Install

### Binary only (end users, no Blood toolchain)

Needs the system hunspell library and an English dictionary:

```sh
sudo pacman -S hunspell hunspell-en_us          # Arch
sudo apt install libhunspell-1.7-0 hunspell-en-us  # Debian/Ubuntu
```

Then run the installer — it downloads the prebuilt binary for your
architecture, verifies its checksum, installs it, and adds the `Ctrl+T`
keybind to your shell config (Fish function file, or a marked block in
`.zshrc`/`.bashrc`):

```sh
curl -fsSL https://raw.githubusercontent.com/boooshir/blood-spell/master/install.sh | sh
# options: --prefix DIR (default ~/.local), --version TAG, --from-file PATH,
#          --repo OWNER/REPO (default boooshir/blood-spell, for forks)
```

Uninstall: `./uninstall.sh` (add `--purge` to also delete personal words).

### From source (maintainers, needs Blood)

```sh
sudo pacman -S hunspell hunspell-en_us blood   # blood: your toolchain install
./install.sh --from-source
```

Manual build, equivalent:

```sh
cd ~/DEVELOPMENT/BLOOD/spellcheck
blood check && blood test
blood build -o blood-spell
mkdir -p ~/.local/bin ~/.config/blood-spell
install -m755 blood-spell ~/.local/bin/blood-spell
touch ~/.config/blood-spell/words.add
```

Verify:

```sh
echo "teh quick runs" | blood-spell   # prints: teh
```

Other languages: install the matching `hunspell-<lang>` package and point
`BLOOD_SPELL_AFF` / `BLOOD_SPELL_DIC` at its files, e.g.
`BLOOD_SPELL_DIC=/usr/share/hunspell/fr_FR.dic blood-spell`.

## Shell keybind (on-demand check of the current line)

Install it automatically — `init` writes the Fish function file and marked
blocks in `.zshrc`/`.bashrc` for whichever shells you use (the installer
above already ran it for you):

```sh
blood-spell init                 # all detected shells
blood-spell init --shell zsh     # one shell only: fish | zsh | bash
blood-spell init --print         # print snippets, change nothing (manual path)
```

Then open a new shell tab and press `Ctrl+T`: type a line, see bad words.
Nothing is edited. Manual snippet-by-snippet setup, if you prefer it:

### Fish — `~/.config/fish/functions/blood_spell_check.fish`, then `bind \ct blood_spell_check`

```fish
function blood_spell_check
    set -l bad (commandline --current-buffer | blood-spell)
    if test -n "$bad"
        echo "Misspelled: $bad" >&2
    else
        echo "No misspellings" >&2
    end
    commandline -f repaint
end
```

### Zsh — in `~/.zshrc`

```zsh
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
```

### Bash — in `~/.bashrc`

```bash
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
```

All three bind `Ctrl+T`: type a line, press it, see bad words. Nothing is edited.

> Note: these check the shell line. Inside a full-screen TUI (OpenCode, Pi,
> Claude Code, Codex) the shell does not own the keyboard — see daemon mode.

## Update

```sh
blood-spell update --check   # compare installed vs latest release
blood-spell update           # download latest release, verify, reinstall
```

`update` resolves the running binary's prefix and re-runs the installer for
it, so custom `--prefix` installs stay put. Shell blocks are idempotent and
`words.add` is kept.

## TUI integrations (OpenCode, Pi)

Inside a full-screen TUI the shell does not own the keyboard, so these
plugins draw the check directly in the prompt: misspelled words get a live
underline in the theme's error color (red). Input text is checked only —
nothing is edited or corrected.

### OpenCode (self-contained, no `blood-spell` binary)

Ships its own checker: `nspell` + `dictionary-en`, vendored via npm.

```sh
cd integrations/opencode && npm install --omit=dev
mkdir -p ~/.config/opencode/plugins/blood-spell
cp -r tui.js package.json package-lock.json node_modules ~/.config/opencode/plugins/blood-spell/
```

Add `"./plugins/blood-spell"` to the `plugins` array in
`~/.config/opencode/cli.json`. The plugin polls the prompt textarea, checks it
in-process, and applies underlined highlights via OpenTUI's edit buffer.
`Ctrl+Alt+S` toggles it on/off. It also reads personal words from
`~/.config/blood-spell/words.add`.

The prompt textarea is read from OpenTUI's renderable tree, since the public
plugin API exposes no prompt text (tested on OpenCode 2.6.7).

### Pi (needs `blood-spell` on `PATH`)

```sh
cp integrations/pi/blood-spell.ts ~/.pi/agent/extensions/blood-spell.ts
```

Auto-discovered on next start (or `/reload`). Replaces the editor with a
`CustomEditor` subclass that underlines misspelled words with the theme's
error color as you type.

## Daemon mode (for TUI plugins: OpenCode, Pi, …)

```sh
blood-spell --serve
```

Loads the dictionary once, then answers per line on stdin:

```
→ please fix teh recieve bug
← teh recieve
→ runs running quickly
←
```

Startup ~25 ms once; each query ~0.03 ms. A TUI plugin keeps one daemon
process, writes the prompt line, reads bad words back, updates display.
No plugin ships yet — this protocol is the interface it will consume.

## One-shot mode

```sh
echo "text" | blood-spell        # stdin
blood-spell prompt.txt           # file argument
blood-spell --spans              # "start,end" byte ranges per misspelled word
```

Exit code is always `0` on success. Missing dictionary prints an error to
stderr and exits without output.

## Releasing (maintainers)

End users never install Blood — they download release binaries. To cut one:

1. Bump `version` in `package.blood` and `VERSION` in `main.blood`.
2. `blood check && blood test && blood lint`
3. Build per architecture (`--target` for cross builds):
   `blood build --release -o blood-spell-linux-x86_64`
4. `sha256sum blood-spell-linux-* > checksums.txt`
5. `gh release create vX.Y.Z blood-spell-linux-* checksums.txt`

`install.sh` resolves the latest release, downloads
`blood-spell-linux-<arch>`, and verifies it against `checksums.txt`.

## Development

```sh
blood check   # typecheck
blood test    # includes libhunspell affix test (needs en_US dictionary)
blood build -o blood-spell
blood lint
```
