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

Arch Linux:

```sh
sudo pacman -S hunspell hunspell-en_us blood   # blood: your toolchain install
```

Build and install the binary:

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
```

Exit code is always `0` on success. Missing dictionary prints an error to
stderr and exits without output.

## Development

```sh
blood check   # typecheck
blood test    # includes libhunspell affix test (needs en_US dictionary)
blood build -o blood-spell
blood lint
```
