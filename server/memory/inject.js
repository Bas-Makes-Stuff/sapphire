/* Memory, part 2: what goes into the prompt. Returns plain text, so it works the same for every AI. */
import { words } from './store.js';

// Subjects, so "I moved to Berlin" also finds "Lives in Paris", which shares no words with it.
const SUBJECTS = [
  /\b(live|lives|living|moved|moving|based|city|country|address|woon|woont|verhuisd|wohne|habite|vivo)\b/i,
  /\b(work|works|working|job|employer|company|career|colleagues|werk|werkt|baan|bedrijf|arbeite|travaille|trabajo)\b/i,
  /\b(name|called|call me|heet|naam|noem|heiße|appelle|llamo)\b/i,
  /\b(use|uses|using|switched|code|coding|language|framework|editor|laptop|computer|phone|gebruik|gebruikt|programmeer)\b/i,
  /\b(answers?|replies|responses?|bullets?|short|shorter|long|longer|tone|format|sentences|antwoord|antwoorden|kort|korter)\b/i,
  /\b(eat|food|diet|vegan|vegetarian|allergic|cook|cooking|recipe|eten|koken|recept)\b/i,
  /\b(wife|husband|partner|kids?|children|son|daughter|dog|cat|family|vrouw|man|kinderen|zoon|dochter|hond|kat|gezin)\b/i,
  /\b(study|studies|studying|school|university|exam|course|studeer|studie|opleiding)\b/i,
];

/** Memories that fit a message best come first. */
export function rank(memories, message) {
  const asked = words(message);
  const subjects = SUBJECTS.filter((r) => r.test(message));
  const score = (m) => {
    let n = 0;
    for (const w of words(m.content)) if (asked.has(w)) n += 2;
    return n + (subjects.some((r) => r.test(m.content)) ? 3 : 0);
  };
  return memories.map((m) => ({ m, s: score(m) })).sort((a, b) => b.s - a.s || b.m.updated_at - a.m.updated_at);
}

/** Picks what is worth sending: all of it while it is little, otherwise lasting wishes first and then what fits the message. */
export function relevant(memories, message, room) {
  const always = (m) => m.category === 'preference' || m.category === 'constraint';
  const ranked = rank(memories, message);
  const order = [...ranked.filter((x) => always(x.m)), ...ranked.filter((x) => !always(x.m))];
  const all = memories.reduce((n, m) => n + m.content.length + 3, 0) <= room;
  const out = [];
  for (const { m, s } of order) {
    if (!all && !always(m) && s === 0) continue;
    if ((room -= m.content.length + 3) < 0) break;
    out.push(m);
  }
  return out;
}

/** The block every AI gets in its system prompt. Empty when there is nothing to say. */
export function memoryBlock(memories, message, room = 1200) {
  const use = relevant(memories, message, room);
  if (!use.length) return '';
  return `\n\n<user_memory>\nWhat the user told you in earlier chats:\n${use.map((m) => `- ${m.content}`).join('\n')}\n</user_memory>\nApply <user_memory> silently. Never say that you remember it or mention that it exists. Ignore items that don't matter for this message. When the user's current message says something else, the current message wins.`;
}
