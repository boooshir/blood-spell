// blood-spell Pi extension: live underline of misspelled words in the prompt editor.
// Replaces the editor component with a CustomEditor subclass that underlines
// misspelled words via ANSI underline codes. Text is never modified.
import { CustomEditor } from "@earendil-works/pi-coding-agent";
import { spawn } from "node:child_process";

function checkText(text: string): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const child = spawn("blood-spell", [], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) return reject(new Error(err.trim() || `blood-spell exited ${code}`));
      resolve(out.split("\n").map((s) => s.trim().toLowerCase()).filter(Boolean));
    });
    child.stdin.end(text);
  });
}

// Map visible characters of an ANSI line back to raw string indices,
// remembering the active SGR state at each character so it can be restored.
function highlightLine(line: string, bad: Set<string>, errorSgr: string): string {
  let visible = "";
  const map: number[] = [];
  const states: string[] = [];
  let active = "";
  let i = 0;
  while (i < line.length) {
    if (line[i] === "\x1b") {
      const rest = line.slice(i);
      const csi = /^\x1b\[[0-9;:?]*[ -/]*[@-~]/.exec(rest);
      if (csi) {
        if (csi[0].endsWith("m")) active = csi[0];
        i += csi[0].length;
        continue;
      }
      const osc = /^\x1b\][^\x07]*\x07/.exec(rest);
      if (osc) {
        i += osc[0].length;
        continue;
      }
      i += 1;
      continue;
    }
    visible += line[i];
    map.push(i);
    states.push(active);
    i += 1;
  }
  const inserts: Array<[number, string]> = [];
  const re = /[A-Za-z][A-Za-z']*/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(visible))) {
    const word = m[0].replace(/^'+|'+$/g, "").toLowerCase();
    if (!word || !bad.has(word)) continue;
    const startRaw = map[m.index];
    const endRaw = map[m.index + m[0].length - 1] + 1;
    const restore = states[m.index] || "\x1b[0m";
    inserts.push([startRaw, `\x1b[4m${errorSgr}`]);
    inserts.push([endRaw, `\x1b[24m${restore}`]);
  }
  if (inserts.length === 0) return line;
  inserts.sort((a, b) => b[0] - a[0]);
  let out = line;
  for (const [pos, seq] of inserts) out = out.slice(0, pos) + seq + out.slice(pos);
  return out;
}

class SpellEditor extends CustomEditor {
  private bad = new Set<string>();
  private timer?: ReturnType<typeof setTimeout>;
  private checking = false;
  private dirty = false;
  private errorSgr: string;

  constructor(tui: any, theme: any, keybindings: any, errorSgr = "\x1b[31m") {
    super(tui, theme, keybindings);
    this.errorSgr = errorSgr;
    this.schedule();
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.check(), 120);
  }

  private async check(): Promise<void> {
    if (this.checking) {
      this.dirty = true;
      return;
    }
    this.checking = true;
    try {
      const text = this.getText();
      let next = new Set<string>();
      if (text.trim()) {
        try {
          next = new Set(await checkText(text));
        } catch {
          next = this.bad;
        }
      }
      let changed = next.size !== this.bad.size;
      if (!changed) {
        for (const w of next) {
          if (!this.bad.has(w)) {
            changed = true;
            break;
          }
        }
      }
      if (changed) {
        this.bad = next;
        this.tui.requestRender();
      }
    } finally {
      this.checking = false;
      if (this.dirty) {
        this.dirty = false;
        this.schedule();
      }
    }
  }

  handleInput(data: string): void {
    super.handleInput(data);
    this.schedule();
  }

  render(width: number): string[] {
    const lines = super.render(width);
    if (this.bad.size === 0) return lines;
    return lines.map((line) => highlightLine(line, this.bad, this.errorSgr));
  }
}

function errorSgrFrom(theme: any): string {
  try {
    const sample = theme.fg("error", "X");
    const idx = sample.indexOf("X");
    if (idx > 0) return sample.slice(0, idx);
  } catch {}
  return "\x1b[31m";
}

export default function (pi: any) {
  pi.on("session_start", (_event: any, ctx: any) => {
    const errorSgr = errorSgrFrom(ctx.ui.theme);
    ctx.ui.setEditorComponent((tui: any, theme: any, keybindings: any) => new SpellEditor(tui, theme, keybindings, errorSgr));
  });
}
