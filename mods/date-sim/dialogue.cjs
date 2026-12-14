// Reads the end of an agent's conversation log for Sweetheart's dialogue view.
//   node dialogue.cjs <URI-encoded> '{"terminal":"t1f","agent":"claude","cwd":"D:\\...","title":"...","max":40}'
// agent is the terminal's program key ("claude", "codex", ...; see agents/index.cjs for adding
// one). Without it, Claude Code, as before agents had readers of their own.
// Prints { agent, transcript, session, items: [{ kind: "you"|"her"|"act"|"ask", text, at }], ask }:
// transcript is null when no log is found, agent null when the agent has no reader. An "ask" item
// also has tid, questions ([{ question, header, multiSelect, options: [{ label, description }] }])
// and answers ({ [question]: "answer" }, "cancelled", or null). ask is a question still waiting for
// its answer, { tid, questions, at, by } ("keys": on the agent's question screen; "message": your
// next message answers it), else null. Only the last part of a log is read: they grow to many MB.
const { readerFor } = require("./agents/index.cjs");

// The argument is URI-encoded JSON (the mod sends it that way), or plain JSON by hand.
const raw = process.argv[2] || "{}";
const args = JSON.parse(raw.trim().startsWith("{") ? raw : decodeURIComponent(raw));
const reader = readerFor(args.agent ?? "claude");

let out = { agent: reader?.key ?? null, transcript: null, session: null, items: [], ask: null };
if (reader) {
  try {
    const transcript = reader.find(args);
    if (transcript) out = { ...out, transcript, ...reader.read(transcript, { max: args.max ?? 40, terminal: args.terminal }) };
  } catch { /* nothing to show */ }
}
process.stdout.write(JSON.stringify(out));
