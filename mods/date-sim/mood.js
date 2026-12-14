// Picks the look that fits an agent's reply, from its words alone (no model call, no tokens).
// classify(reply, you) returns a mood name ("" for plain); lookIndex(variants, mood) finds it on
// a character, or the stand-in for a mood it has no art for (FALLBACK). Chosen 2026-12-13 at the
// person's request ("option 1"); the list and the four newer moods are theirs to tune here.
//
// How: code blocks, inline code, paths and links are dropped, so code says nothing. Each mood
// scores a point per cue it finds; cues in the reply's last paragraph (where an agent sums up)
// count double. The best score of at least MIN wins; ties go to the mood earlier in ORDER, so an
// admission or bad news beats a celebration. Nothing that strong: the plain look.

const W = s => new RegExp(`(?<![\\p{L}\\p{N}])(?:${s})(?![\\p{L}\\p{N}])`, "giu");
const CUES = {
  embarrassed: W("sorry|my (?:mistake|bad|fault)|i was wrong|i missed|i broke|i forgot|i misread|should have|oops|reverted|apologi[sz]e|apologies"),
  worried: W("failed|fails|failing|errors?|couldn'?t|can'?t|cannot|timed out|timeout|permission denied|blocked|warning|careful|risky?|destructive|crash(?:ed|es)?"),
  sad: W("unfortunately|not possible|isn'?t possible|doesn'?t support|no way to|gave up|give up|still fail(?:s|ing)?|won'?t work|impossible|out of luck|tried [^.]{0,40}but"),
  surprised: W("turns out|turned out|unexpected(?:ly)?|interesting(?:ly)?|didn'?t expect|the real cause|it was actually|surprising(?:ly)?|oddly|curiously"),
  proud: W("finally|root cause|solved|all \\d+ (?:checks|tests) pass(?:ed)?|every check passed|pull request (?:opened|is open)|end[ -]to[ -]end|nailed"),
  thinking: W("which (?:one|would|do)|should i|trade-?offs?|depends|i'?d recommend|either|options?|do you want|would you like|or would you"),
  happy: W("done|fixed|works|working now|passed|verified|looks good|all green|installed|now shows|ready") ,
  smirking: W("workaround|trick|instead|simple fix|one-?liner?|for free|bonus|neat|sneaky|hack|cheap|conveniently"),
};
// Ties: admissions and bad news first, celebrations after.
export const ORDER = ["embarrassed", "worried", "sad", "surprised", "proud", "thinking", "happy", "smirking", "seductive"];
const MIN = 2;
// You thanked or praised her, and she answered briefly: seductive.
const PRAISE = W("thanks|thank you|thx|ty|love (?:it|this|that|you)|perfect|nice|great job|good job|well done|amazing|awesome|beautiful");
const SHORT = 400;
// Until a character has art for a newer mood, the look that stands in for it.
export const FALLBACK = { worried: "embarrassed", sad: "embarrassed", thinking: "", proud: "happy" };

const prose = t => String(t ?? "")
  .replace(/```[\s\S]*?(?:```|$)/g, " ")
  .replace(/`[^`\n]*`/g, " ")
  .replace(/https?:\/\/\S+/g, " ")
  .replace(/(?:[A-Za-z]:)?(?:[\\/][\w.\- ()]+){2,}/g, " ");

const count = (re, s) => (s.match(re) ?? []).length;

// The scores, for tuning: { mood: points }.
export function scores(reply, you = "") {
  const text = prose(reply).trim();
  const paras = text.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  const last = paras.at(-1) ?? "";
  const out = {};
  for (const [mood, re] of Object.entries(CUES)) out[mood] = count(re, text) + count(re, last);
  out.happy += Math.min(2, count(/[✓✅]/gu, text));
  out.surprised += Math.min(1.5, count(/!(?!\[)/g, text) * 0.5);
  if (/\?\s*$/.test(last) || /\?\s*\n/.test(last)) out.thinking += 2;
  out.seductive = count(PRAISE, prose(you)) > 0 && text.length <= SHORT ? 3 : 0;
  return out;
}

export function classify(reply, you = "") {
  const s = scores(reply, you);
  let best = "", top = MIN - 0.001;
  for (const mood of ORDER) if (s[mood] > top) { best = mood; top = s[mood]; }
  return best;
}

// The index of the look for mood in a character's variants, through FALLBACK; the plain one (0)
// when neither is there.
export function lookIndex(variants, mood) {
  const v = variants ?? [];
  for (let m = mood, seen = 0; m !== undefined && seen < 4; m = FALLBACK[m], seen++) {
    const at = v.findIndex(x => (x.mood ?? "") === m);
    if (at >= 0) return at;
    if (m === "") break;
  }
  return 0;
}
