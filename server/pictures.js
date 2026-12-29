/* Pictures inside a normal chat. A clear request goes straight to the picture AI, without asking a chat AI first.
   Everything else ("now make it blue", other languages) the chat AI hands over by writing a <picture> tag. */
import { makeImage, waysFor } from './images.js';
import { toEnglish } from './english.js';

const NOUN = '(?:image|picture|pic|photo|photograph|drawing|painting|illustration|artwork|logo|icon|wallpaper|poster|portrait|sketch|avatar|sticker|cartoon|afbeelding|plaatje|foto|tekening|schilderij|illustratie|achtergrond|bild|zeichnung|imagen|dibujo|dessin)s?';
const POLITE = '(?:(?:hey|hi|ok(?:ay)?|please|pls|now|just|like|also|quickly|even|can you|could you|would you|will you|i want you to|i want|i need|i\'d like|kun je|kan je|wil je|ik wil|graag|alsjeblieft)[\\s,]+)*';
const MAKE = '(?:make|create|generate|draw|paint|design|give|show|render|sketch|produce|maak|teken|genereer|ontwerp|schilder|geef|erstelle|zeichne|male|crea|dibuja|genera|dessine|cr[ée]e)';
const ASKED = new RegExp(`^${POLITE}(?:${MAKE}\\s+)?(?:(?:me|us|mij|me|ons|mir|moi)\\s+)?(?:(?:like\\s+)?(?:an?|the|some|one|een|ein|eine|una?|une?)\\s+)?((?:[\\p{L}\\d-]+\\s+){0,4}?)(${NOUN})(?=$|[\\s.,!?:])\\s*(?:(of|with|for|that|where|showing|in|about|from|van|met|voor|waarop|waar|von|mit|de|con|avec)\\b)?\\s*(.*)$`, 'isu');
const DRAW = new RegExp(`^${POLITE}(?:draw|paint|sketch|teken|schilder|zeichne|dibuja|dessine)\\s+(?:(?:me|us|mij|ons|mir|moi)\\s+)?((?:an?|the|some|my|een|de|het|ein|eine|una?|une?)\\s+.+)$`, 'isu');
const HAS_VERB = new RegExp(`^${POLITE}(?:${MAKE}|i want|i need|ik wil)\\b`, 'iu');
const NOT_ART = /\b(svg|html|css|code|script|docker|disk|iso|container|prompt|website|web ?page|app|component|function|table|tabel|chart|graph|grafiek|diagram|flowchart|conclusion|conclusie|comparison|line between|attention|big picture|plan|outline|schedule|parallel|distinction|editor)\b/i;

/** What to paint when the message plainly asks for a picture, otherwise null. */
export function pictureWish(text) {
  const t = String(text || '').trim().replace(/[\s?!.]+$/, '');
  if (!t || t.length > 1500 || !HAS_VERB.test(t) && !/^(draw|paint|sketch|teken|schilder)\b/i.test(t) || NOT_ART.test(t.slice(0, 160))) return null;
  const d = DRAW.exec(t);
  const m = ASKED.exec(t);
  if (m && (m[3] || !m[4].trim() || /^[.,!?:]/.test(t.slice(t.indexOf(m[2]) + m[2].length)))) {
    const [, looks, noun, , rest] = m;
    // "a picture of a fox" is about the fox. "a minimalist logo for a bakery" is about all of it.
    const plain = /^(images?|pictures?|pics?|photos?|afbeelding(en)?|plaatjes?|bild(er)?|imagen(es)?)$/i.test(noun) && !looks.trim();
    const what = rest.trim().replace(/^[:,.\s]+/, '');
    if (!what) return looks.trim() ? `${looks.trim()} ${noun}` : null; // nothing to paint yet: the chat AI asks
    return plain ? what : `${looks}${noun} ${m[3] || 'of'} ${what}`;
  }
  return d ? d[1].trim() : null;
}

