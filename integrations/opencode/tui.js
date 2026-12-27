// blood-spell OpenCode TUI plugin: live underline of misspelled words in the prompt.
// Self-contained: uses nspell + dictionary-en (no blood-spell binary needed).
// Reads the prompt textarea from OpenTUI's renderable tree (traits.role === "prompt"),
// tokenizes like blood-spell, and adds underlined text highlights in the theme's
// error color. The prompt text is never modified. Ctrl+Alt+S toggles on/off.
import nspell from "nspell";
import dictionaryEn from "dictionary-en";
import { readFileSync } from "node:fs";

const TITLE = "blood-spell";
const STYLE_NAME = "blood-spell-misspelled";
const REF = 4242;
const POLL_MS = 150;

// --- tokenizer (mirrors main.blood: skips paths, vars, mentions, camelCase, acronyms, digits)
const isUpper = (b) => b >= 65 && b <= 90;
const isAlpha = (b) => (b >= 97 && b <= 122) || isUpper(b);
const isDigit = (b) => b >= 48 && b <= 57;
const isWordByte = (b) => isAlpha(b) || b === 39;

function tokenSpans(text) {
  const out = [];
  const n = text.length;
  let i = 0;
  while (i < n) {
    if (!isAlpha(text.charCodeAt(i))) {
      i += 1;
      continue;
    }
    const start = i;
    let camel = false;
    let allUpper = true;
    while (i < n && isWordByte(text.charCodeAt(i))) {
      const c = text.charCodeAt(i);
      if (i > start && isUpper(c)) camel = true;
      if (!isUpper(c)) allUpper = false;
      i += 1;
    }
    const prev = start > 0 ? text.charCodeAt(start - 1) : -1;
    const next = i < n ? text.charCodeAt(i) : -1;
    const prevSkip = prev === 47 || prev === 36 || prev === 64 || prev === 95 || prev === 46 || isDigit(prev);
    const nextSkip = next === 47 || next === 95 || isDigit(next);
    if (prevSkip || nextSkip || camel || allUpper) continue;
    let s = start;
    let e = i;
    while (s + 1 < e && text.charCodeAt(s) === 39) s += 1;
    while (e > s + 1 && text.charCodeAt(e - 1) === 39) e -= 1;
    if (s < e) {
      out.push({ start: s, end: e, word: text.slice(s, e).toLowerCase() });
    }
  }
  return out;
}

function loadPersonalWords() {
  const home = process.env.HOME ?? "";
  const dir = process.env.XDG_CONFIG_HOME || `${home}/.config`;
  const path = `${dir}/blood-spell/words.add`;
  try {
    const words = new Set();
    for (const line of readFileSync(path, "utf8").split("\n")) {
      const w = line.trim().toLowerCase();
      if (w) words.add(w);
    }
    return words;
  } catch {
    return new Set();
  }
}

function findPrompts(node, out = [], depth = 0) {
  if (!node || depth > 60) return out;
  if (typeof node.plainText === "string") {
    if (node.traits?.role === "prompt" || (typeof node.id === "string" && node.id.startsWith("textarea-"))) {
      out.push(node);
      return out;
    }
  }
  let kids = [];
  try {
    kids = node.getChildren?.() ?? [];
  } catch {}
  if (Array.isArray(kids)) {
    for (const kid of kids) findPrompts(kid, out, depth + 1);
  }
  return out;
}

export default {
  id: "blood-spell.tui",
  async setup(context) {
    const spell = nspell(dictionaryEn);
    const personal = loadPersonalWords();
    let enabled = true;
    let styleId;
    let current;
    const checkedText = new WeakMap();
    let areas = [];

    function styleFor(area) {
      const style = area.syntaxStyle;
      if (!style) return undefined;
      if (styleId === undefined) {
        const color = context.theme?.text?.feedback?.error?.base ?? "#ff5555";
        styleId = style.registerStyle(STYLE_NAME, { fg: color, underline: true });
      }
      return styleId;
    }

    function clear(area) {
      if (!area) return;
      try {
        area.removeHighlightsByRef(REF);
      } catch {}
    }

    function checkSpans(text) {
      const bad = [];
      for (const t of tokenSpans(text)) {
        if (personal.has(t.word)) continue;
        const result = spell.spell(t.word);
        if (!result.correct) bad.push(t);
      }
      return bad;
    }

    function apply(area, spans) {
      if (!area || !enabled) return;
      const id = styleFor(area);
      if (id === undefined) return;
      for (const s of spans) {
        area.addHighlightByCharRange({ start: s.start, end: s.end, styleId: id, hlRef: REF });
      }
    }

    function refresh(area, text) {
      clear(area);
      if (!enabled || !text.trim()) return;
      try {
        apply(area, checkSpans(text));
      } catch {}
    }

    function clearAll() {
      for (const a of areas) clear(a);
    }

    function scan() {
      areas = findPrompts(context.renderer.root);
      if (areas.length === 0) return;
      current = areas.find((a) => a.focused) ?? areas[0];
      if (!enabled) return;
      for (const a of areas) {
        const text = a.plainText ?? "";
        if (checkedText.get(a) === text) continue;
        checkedText.set(a, text);
        refresh(a, text);
      }
    }

    scan();
    const scanTimer = setInterval(scan, POLL_MS);
    scanTimer.unref?.();

    context.keymap.layer(() => ({
      mode: "global",
      priority: 60,
      commands: [
        {
          id: "blood-spell.toggle",
          title: "Toggle spellcheck underline (blood-spell)",
          group: "Prompt",
          palette: true,
          bind: "ctrl+alt+s",
          run: () => {
            enabled = !enabled;
            if (!enabled) {
              clearAll();
              context.ui.toast.show({ title: TITLE, message: "Spellcheck off", variant: "info", duration: 1500 });
            } else {
              for (const a of areas) checkedText.delete(a);
              scan();
              context.ui.toast.show({ title: TITLE, message: "Spellcheck on", variant: "success", duration: 1500 });
            }
          },
        },
      ],
    }));

    return () => {
      clearInterval(scanTimer);
      clearAll();
    };
  },
};
