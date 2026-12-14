// An agent's approval prompt (a permission prompt) as its terminal shows it, so the dialogue can
// offer it as choices (main.js approvalCard) instead of switching to the terminal (2026-12-13, at
// the person's request). Read from the screen: neither agent logs the prompt itself.
// As seen on Codex 0.177.4 and Claude Code 2.1.346:
//
//   Codex                                         Claude Code
//     Would you like to run the following          ──────────────────── (full-width rule)
//     command?                                      Bash command
//                                                   Create directory x
//     Environment: local                           ╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌
//     Reason: May I check the date…?                mkdir x
//                                                  ╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌
//     $ Get-Date
//                                                   Do you want to proceed?
//   › 1. Yes, proceed (y)                           ❯ 1. Yes
//     2. Yes, and don't ask again … (p)               2. Yes, and always allow …
//     3. No, and tell Codex … (esc)                   4. No
//
//     Press enter to confirm or esc to cancel       tab to amend · … · esc to cancel
//
// parseApproval(lines) takes the screen's last rows as text and returns null when they don't end
// in such a prompt (then the dialogue falls back to the terminal), else
//   { question, title, body, options: [{ label, key, index }], selected, sig }
// question: the line that asks (ends in "?"); title: a heading above it, or ""; body: the lines
// between, as on screen (the command, the reason). An option's key is its shortcut when the screen
// shows one ("y", "p", "esc"), else null: answerApproval() then moves the cursor to it and presses
// Enter. Codex's list scrolls when it's long, so its "No" can be out of view: an Esc choice is
// added when no option shown is one. sig tells one prompt from the next.

const OPTION = /^(\s*)([❯›>]\s*)?(\d{1,2})\.\s+(.*\S)\s*$/;
const SHORTCUT = /\s*\((esc|[a-z0-9])\)$/i;
const RULE = /^\s*─{8,}\s*$/;
const DASHES = /^\s*╌{8,}\s*$/;
const SCROLLS = /^\s*[↑↓]\s*$/;
const ABOVE = /^\s*[•▸⎿›❯✔✗]/; // her messages and steps above the prompt (not part of it)

export function parseApproval(lines) {
  const L = lines.map(l => l.replace(/\s+$/, ""));
  let end = L.length - 1;
  while (end >= 0 && !L[end].trim()) end--;
  if (end < 0) return null;
  // The footer (it says esc cancels) closes the prompt, at most 4 rows below the last option.
  let last = -1;
  for (let i = end; i >= Math.max(0, end - 5); i--) if (OPTION.test(L[i])) { last = i; break; }
  if (last < 0 || last === end) return null;
  const footer = L.slice(last + 1, end + 1).filter(l => l.trim() && !SCROLLS.test(l)).join(" ");
  if (!/\besc\b/i.test(footer)) return null;
  // The options: numbered rows, each maybe wrapped onto rows indented past its number.
  let first = last;
  for (let i = last - 1; i >= 0; i--) {
    const l = L[i];
    if (!l.trim() || SCROLLS.test(l)) break;
    if (OPTION.test(l)) { first = i; continue; }
    if (l.length - l.trimStart().length > L[first].search(/\d/)) continue; // wrapped part of the option above
    break;
  }
  // A wrapped row right above `first` belongs to nothing: start at the first numbered row.
  while (first <= last && !OPTION.test(L[first])) first++;
  const options = [];
  let selected = 0;
  for (let i = first; i <= last; i++) {
    const m = OPTION.exec(L[i]);
    if (m) {
      if (m[2]) selected = options.length;
      options.push({ n: Number(m[3]), label: m[4] });
    } else if (options.length && L[i].trim() && !SCROLLS.test(L[i])) {
      options[options.length - 1].label += " " + L[i].trim();
    }
  }
  if (!options.length || options.some((o, k) => k && o.n !== options[k - 1].n + 1)) return null;
  // Above the options, up to the rule (Claude Code), her messages, or a wide gap (Codex).
  const head = [];
  let blanks = 0;
  for (let i = first - 1; i >= 0 && head.length < 40; i--) {
    const l = L[i];
    if (RULE.test(l) || ABOVE.test(l)) break;
    if (!l.trim()) { if (++blanks >= 3) break; head.unshift(""); continue; }
    blanks = 0;
    head.unshift(DASHES.test(l) ? "" : l);
  }
  const text = head.join("\n").replace(/\n{3,}/g, "\n\n").replace(/^\n+|\n+$/g, "").split("\n");
  const indent = Math.min(...text.filter(l => l.trim()).map(l => l.length - l.trimStart().length), 99);
  const rows = text.map(l => l.slice(Math.min(indent, l.length - l.trimStart().length)));
  // The question: the last line above the options when it asks, else the first one that does.
  let qi = -1;
  for (let i = rows.length - 1; i >= 0; i--) if (rows[i].trim()) { if (/\?\s*$/.test(rows[i])) qi = i; break; }
  if (qi < 0) qi = rows.findIndex(l => /\?\s*$/.test(l));
  const question = qi >= 0 ? rows[qi].trim() : "May I go ahead?";
  const rest = rows.filter((_, i) => i !== qi);
  // A heading above the body (Claude Code's "Bash command"): its first line, when the question isn't.
  const title = qi > 0 && rest[0]?.trim() && rest.length > 1 && rest[1]?.trim() ? rest[0].trim() : "";
  const body = (title ? rest.slice(1) : rest).join("\n").replace(/^\n+|\n+$/g, "");
  const shaped = options.map((o, index) => {
    const s = SHORTCUT.exec(o.label);
    return { label: s ? o.label.slice(0, s.index).trim() : o.label, key: s ? s[1].toLowerCase() : null, index };
  });
  if (!shaped.some(o => o.key === "esc" || /^no\b/i.test(o.label)))
    shaped.push({ label: "No", key: "esc", index: -1 });
  const sig = JSON.stringify([question, title, body, shaped.map(o => o.label)]);
  return { question, title, body, options: shaped, selected, sig };
}

// The keys that pick an option: its shortcut, or the cursor moved onto it and Enter.
export function approvalKeys(ap, option) {
  if (option.key === "esc") return ["escape"];
  if (option.key) return [option.key];
  const d = option.index - ap.selected;
  return [...Array(Math.abs(d)).fill(d > 0 ? "down" : "up"), "enter"];
}
