// Keeps Sweetheart's "New agent" layout option (Settings > Look) in step with the agents
// installed on this machine. Run by the scene at start (see syncAgentOption in main.js):
//   node agent-option.cjs <layout.json> '<choices JSON>' <default>
// choices: [{ value, label }], the installed agents then "Ask each time". Layout options can
// only be declared in the layout file, so this rewrites its options.new_agent, and only when
// it differs. Prints "changed" or "same".
const fs = require("fs");
const [file, choicesJson, fallback] = process.argv.slice(2);
const choices = JSON.parse(choicesJson);
const layout = JSON.parse(fs.readFileSync(file, "utf8"));
const want = {
  kind: "choice",
  label: "New agent",
  description: "What the + on each space's face card starts. Right-click the + for every choice.",
  default: fallback,
  choices,
};
const was = layout.options?.new_agent;
if (JSON.stringify(was) === JSON.stringify(want)) { console.log("same"); process.exit(0); }
// New: first in the list, so it sits at the top of Settings > Look. Changed: keeps its place.
layout.options = was ? { ...layout.options, new_agent: want } : { new_agent: want, ...(layout.options ?? {}) };
fs.writeFileSync(file, JSON.stringify(layout, null, 2) + "\n");
console.log("changed");
