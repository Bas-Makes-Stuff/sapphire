/* Memory, part 3: learning. Runs in the background after an answer and reads only what the user wrote.
   A free check on this computer comes first, so most messages cost no AI request at all. */
import { runOne } from '../providers.js';
import { CATEGORIES, add, clean, list, update, words } from './store.js';
import { rank } from './inject.js';

const ASKED = /\b(remember|don'?t forget|keep in mind|note that|save (this|that)|from now on|onthoud|vergeet niet|voortaan|vanaf nu|merk dir|ab jetzt|souviens-toi|désormais|recuerda|a partir de ahora)\b/i;
const ABOUT = new RegExp([
  "\\b(i am|i'm|im|i work|i live|i moved|i use|i switched|i code|i have|i've got|i own|i like|i love|i enjoy|i hate|i dislike|i prefer|i study|i speak|i play|i always|i never|i don't (like|eat|use|want)|i can't (eat|use|have)|call me|we use|we're building|my [\\w-]+( [\\w-]+)? (is|are|has|have|uses))\\b",
  '\\b(always|never|keep|make|give|write) (your |the |all |my |me )?(answers?|replies|responses?|answer|reply|use)\\b', '\\b(answers?|repl(y|ies)|responses?) (in|under|with|without|short|shorter|as)\\b',
  '\\b(ik ben|ik werk|ik woon|ik gebruik|ik heb|ik hou van|ik haat|ik speel|ik studeer|ik wil (altijd|nooit)|noem me|mijn [\\w-]+ (is|zijn|heet)|antwoord (altijd|nooit|in|kort))\\b',
  '\\b(ich bin|ich arbeite|ich wohne|ich benutze|ich habe|ich mag|mein\\w* [\\w-]+ (ist|sind|heißt))\\b', "\\b(je suis|j'habite|j'utilise|je travaille|j'aime|je préfère)\\b", '\\b(soy|trabajo (en|como)|vivo en|prefiero|me gusta)\\b',
].join('|'), 'i');
const PASSING = /\b(i have (a|another|one|some) (question|problem|issue)|i'?m (trying|looking|wondering|having|getting|not sure|sorry|confused|stuck|curious|going to ask)|ik heb een (vraag|probleem)|ik ben (op zoek|benieuwd))\b/i;
// Never kept from a chat, also not when asked: every AI would get to see it.
const SECRET = /\b(password|passcode|pass ?phrase|wachtwoord|passwort|mot de passe|contraseña|api[ -]?key|private key|pin ?code|seed phrase|cvv)\b|\bsk-[\w-]{8}|(?:\d[ -]?){13,19}/i;
// Only kept when the user asks for it.
const PRIVATE = /\b(diagnos\w*|depress\w*|anxiety|therap\w+|cancer|hiv|medication|disease|illness|disab\w+|pregnan\w+|salary|debts?|income|bank|religio\w*|muslim|christian|jewish|gay|lesbian|bisexual|transgender|vote[ds]?|ssn|passport|arrest\w*|depressie|medicijn\w*|ziekte|zwanger|salaris|schuld(en)?)\b/i;

/** The sentences that may hold something lasting, or null when there are none. */
export function lasting(message) {
  const text = message.replace(/```[\s\S]*?(```|$)/g, ' ').trim();
  if (!text || text.length > 4000) return null; // long pasted texts are seldom about the user
  const parts = text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  const keep = parts.filter((s) => !SECRET.test(s) && (ASKED.test(s) || (ABOUT.test(s) && !PASSING.test(s) && !s.endsWith('?'))));
  if (!keep.length) return null;
  const asked = keep.some((s) => ASKED.test(s));
  const fine = asked ? keep : keep.filter((s) => !PRIVATE.test(s));
  return fine.length ? { text: fine.join(' ').slice(0, 1200), asked } : null;
}

const prompt = (asked) => `Extract lasting facts or preferences about the user from their message, for later chats. Reply with JSON only: {"save":[{"content":"short standalone fact","category":"preference|fact|project|constraint","replaces":null}]}
Skip questions, one-off tasks and guesses.${asked ? '' : ' Skip health, money, religion and other sensitive details.'} If it changes or refines a known item, put its number in "replaces" and write the full new fact. Already known or nothing lasting: {"save":[]}. Use the user's language.`;

/** The request for one model, small enough for the ones that take only a short text. */
function request(found, known, limit = 6000) {
  const system = prompt(found.asked);
  let room = limit - system.length - 60;
  const text = found.text.slice(0, Math.min(found.text.length, Math.floor(room * 0.6)));
  room -= text.length;
  const shown = [];
  for (const { m } of rank(known, found.text)) { const line = `${m.id}. ${m.content}`; if ((room -= line.length + 1) < 0) break; shown.push(line); }
  return [{ role: 'system', content: system }, { role: 'user', content: `Known:\n${shown.join('\n') || 'nothing yet'}\n\nMessage:\n${text}` }];
}

/** Reads a model's reply. Anything that isn't backed by the user's own words is dropped. */
export function readFacts(reply, found, known) {
  let save;
  try { ({ save } = JSON.parse(/\{[\s\S]*\}/.exec(reply)[0])); } catch { return null; }
  if (!Array.isArray(save)) return null;
  const said = [...words(found.text)].map((w) => w.slice(0, 4));
  return save.slice(0, 3).map((x) => ({ content: clean(x?.content), category: CATEGORIES.includes(x?.category) ? x.category : 'fact', replaces: known.find((m) => m.id === Number(x?.replaces))?.id }))
    .filter((x) => x.content.length > 3 && !SECRET.test(x.content) && (found.asked || !PRIVATE.test(x.content)) && [...words(x.content)].some((w) => said.includes(w.slice(0, 4))));
}

/** Without a model: keeps the user's own sentence, but only when they asked to remember it. */
function ownWords(found) {
  if (!found.asked) return [];
  const content = clean(found.text.replace(/^(please |can you |could you )?(remember|don'?t forget|keep in mind|note|onthoud|vergeet niet)( that| dat|:|,)?\s+/i, ''));
  return content.length > 3 ? [{ content: content[0].toUpperCase() + content.slice(1), category: /\b(answer|reply|prefer|always|never|antwoord|altijd|nooit)/i.test(content) ? 'preference' : 'fact' }] : [];
}

/** Learns from one message. `models` are tried in order, cheapest first. Returns what was added or changed. */
export async function learn({ userId, message, source, models }) {
  const found = lasting(message);
  if (!found) return [];
  const known = list(userId);
  let facts = null;
  for (const x of (await models()).slice(0, 2)) {
    try {
      facts = readFacts(await runOne(userId, x, request(found, known, x.tiny ? x.tiny - 40 : undefined), { effort: 'quick', signal: AbortSignal.timeout(25e3) }), found, known);
      if (facts) break;
    } catch { /* the next one gets a try */ }
  }
  const done = [];
  for (const f of facts || ownWords(found)) {
    const m = f.replaces ? update(userId, f.replaces, { ...f, source }) : add(userId, { ...f, source });
    if (m && !m.same && m.before !== m.content) done.push(m);
  }
  return done;
}
