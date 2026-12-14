// draft.js: moving what you've typed but not sent between the agent's prompt in the terminal and
// the dialogue's text box, when the view flips (Sweetheart, 2026-12-14, at the person's request:
// switching views lost the text). Pure, so it can be tested with node on rows from `hc read`.
//
// Dialogue -> terminal: the box's text is pasted into the prompt without Enter (main.js).
// Terminal -> dialogue: the prompt is read from the screen (readDraft), its text goes into the box,
// and keys take that text out of the prompt (clearKeys); attached images stay in the prompt, where
// the next send joins them as before.
//
// Tested 2026-12-14 on spare sessions (Claude Code 2.1.346, codex-cli 0.177.4, 200 columns):
//   - Both draw the prompt from column 2 ("❯" + a no-break space, or "› "), continuation rows
//     indented two cells, and wrap at a word: the space the wrap took isn't drawn. A row holds
//     cols - 4 characters (196 of 200), and a row that wrapped at a space is often that full too.
//     A word too long for a row starts a row of its own and is cut where it fills it, so a full
//     row without a space is read as a cut (no space between the rows), any other as a wrap.
//   - Down once per screen row, then End, reaches the prompt's end in Claude Code; Backspace once
//     per character empties it exactly. Codex: End (or Ctrl+E) reaches the end of the logical line;
//     Ctrl+End does nothing; Down in a typed draft doesn't walk its history.
//   - An empty prompt shows a placeholder ("Ask Codex to do anything", Claude Code's suggestions)
//     that reads like text: main.js types one probe letter to tell them apart (see PROBE).

// [Image #N] is one unit: Left steps over it whole and Backspace takes it whole (chat-attach).
export const IMAGE = /^\[Image #\d+\]$/;
const UNITS = /\[Image #\d+\]|\n|./gsu;
// A pasted-text placeholder (Claude Code's "[Pasted text #1 +12 lines]", Codex's "[Pasted Content
// 900 chars]") holds text the screen doesn't show, so a prompt with one is left where it is.
export const PASTED = /\[Pasted (text|Content)\b/i;
// The letter typed to tell a placeholder from a draft: a placeholder gives way to it alone.
export const PROBE = "x";

// The draft in the prompt rows (prompt.js promptRows), or null when they don't look like a prompt.
//   text   your words, as they'd go in the text box (images left out, ends trimmed)
//   units  the prompt's units in order (characters, "\n", "[Image #N]"), for clearKeys
//   rows   how many screen rows it takes
//   hard   whether it has a newline of its own (not only wraps)
//   pasted whether it holds a pasted-text placeholder
export function readDraft(lines, cols = 0) {
  if (!Array.isArray(lines) || !lines.length) return null;
  const lead = String(lines[0]).match(/^\s*[❯›][\s ]?/);
  if (!lead) return null;
  const W = Math.max(20, (cols || Math.max(...lines.map(l => String(l).length))) - 4);
  const rows = lines.map((l, i) => (i ? String(l).replace(/^ {2}/, "") : String(l).slice(lead[0].length)).replace(/[\s ]+$/, ""));
  let joined = rows[0], hard = false;
  for (let i = 1; i < rows.length; i++) {
    const prev = rows[i - 1], next = rows[i];
    const word = next.match(/^\S*/)[0].length;
    let sep;
    if (prev.length >= W - 1 && !/\s/.test(prev)) sep = "";                     // a long word cut where it filled the row
    else if (prev.length && next.length && prev.length + 1 + word > W) sep = " "; // wrapped at a space
    else { sep = "\n"; hard = true; }                                          // the next word would have fit
    joined += sep + next;
  }
  const units = joined.match(UNITS) ?? [];
  // An image taken out of the middle leaves one space, not two.
  const text = units.map(u => IMAGE.test(u) ? "\u0000" : u).join("").replace(/ *\u0000 */g, " ").replace(/^[\s ]+|[\s ]+$/g, "");
  return { text, units, rows: rows.length, hard, pasted: PASTED.test(joined) };
}

// Whether the prompt read after typing PROBE shows only the probe: what was there before was a placeholder.
export const onlyProbe = d => Boolean(d) && d.text === PROBE;

// Placeholders an empty prompt is known to show. Text like this waits for the probe before it goes
// into the box; anything else goes in at once and the probe confirms it after (main.js).
const PLACEHOLDERS = {
  claude: [/^Try "[^"]*"$/],
  codex: [/^Ask Codex to do anything$/, /^Explain this codebase$/, /^Summarize recent commits$/, /^Implement \{feature\}$/,
    /^Find and fix a bug in @filename$/, /^Write tests for @filename$/, /^Improve documentation in @filename$/,
    /^Run \/review on my current changes$/, /^Use \/skills to list available skills$/],
};
export const knownPlaceholder = (text, key = "claude") => (PLACEHOLDERS[key] ?? []).some(re => re.test(String(text ?? "")));

// Keys that take every character out of the prompt and leave its images: to the end (Down per row,
// then End; Codex gets Down only for a draft of several lines, as a Down there may walk its history
// otherwise), then from the last unit back: Backspace a character, Left over an image.
export function clearKeys(d, key = "claude") {
  if (!d?.units?.length) return [];
  const keys = [...(key === "codex" && !d.hard ? [] : Array(d.rows).fill("down")), "end"];
  for (let i = d.units.length - 1; i >= 0; i--) keys.push(IMAGE.test(d.units[i]) ? "left" : "backspace");
  while (keys.at(-1) === "left") keys.pop(); // nothing to take left of the first image
  return keys;
}
