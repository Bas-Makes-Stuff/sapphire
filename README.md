# Sapphire

Every AI. One best answer. A desktop app for Windows and Mac.

Sapphire asks several AIs at the same time, checks them against each other and gives you one direct answer.
Switch on Research and it looks things up first.

**[Website and downloads](https://bas-makes-stuff.github.io/sapphire/)**

## First start

1. Open `Sapphire-Setup.exe` on Windows, or the `.dmg` file on a Mac.
2. Sapphire asks your name, your favorite color, dark or light, and who should answer. There is no account and no password.
3. Ask something.

The app isn't signed with a paid certificate yet, so both systems warn you the first time.
Windows: **More info > Run anyway**. Mac: **System Settings > Privacy & Security > Open Anyway**.

## The AIs

| Service | Cost | Good to know |
| --- | --- | --- |
| Free AIs through Kilo | Free, no account | One shared limit. Their makers may keep what you write and learn from it |
| Qwen through OVHcloud | Free, no account | The backup: one short answer when the others are at their limit |
| Google Gemini | Free tier, needs a key | Strong free models, reads pictures. Sapphire picks the key up when you copy it |
| Groq | Free plan, needs a key | Very fast, runs OpenAI's open GPT-OSS models |
| GLM (Z.ai) | Flash models are free, needs a key | Another opinion for Fusion |
| OpenRouter | 50 free requests a day | Sign in with your browser, no key to copy. With credit: hundreds more, including Gemini and GPT |
| OpenAI, Claude, DeepSeek | Paid per use, needs a key | The big models themselves |
| ChatGPT Plus or Pro | Your own plan | OpenAI's official sign-in, still in preview |
| Ollama | Free | Runs on your own computer |

Pictures without an account come from Pollinations, or from volunteers of AI Horde, which takes minutes. Free accounts at Cloudflare
and Pollinations add FLUX.2, Z-Image and more. Google's Nano Banana needs a key with billing turned on, and is free in Google's own Gemini app.

Web searches go to Exa, Tavily or Wikipedia. The free AIs are only used after you turn them on, and Sapphire
asks for a key at the moment you pick something that needs one. Paid AIs only answer when you pick them yourself.

## What it can do

- **Chat** with Fusion, or with one AI you pick, at the effort you set.
- **Fusion** looks at what your question needs: one AI for a quick question, three for a normal one, up to five for a hard one. Each comes from another company, so one key never pays for everything.
- **Pictures**: ask for one in a chat, or open **Images** to choose the picture AI and shape. Any language works: a free AI translates the description to English first.
- **Change a picture**: attach a photo in **Images** and say what should be different.
- **GitHub**: connect it in **Settings > Connectors** and open a repository as a project. The AIs look things up in its code, issues and pull requests. Save files back as a pull request or straight to the main branch. Nothing changes on GitHub until you press the button.
- **Checklists and tables** in the chat that you can tick, edit and sort. An open checklist stays in sight above the message box.
- **Files next to the chat**: documents, Mermaid diagrams, SVG drawings, tables, pages and React components, with every version and what changed.
- **Project files**: add PDFs, files, folders, repositories and notes. Only the parts that fit your question go along.
- **Skills**: saved instructions such as Code review. Type `/` in the message box.
- **Room in a chat**: the ring at the top right shows how full it is, and one button sums up the start.
- **Dictation**: press the microphone or Ctrl+D and speak. Your voice goes to Groq, Gemini or a free AI. Sapphire keeps no recording.
- **Help**: ask Sapphire how Sapphire works. Every AI has the guide, and answers link to the right page.
- **Deep research** reads more sources and writes a report.
- **Build** makes apps and scripts, shows them running and lets you download the files.
- **Memory** is shared by every AI. Tell one that you use TypeScript and they all know. See, change or delete it in **Settings > Memory**.
- **Temporary chats** use no memory, learn nothing and are gone when you close them.
- **Projects** keep chats together, with their own instructions and memory.
- **Tabs** stay open for the next time.
- **Settings > AI models > Usage** is on Saver, which asks each AI less often so free limits last longer.
- **Settings > Answers** sets length, tone, language and more for every AI. The standard instructions are there too, and you can change them.

## Your data

Windows: `%APPDATA%\Sapphire\library`. Mac: `~/Library/Application Support/Sapphire/library`.
AI keys are encrypted with a key kept in that same folder, so don't share the folder.
Memories are saved there too. The ones that fit your question are sent along to the AIs that answer it.

Removing Sapphire keeps this folder. Delete it yourself to erase everything.

## Updates

Sapphire looks for a new version on GitHub after it starts and every six hours. Nothing about you or your chats is sent.
On Windows it downloads in the background, is checked against GitHub's checksum and installs when you close the app.
On a Mac you get a download button, because updating by itself needs a paid Apple certificate.
Turn it off in **Settings > General**.

## Building it

Needs Node 24 or newer.

```
npm ci
npm test
npm run build:win
npm run build:mac
```

The Mac version has to be built on a Mac. **Actions > Build Sapphire** builds both on GitHub's machines.
Pushing a tag such as `v1.5.0` also puts them online as a release. The website's download buttons and the app's updates both use the newest one.
Raise `version` in `package.json` first.

`npm run build:personal` makes a copy for yourself that can also use your own Claude plan through Claude Code.
Don't share that copy: Anthropic has to approve apps that offer this to others.

Sapphire is an independent app. It isn't made or approved by the AI companies named here.

## License

Free to use, but you may not republish it or its code. See the [license](LICENSE). The libraries in `public/vendor` have [their own licenses](public/vendor/LICENSES.txt).
