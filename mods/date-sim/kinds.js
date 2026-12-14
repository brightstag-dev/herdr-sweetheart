// What Sweetheart's chat box can do with each kind of agent, by the key Herdr's program table gives
// it (terminals().program.key). An agent kind listed here gets the dialogue view; one that isn't
// talks in the terminal only. Its log is read by agents/<key>.cjs (see agents/index.cjs).
//
// To add an agent: write agents/<key>.cjs, list it in agents/index.cjs, add an entry here, and
// register hook/session.cjs as that agent's SessionStart / UserPromptSubmit hook if it has hooks.
//   name        for people: tooltips and notes
//   enterMs     how long after the paste Enter is pressed (an Enter that lands with the paste can
//               be read as part of it, leaving the line unsent)
//   imageKey    the key that attaches the clipboard's image to its prompt, or null for none
//   fork(run, session)  the command line that starts a copy of the conversation (run is how the
//               agent is started here, from new-menu's list), or null when it can't
//   rewind      how to go back to an earlier message: { command: "/rewind" } (typed and sent) or
//               { keys: [...] } (pressed), answered in the terminal view; null when it can't
//   questions   how its questions are answered (dialogue.cjs's ask.by says it per question):
//               "keys" on its own question screen, "message" with an ordinary reply
export const KINDS = {
  claude: {
    name: "Claude Code",
    enterMs: 150,
    imageKey: "alt-v",
    fork: (run, session) => [...run, "--resume", session, "--fork-session"],
    rewind: { command: "/rewind", tip: "Open Claude Code's /rewind to go back to an earlier message" },
    questions: "keys",
  },
  codex: {
    name: "Codex",
    enterMs: 250,
    imageKey: "alt-v", // Ctrl+V works too; Alt+V never reaches the terminal's own paste (tested on 0.177.4)
    fork: (run, session) => [...run, "fork", session],
    // Esc Esc on an empty prompt browses the transcript: ← → pick a message of yours, Enter rewinds to it.
    rewind: { keys: ["escape", "escape"], tip: "Open Codex's transcript (Esc Esc): pick a message with ← →, Enter rewinds to it" },
    questions: "message",
  },
};

// An agent's kind ({ key, ...entry }), or null when the chat box can't talk to it.
export function kindOf(a) {
  if (!a || a.shell) return null;
  const key = a.program?.key;
  if (key && KINDS[key]) return { key, ...KINDS[key] };
  const said = `${a.app ?? ""} ${typeof a.agent === "string" ? a.agent : ""} ${a.program?.name ?? ""}`;
  for (const k of Object.keys(KINDS)) if (new RegExp(k, "i").test(said)) return { key: k, ...KINDS[k] };
  return null;
}
