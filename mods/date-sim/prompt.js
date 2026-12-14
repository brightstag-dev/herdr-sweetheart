// The agent's prompt as its terminal shows it, read straight from the screen (terminalRows), so a
// send can see its paste land and its Enter take it (see the delivery in main.js initDialogue).
// The same reading as chat-attach's promptText: Claude Code's prompt is the rows between the last
// two horizontal rules; Codex's starts at the last "› " line and runs to the blank line above its
// status line. Returns "" when there is none, or null when the terminal can't be read.
import { terminalRows } from "herdr";
import { parseApproval } from "./approval.js";

// The terminal's last n rows as text (for approval.js), or null when it can't be read.
export function screenLines(terminal, n = 60) {
  const head = terminalRows(terminal, 0, 1);
  if (!head) return null;
  const from = Math.max(0, head.total - n);
  const got = terminalRows(terminal, from, head.total - from);
  return got ? got.rows.map(r => r.cells.map(c => c.text || " ").join("")) : null;
}

// Her approval prompt on screen (see approval.js), or null.
export const approvalOnScreen = terminal => parseApproval(screenLines(terminal) ?? []);

export function promptText(terminal, key = "claude") {
  const head = terminalRows(terminal, 0, 1);
  if (!head) return null;
  const from = Math.max(0, head.total - 40);
  const got = terminalRows(terminal, from, head.total - from);
  if (!got) return null;
  return promptRegion(got.rows.map(r => r.cells.map(c => c.text || " ").join("")), key).join("\n");
}

// The prompt's rows among the screen's last rows ([] when there is none).
function promptRegion(lines, key) {
  if (key === "codex") {
    let start = -1;
    lines.forEach((l, i) => { if (/^\s*›\s/.test(l)) start = i; });
    if (start < 0) return [];
    let end = start + 1;
    while (end < lines.length && lines[end].trim() !== "") end++;
    return lines.slice(start, end);
  }
  const rules = [];
  lines.forEach((l, i) => { if (/^\s*─{12,}\s*$/.test(l)) rules.push(i); });
  if (rules.length < 2) return [];
  return lines.slice(rules[rules.length - 2] + 1, rules[rules.length - 1]);
}

// The prompt's rows for draft.js readDraft, and the terminal's width: { lines, cols }, or null
// when unreadable. (terminalRows already leaves out a wide character's spacer cell.)
export function promptRows(terminal, key = "claude") {
  const head = terminalRows(terminal, 0, 1);
  if (!head) return null;
  const from = Math.max(0, head.total - 40);
  const got = terminalRows(terminal, from, head.total - from);
  if (!got) return null;
  const cols = Math.max(0, ...got.rows.map(r => r.cells.length));
  const lines = got.rows.map(r => r.cells.map(c => c.text || " ").join(""));
  return { lines: promptRegion(lines, key), cols };
}
