// The agents whose conversations the dialogue view can show, by the key Herdr's program table
// gives them (terminals().program.key: "claude", "codex", ...).
//
// To support another agent: add agents/<key>.cjs exporting
//   key    the program key, e.g. "pi"
//   match  a RegExp that also finds it in Herdr's `app` report or the program's name
//   owns(file)   whether a recorded log path is one of its logs
//   find({ terminal, cwd, title })   its log for that Herdr terminal, or null. Prefer what a hook
//          of the agent recorded (common.recorded("sessions", terminal), written by
//          hook/session.cjs from the hook's transcript_path), with a guess from cwd as a fallback.
//   read(file, { max, terminal })   { items, ask, session }:
//          items: [{ kind: "you" | "her" | "act" | "ask", text, at }], oldest first, at most max.
//            An "ask" also has tid, questions (common.shapeQuestions) and answers
//            ({ [question]: answer }, "cancelled", or null).
//          ask: the question waiting for your answer, { tid, questions, at, by }, or null.
//            by "keys": answered on the agent's own question screen, as keys (Claude Code);
//            by "message": your next message is the answer (Codex).
//          session: the id to resume or fork the conversation by, or null.
// then list it below and give it an entry in kinds.js (what the chat box can do with it).
const ALL = [require("./claude.cjs"), require("./codex.cjs")];

// The reader for an agent: by its key, else by `match` against what Herdr reported.
function readerFor(kind) {
  const k = String(kind ?? "");
  return ALL.find(r => r.key === k) ?? ALL.find(r => k && r.match.test(k)) ?? null;
}

module.exports = { ALL, readerFor };