const VERB = '(?:make|turn|change|add|remove|delete|replace|put|give|swap|erase|cut|crop|recolou?r|colou?r|fix|brighten|darken|blur|sharpen|restore|maak|verander|voeg|verwijder|haal|vervang|zet|geef|kleur|mach|ändere|füge|entferne|ersetze|ajoute|enlève|change|remplace|añade|quita|cambia)';
const CHANGE = new RegExp(`^${POLITE}${VERB}\\b`, 'iu');
const ABOUT = /\b(picture|photo|image|pic|foto|plaatje|afbeelding|background|achtergrond|hintergrund|bild|imagen|fondo|fond|sky|lucht)\b/i;
/** A change to a picture, said plainly enough to do without asking a chat AI. With `own` it is about a photo the user sent, so it must say so. */
export function changeWish(text, own) {
  const t = String(text || '').trim();
  return t && t.length < 500 && CHANGE.test(t) && !NOT_ART.test(t) && !/\b(list|lijst|story|verhaal|poem|gedicht|text|tekst|summary|recipe|recept)\b/i.test(t) && (!own || ABOUT.test(t)) ? t : null;
}

const TAG = /<picture(\s+edit)?\s*>([\s\S]*?)(?:<\/picture>|$)/i;
/** Takes the picture request out of an answer: what is left of the text, and what to paint. */
export function takePicture(text) {
  const [, edit, what] = TAG.exec(text) || [];
  const wish = what?.trim().slice(0, 1500);
  return wish ? { wish, edit: Boolean(edit), text: text.replace(new RegExp(TAG, 'gi'), '').trim() } : null;
}
/** `canEdit`: one of the user's picture AIs can start from a picture. */
export const pictureRule = (canEdit) => `You can make pictures. When the user asks for a picture, reply with only <picture>a complete description in English of everything that should be in it</picture> and nothing else. For a change to a picture you made${canEdit ? ' or a photo the user sent' : ''}, reply with only <picture edit>a complete description in English of the picture after the change</picture>. Sapphire paints it. Never say that you cannot make pictures. If it is unclear what should be in it, ask. Only do this when the user themselves asks for a picture.${canEdit ? '' : ' Changing a photo the user sent needs a picture AI that can do that: say that it works after connecting [Cloudflare](sapphire:connect/cloudflare), which is free, or with Nano Banana 3 in [Images](sapphire:images).'}`;

const shapeOf = (text, usual) => (/\b(wide|landscape|widescreen|banner|desktop wallpaper|breed|liggend)\b/i.test(text) ? 'wide' : /\b(tall|vertical|phone wallpaper|portrait format|staand)\b/i.test(text) ? 'tall' : usual || 'square');
const sleep = (ms, signal) => new Promise((resolve, reject) => { const t = setTimeout(resolve, ms); signal.addEventListener('abort', () => { clearTimeout(t); reject(signal.reason); }, { once: true }); });

/** Paints for a chat, with the picture AI chosen in Images. When that one can't, the best free one does it.
    `refs` are pictures to change. `paid` is false when text from the web was involved, so a website can never spend the user's money. */
export async function paint({ userId, prefs, wish, asked, paid, temporary, emit, signal, refs = [], mustEdit }) {
  let ways = await waysFor(userId, prefs.imageModel, { edit: refs.length > 0, paid });
  // A picture Sapphire made can also be made again from its description. A photo of the user can't.
  if (!ways.length && !mustEdit) { refs = []; ways = await waysFor(userId, prefs.imageModel, { paid }); }
  if (!ways.length) await makeImage(userId, { prompt: wish }, signal, { refs }); // says what is needed
  const shape = shapeOf(asked, prefs.shape);
  const notes = [];
  let need;
  // Once, also when a second picture AI has to take over.
  const english = await toEnglish(userId, wish, signal, (label) => emit('stage', { id: 'picture', label }));
  for (const [i, x] of ways.entries()) {
    const stage = (label) => emit('stage', { id: 'picture', label });
    const go = () => { stage(refs.length ? `Changing it with ${x.name}` : x.id === 'free' ? 'Painting' : `Painting with ${x.name}`); return makeImage(userId, { prompt: wish, model: x.id, shape }, signal, { english, temporary, refs, progress: (t) => stage(`${x.name}: ${t.toLowerCase()}`) }); };
    try {
      let p;
      try { p = await go(); } catch (e) {
        if (signal.aborted || !e.wait || e.wait > 60) throw e;
        stage(`The free picture service makes one every 45 seconds. Starting in ${e.wait}`);
        await sleep(e.wait * 1000 + 300, signal);
        p = await go();
      }
      emit('stage', { id: 'picture', label: '', done: true });
      return { picture: p, notes, need };
    } catch (e) {
      if (signal.aborted || i === ways.length - 1 || prefs.fallback === false) throw e;
      need ||= e.need;
      notes.push(`${x.name} couldn't, so ${ways[i + 1].name} made it`);
    }
  }
  return null;
}
