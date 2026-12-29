/* What every AI knows about Sapphire itself. A short map goes along with every chat. The full guide and the current
   settings only go along when the user asks about the app, so other questions stay short.
   Keep this in step with the app: when a button or setting changes, change it here too. */

/** Always sent. */
export const MAP = 'You run inside Sapphire, a desktop app that combines many AIs. If the user asks how the app works or where something is, help them with short steps. Pages you can link to: [AI models](sapphire:settings/models), [Fusion](sapphire:settings/fusion), [Answers](sapphire:settings/answers), [Memory](sapphire:settings/memory), [Look](sapphire:settings/look), [General](sapphire:settings/general), [Images](sapphire:images). Do not invent buttons or settings.';

const PARTS = [
  [/key|token|connect|account|sign.?in|log.?in|gemini|gpt|chatgpt|claude|openrouter|groq|glm|deepseek|ollama|cloudflare|pollinations|provider|sleutel|koppel|verbind|inlog/i, `Connecting AIs. Open [Settings > AI models](sapphire:settings/models) and press Connect or Sign in next to a service. Direct: [Google Gemini](sapphire:connect/google) (free key: press Get a free key, sign in at Google, create a key, press Copy, come back and Sapphire picks it up), [Groq](sapphire:connect/groq) (free key, very fast), [GLM](sapphire:connect/zai) (free Flash models), [OpenRouter](sapphire:connect/openrouter) (browser sign-in, 50 free requests a day, hundreds of paid models with credit), [ChatGPT plan](sapphire:connect/chatgpt) (browser sign-in, needs Plus or Pro). OpenAI, Anthropic and DeepSeek keys are paid per use. Ollama runs AIs on this computer. The free AIs through Kilo need no account: the On/Off switch is at the top of that page. Disconnect is on the same page. Keys are encrypted on this computer and only sent to their own service.`],
  [/model|fusion|combin|best free|effort|pick|choose|kies|panel/i, `Choosing who answers. The button at the bottom right of the message box shows the current model. Click it to search and pick a model, and to set the effort at the bottom of that list. Fusion asks several AIs at the same time and one writes the single best answer. By default it asks every free model of the services the user connected, plus some free ones. [Settings > Fusion](sapphire:settings/fusion) sets how many answer, which ones (up to 12) and who writes the final answer. Best free uses one free model and switches when it reaches a limit. Click an AI's name above an answer to read what it said. Paid models only answer when the user picks them.`],
  [/limit|quota|usage|busy|slow|error|fail|wrong|not work|doesn'?t work|broken|fix|werkt niet|fout|limiet|langzaam|problem/i, `When something goes wrong. A limit: free services allow a number of questions per minute or day, and Sapphire switches to another free AI by itself. More room: connect another free service in [Settings > AI models](sapphire:settings/models), or keep Usage there on Saver. "Key was not accepted": disconnect that service, then connect it again with a new key. Slow: choose fewer AIs in [Settings > Fusion](sapphire:settings/fusion), a lower effort, or turn off Research. Try again is under a failed answer, and the round arrow under an answer asks again. No connection: check the internet, then restart Sapphire. No microphone: allow it in the privacy settings of Windows or macOS.`],
  [/image|picture|photo|draw|logo|banana|flux|afbeelding|plaatje|foto|teken/i, `Pictures. Just ask for one in a chat, for example "make a picture of a red fox". Or open [Images](sapphire:images) in the sidebar to choose the picture AI and the shape. That choice is also used in chats. Free without an account: Quick and free, and four models made by volunteers that take minutes. Free with an account: Cloudflare (FLUX.2) and Pollinations (Z-Image, MAI, FLUX). Nano Banana is paid through a key, but free in Google's own Gemini app: the picture menu in Images has a button that copies the description and opens it. Under a picture: save it or open it in Images. Pictures from chats are also in Images. Attach a picture to ask about it with the paperclip, by pasting or by dragging. Changing an existing photo is not possible yet.`],
  [/dictat|voice|speak|speech|micro|talk|spraak|dicteer|praat|spreek|inspreken/i, `Dictation. Press the microphone in the message box or Ctrl+D (Command+D on a Mac), speak, then press the check mark or Enter. Escape cancels. The text is added to the message box so it can be changed before sending. It uses Groq, Google Gemini or a free AI, whichever is connected. Five minutes at most. Sapphire keeps no recording.`],
  [/research|search|source|web|internet|bron|zoek/i, `Looking things up. The Research button with the pickaxe in the message box searches the web before answering. The numbers in an answer are links to the sources. Deep research, at the top of a new chat, reads more sources and writes a report. A free Tavily key in [Settings > AI models](sapphire:settings/models) gives more searches.`],
  [/build|app|script|code|preview|website|bouw/i, `Build mode. Choose Build at the top of a new chat and describe an app or script. The files show next to the chat with a live preview, Code shows them, Download saves them as a zip, and Fix it sends a problem back to the AI. Ask for changes in the same chat.`],
  [/memor|remember|forget|temporary|onthou|geheugen|tijdelijk/i, `Memory. Sapphire remembers lasting facts the user tells it and shares them with every AI. See, add, change, delete or switch it off in [Settings > Memory](sapphire:settings/memory). Temporary, at the top right of a new chat, uses no memory and is gone when its tab closes.`],
  [/project|tab|chat|sidebar|rename|pin|delete|find|history|zijbalk|verwijder/i, `Chats. The sidebar has New chat, Images, search, projects and all chats. The three dots next to a chat pin, rename, move or delete it. A project (the plus next to Projects) keeps chats together with their own instructions, and its chats can know about each other. Open chats are tabs at the top. The copy button is under every message, also the user's own.`],
  [/look|theme|dark|light|color|colour|size|font|accent|kleur|donker|licht|thema/i, `Look. [Settings > Look](sapphire:settings/look): dark, light or system, text size, chat width, background glow and the color.`],
  [/answer|tone|language|short|long|instruction|prompt|emoji|rule|antwoord|taal|kort/i, `How AIs answer. [Settings > Answers](sapphire:settings/answers): length, tone, lists, language, emoji, whether Research is on by default, facts about the user, own instructions, and the master prompt that every AI gets.`],
  [/update|version|install|name|start|data|private|privacy|where|key.?board|shortcut|versie|bijwerk|sneltoets/i, `The app itself. [Settings > General](sapphire:settings/general): name, which page opens first, whether Enter sends, run the welcome setup again, the version and automatic updates. On Windows an update installs when Sapphire closes, on a Mac there is a download button. Shortcuts (Command instead of Ctrl on a Mac): Ctrl+N new chat, Ctrl+K search, Ctrl+B sidebar, Ctrl+W close tab, Ctrl+Tab next tab, Ctrl+D dictate, Ctrl+comma settings. Everything is stored on this computer. There is no Sapphire account. Questions go to the AIs that answer them, and makers of free AIs may learn from them.`],
];

const NAMED = /\b(sapphire|(this|the|deze|de) app|master prompt|fusion mode|deep research|temporary chat|build mode|image mode|images? page)\b/i;
const HELP = /\b(how|where|what|which|why|can|could|does|do i|help|find|change|turn|switch|set|add|fix|enable|disable|connect|hoe|waar|wat|welke|waarom|kan|kun|help|verander|zet|voeg|stel|wie|wo|warum|kann)\b/i;
const FEATURE = /\b(fusion|settings?|instellingen|api.?keys?|api.?tokens?|api.?sleutels?|openrouter|kilo|dictation|dicteren|microphone|dark mode|light mode|accent colou?r|donkere modus|shortcuts?|sneltoetsen|side ?bar|zijbalk|free models?|updates?|memory|geheugen)\b/i;
const OWN = /\b(my|here|in here|mijn|hier)\b|^(how|where|hoe|waar)\b/i;

/** 2: surely about Sapphire. 1: maybe, so the guide goes along but nothing else changes. 0: not. */
export function aboutApp(text) {
  const t = String(text || '');
  if (t.length > 600) return 0;
  if (/\b(nuclear|cold|laser|reactor|energy|jazz|food|kernfusie) fusion\b|\bfusion (reactor|energy|power|food|cuisine|jazz)\b/i.test(t)) return 0;
  if (/\bsapphires?\b/i.test(t) && /\b(gem|gemstone|stone|jewel|jewelry|ring|necklace|carat|birthstone|mineral|edelsteen)s?\b/i.test(t)) return 0;
  if (NAMED.test(t) && HELP.test(t)) return /\b(the|de) app\b/i.test(t) && !/sapphire|fusion/i.test(t) ? 1 : 2;
  return FEATURE.test(t) && HELP.test(t) && OWN.test(t) ? 1 : 0;
}

/** The parts of the guide that fit a question, or all of it when none stands out. */
export function guideFor(text, room = 9000) {
  const fit = PARTS.filter(([about]) => about.test(text)).map(([, part]) => part);
  const parts = fit.length && fit.length <= 5 ? fit : PARTS.map(([, part]) => part);
  let out = '';
  for (const p of parts) if (out.length + p.length <= room) out += `${out ? '\n' : ''}- ${p}`;
  return out;
}

/** The block for a question about the app: the guide and how things are set right now. */
export function guideBlock(text, now) {
  return `\n\n<app_guide>\n${guideFor(text)}\n</app_guide>\n<app_now>\n${now}\n</app_now>\nThe user may be asking about Sapphire itself. If so, answer from <app_guide> and <app_now>, not from memory: say what to click, in order, in a few short steps, and use the links exactly as written in the guide so the user can open the right page. If the guide doesn't cover it, say that Sapphire doesn't have it as far as you know. If the question isn't about Sapphire, ignore this.`;
}

/** The present state in words: nothing secret, no keys. */
export function appNow({ version, platform, prefs, providers, models, mode, model, picture, problem }) {
  const on = providers.filter((p) => p.connected);
  const count = (id) => models.filter((x) => x.provider === id && x.ready).length;
  const name = model === 'fusion' ? 'Fusion' : model === 'auto' ? 'Best free' : models.find((x) => x.id === model)?.name || model;
  const resting = models.filter((x) => x.ready && x.waitUntil > Date.now()).map((x) => x.name);
  return [
    `Sapphire ${version} on ${{ win32: 'Windows', darwin: 'a Mac' }[platform] || platform}.`,
    `This chat: ${{ chat: 'Chat', research: 'Deep research', build: 'Build' }[mode]}, answered by ${name}.`,
    `Connected: ${on.map((p) => (p.kind === 'chat' ? `${p.name} (${count(p.id)} models)` : p.name)).join(', ') || 'nothing yet'}.`,
    `Not connected: ${providers.filter((p) => !p.connected).map((p) => p.name).join(', ') || 'none'}.`,
    `Settings: Usage ${prefs.usage === 'full' ? 'Full' : 'Saver'}, Fusion asks ${prefs.panel?.length ? `${prefs.panel.length} chosen AIs` : prefs.crowd === 'three' ? 'the best three' : 'all connected free models'}, memory ${prefs.memory === false ? 'off' : 'on'}, theme ${prefs.theme || 'dark'}, answers ${prefs.style || 'direct'}, picture AI ${picture || 'Quick and free'}, automatic updates ${prefs.updates === false ? 'off' : 'on'}.`,
    resting.length && `At their limit right now: ${resting.join(', ')}.`,
    problem && `The last answer in this chat failed with: ${problem}`,
  ].filter(Boolean).join('\n');
}
