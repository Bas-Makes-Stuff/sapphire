# Sapphire

Every AI. One best answer. A desktop app for Windows and Mac.

ChatGPT, Grok, Nemotron, Kimi, Gemini, GLM, Claude and DeepSeek in one place.
Sapphire asks several of them at the same time, checks them against each other and gives you one direct answer.
Switch on Research and it reads the live web first.

**[Website and downloads](https://bas-makes-stuff.github.io/sapphire/)**

## First start

1. Open `Sapphire-Setup.exe` on Windows, or the `.dmg` file on a Mac.
2. Sapph, the gem, asks your name, your favorite color, dark or light, and who should answer, and shows you around. There is no account and no password.
3. Ask something.

The app isn't signed with a paid certificate yet, so both systems warn you the first time.
Windows: **More info > Run anyway**. Mac: **System Settings > Privacy & Security > Open Anyway**.

## The AIs

| Service | Cost | Good to know |
| --- | --- | --- |
| Nemotron through Kilo | Free, no account | A shared limit. Its makers may keep what you write and learn from it |
| Google Gemini | Free tier, needs a key | Strong free models, reads pictures. Sapphire picks the key up when you copy it |
| GLM (Z.ai) | GLM Flash is free, needs a key | Another opinion for Fusion |
| OpenRouter | 50 free requests a day | Sign in with your browser, no key to copy. GLM and Nemotron are free, the others work with credit |
| ChatGPT, Claude, Grok, Kimi, DeepSeek | Paid per use, needs a key | The big models themselves |
| ChatGPT Plus or Pro | Your own plan | OpenAI's official sign-in, still in preview |
| Ollama | Free | Runs the same AIs on your own computer, where they have open models |

Other AIs and small models are left out on purpose.

Web searches go to Exa, Tavily or Wikipedia. Nemotron is only used after you turn it on, and Sapphire
asks for a key at the moment you pick something that needs one. AIs that cost money per question answer when you pick them, or in Fusion after you allow it.

## What it can do

- **Chat** with Fusion, or with one AI you pick, at the effort you set.
- **Fusion** asks the best three AIs you connected, each from another company, and the strongest writes the single best answer. It reads how much your question needs: a greeting takes one free AI, a hard question the best free and small ones. Weak ones sit out when stronger ones can answer. The big ones, such as Claude and ChatGPT, are for Build.
- **Compare** puts the answers behind a Fusion answer next to each other. Keep the one you like best.
- **Quick ask**: Ctrl+Shift+Space (Command on a Mac) opens a small Sapphire box over whatever you are doing.
- **Paid AIs in Fusion**: off until you allow it. Then Build uses the big ones, and a chat one small one at most, for a hard question or when your other AIs are weak or at their limit. A note tells you each time credit may be used, and from which account. Change it in **Settings > Fusion**.
- **Spending limit**: set an amount a month and Sapphire stops using paid AIs when it is reached. Part of the count is an estimate.
- **Backup**: all chats, projects and memory in one file, and back again on another computer. Keys are never in it.
- **Sapph** gives the tour, short tips and shows how things went. Hide it in **Settings > Look**.
- **Files and photos in a chat**: attach, paste or drop a PDF, Word, Excel or PowerPoint file, code, or a picture, and ask about it. Files are read on your computer, and the AIs that answer get the text. Sapphire does not make pictures.
- **Change a message** you sent and go on from there, or answer again and switch between the answers.
- **Ask about this**: select a part of an answer and ask about just that.
- **Ctrl+K** (Command on a Mac) goes to any chat, project, app or setting.
- **Notifications** tell you when Build, Deep research or a long answer is done while you do something else.
- **Formulas** show as real formulas.
- **GitHub**: connect it in **Settings > Connectors** and open a repository as a project. The AIs look things up in its code, issues and pull requests. Save files back as a pull request or straight to the main branch. Nothing changes on GitHub until you press the button.
- **Checklists and tables** in the chat that you can tick, edit and sort. An open checklist stays in sight above the message box.
- **Files next to the chat**: documents, Mermaid diagrams, SVG drawings, tables, pages and React components, with every version and what changed.
- **Project files**: add PDFs, files, folders, repositories and notes. Only the parts that fit your question go along.
- **Room in a chat**: the ring at the top right shows how full it is, and a free AI sums up the start when it gets long.
- **Dictation**: press the microphone or Ctrl+D and speak. Your voice goes to Groq, Gemini or Nemotron. Sapphire keeps no recording.
- **Help**: ask Sapphire how Sapphire works. Every AI has the guide, and answers link to the right page.
- **Research** searches at the moment you ask, opens the pages and PDFs, and prefers new ones over old ones. Click a number in the answer to see the words it came from.
- **Deep research** searches from several sides, looks for what is missing, writes a report, and has another AI check it line by line against the pages.
- **Build** makes apps with the best builders you have. Sapphire then opens each app, tries its buttons, looks at it on a wide screen and a phone, and has mistakes fixed before you get it. When an idea can go two ways, it asks first. Point at any part to change it, go back to an earlier build, and download the files.
- **My apps** shows everything you built. Each app opens in its own window and keeps what you enter in it, on your computer.
- Which AI builds best comes from [Arena's web development board](https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset) (CC BY 4.0).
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
On Windows it downloads in the background, is checked against GitHub's checksum and installs when you quit the app.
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
