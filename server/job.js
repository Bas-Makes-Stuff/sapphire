/* How much a question needs, read from its words, so judging it costs no request. Fusion picks who answers by it:
   small   a greeting, a sum or a quick text: one free AI
   normal  most questions: the best free AIs, combined
   big     making something, code, reports, hard thinking: the strongest AIs, though the big ones, also those of a plan, only in Build
   Only a small job is for a weak AI. For the others it is at most a second opinion, when there is nobody better. */

const GREETING = /^(hi|hello|hey|yo|hiya|thanks|thank you|thx|ok|okay|cool|nice|great|perfect|good (morning|afternoon|evening|night)|hoi|hallo|hee|bedankt|dank je|dankjewel|top|danke|merci|salut|bonjour|hola|gracias)\b[^?]{0,40}$/i;
const SUM = /^[\d\s.,+\-*/x×÷^()=%?]+$/;
const TEXT_JOB = /^(please |can you |could you |kun je |wil je )?(write|rewrite|rephrase|reword|translate|shorten|proofread|summari[sz]e|correct|fix (the|my|this) (grammar|spelling|text|sentence)|make (this|it) (shorter|longer|nicer|clearer|more)|schrijf|herschrijf|vertaal|verkort|verbeter|vat|schreib|übersetze|écris|traduis|escribe|traduce)\b/i;
const NEWS = /\b(about|on the (history|causes|effects)|latest|current|today|news|over|über|sobre)\b/i;

const POLITE = "(?:(?:hey|hi|ok(?:ay)?|please|pls|now|just|also|and|can you|could you|would you|will you|i want you to|i'd like you to|help me|let'?s|kun je|kan je|wil je|help me|graag|alsjeblieft|en|bitte|kannst du|peux-tu|puedes)[\\s,]+)*";
const MAKE = "(?:make|create|build|write|design|generate|develop|code|program|draft|prepare|redesign|rebuild|maak|bouw|schrijf|ontwerp|programmeer|genereer|mach|erstelle|baue|schreib|entwickle|entwirf|crée|fais|écris|conçois|haz|crea|escribe|diseña|i (?:want|need) (?:an?|the|some|my)|i'd like (?:an?|the|some)|ik wil (?:een|de|het)|ik heb een)";
const THING = '(?:html|css|web ?(?:page|site|app|pagina)s?|websites?|landing page|page|pagina|site|apps?|games?|spel(?:letje)?|dashboards?|components?|scripts?|programs?|programma|code|functions?|class|api|database|sql|quer(?:y|ies)|tools?|extensions?|plugins?|bots?|calculator|simulat(?:ion|or)|documents?|reports?|verslag|rapport|essays?|opstel|articles?|artikel|papers?|thesis|scriptie|proposals?|voorstel|(?:business|marketing|project|training|study|lesson) ?plans?|ondernemingsplan|contracts?|presentations?|presentatie|slides|resume|cv|cover letter|sollicitatiebrief|guides?|manuals?|handleiding|handbook|courses?|curriculum|stor(?:y|ies)|verhaal|novel|diagrams?|flowcharts?|svg|webseite|seite|spiel|bericht|aufsatz|jeu|página|sitio|juego|informe|ensayo)';
const MAKES = new RegExp(`^${POLITE}${MAKE}(?=[\\s,])[\\s\\S]{0,200}?[\\s\\-"']${THING}(?![\\p{L}\\d])`, 'iu');
/** "A list of apps" and "names for my website" are quick, whatever they are about. */
const LITTLE = /\b(lists?|names?|ideas?|titles?|tips?|examples?|slogans?|captions?|lijst(je)?|namen|naam|idee(ën)?|titels?)\s+(of|for|about|with|van|voor|over|met)\b/i;
const HARD = /\b(debug|refactor|stack ?trace|traceback|algorithm|architecture|strategy|strategie|optimi[sz]e|optimaliseer|prove that|bewijs dat|derive|in.depth|thorough(ly)?|grondig|analy[sz]e|analyseer|deep dive)\b|\b(bug|error|fout)\b.{0,60}\b(code|script|app|function|program)\b/i;
const LONG = 700;

/** An app, a page, a report and so on. */
export const makesThing = (t) => MAKES.test(t.trim()) && !LITTLE.test(t);
function bigJob(t) {
  return t.length > LONG || /```/.test(t) || HARD.test(t) || makesThing(t);
}

export const isGreeting = (text) => GREETING.test(text.trim());
/** Greetings, sums and quick texts need no web search and no second opinion. */
export function smallJob(text) {
  const t = text.trim();
  if (GREETING.test(t) || SUM.test(t)) return true;
  // A long text to translate or correct is still a quick job. A long text to write is not.
  if (/^(please )?(translate|proofread|shorten|vertaal|verkort|übersetze|traduis|traduce)\b/i.test(t)) return true;
  return TEXT_JOB.test(t) && !bigJob(t) && !NEWS.test(t.slice(0, 200));
}

/** A change to a file that is already there. */
const CHANGE = /^(please |can you |could you |now |kun je |wil je |en )*(make|change|add|remove|delete|fix|rename|replace|update|move|turn|use|put|set|swap|include|sort|extend|maak|verander|voeg|verwijder|haal|zet|wijzig|vervang|ändere|füge|entferne|ajoute|cambia|añade|quita)\b/i;
export const isChange = (text) => CHANGE.test(text);

const GO_ON = /^(yes|yeah|yep|sure|go ahead|do it|continue|go on|try again|again|ja|doe maar|ga door|opnieuw|weiter|oui|sí)\b.{0,30}$/i;
/** The size of what the user asks now: 'small', 'normal' or 'big'. */
export function jobOf({ history, mode, files, effort, docs }) {
  if (mode !== 'chat') return 'big';
  const mine = history.filter((x) => x.role === 'user').map((x) => x.content.trim());
  // "Yes, do it" is about the question before it.
  const t = GO_ON.test(mine.at(-1)) && mine.length > 1 ? mine.at(-2) : mine.at(-1);
  if (smallJob(t) && !(docs && !isGreeting(t))) return 'small';
  return bigJob(t) || (files.length && isChange(t)) || ['high', 'xhigh', 'max'].includes(effort) ? 'big' : 'normal';
}
