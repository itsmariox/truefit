<div align="center">

<img alt="Truefit: know which jobs to chase, apply with a CV that is true" src=".github/assets/banner.png" width="100%">

<br>

**Paste a job ad. Find out if it is worth your time, then get a CV that only says what is true.**<br>
It runs on your Mac with the AI service you choose, and asks before your profile or jobs leave.

<br>

[![Download for Mac](https://img.shields.io/badge/Download_for_Mac-fafafa?style=for-the-badge&logo=apple&logoColor=0a0a0a)](../../releases/latest)&nbsp;
[![Read the docs](https://img.shields.io/badge/Read_the_docs-2a2a28?style=for-the-badge&logo=readthedocs&logoColor=fafafa)](docs/README.md)&nbsp;
[![Website](https://img.shields.io/badge/Website-2a2a28?style=for-the-badge&logo=vercel&logoColor=fafafa)](https://truefit-site.vercel.app)

<sub>Apple silicon Mac · macOS 13 or later · unsigned, so macOS asks you to approve it once: [see the steps](#install-the-unsigned-dmg)</sub>

<br>

![Release](https://img.shields.io/github/v/release/itsmariox/truefit?include_prereleases&label=release&color=2a2a28)
![Stars](https://img.shields.io/github/stars/itsmariox/truefit?color=2a2a28)
![Licence: MIT](https://img.shields.io/badge/licence-MIT-2a2a28)
![CI](https://img.shields.io/github/actions/workflow/status/itsmariox/truefit/ci.yml?branch=main&label=checks)
![Status: pre-release](https://img.shields.io/badge/status-pre--release-d97757)
![Telemetry: none](https://img.shields.io/badge/telemetry-none-2a2a28)

</div>

> **Truefit is pre-release software.** The first download is an unsigned disk image. See [Get Truefit](#get-truefit) for what that means and how to open it.

---

## Paste a job. Get the truth.

<img alt="The job page: three scores (skills fit, can you take it, job match), then what fits you and where you are thin" src=".github/assets/scores.jpg">

**Three clear scores.** *Skills fit* is how much of what the ad asks for your profile shows. *Can you take it* says whether you can work there, from where you can work without sponsorship and what the ad says about visas. *Job match* counts your own preferences (pay, work mode, place, level) as met, not met or unknown, for example "2 met · 1 not met · 1 unknown". The strengths and gaps sit underneath. There is no Apply or Skip label: you decide.

<img alt="A finished one-page CV over the app" src=".github/assets/cv.jpg">

**A one-page CV from facts you confirmed.** Written only from your verified profile, then checked twice before you see it.

<img alt="My profile, Talk: you say or type a fact, and Truefit shows the exact change to save" src=".github/assets/talk.jpg">

**Talk to build your profile.** Type or speak, or attach several CVs. Truefit shows every change it suggests, and nothing is saved until you press Save.

<img alt="My profile, See and edit: verified facts and the ones waiting for a look" src=".github/assets/profile.jpg">

**Your profile is the only source.** Only facts you tick as true are ever shown to the AI service. Anything unsure waits for your look.

<img alt="Extras: cover note, interview prep, recruiter message and company brief" src=".github/assets/extras.jpg">

**Extras when you want them.** A cover note, a recruiter message, interview prep and a company brief, plus optional control from your phone through your own Telegram bot.

## Built for the real job hunt

- **Triage first.** Know whether an ad is worth an evening before you spend one.
- **Tailor, do not invent.** The CV picks and orders what is already in your profile for this role.
- **Honest scores.** Each score says what it rests on, and an unknown stays unknown instead of guessed. You can skip a job whenever you like.
- **Date-overlap checks.** Roles that overlap by more than three months, or CVs that disagree about a date, are flagged for you to fix.
- **Your own plan.** Connect your Claude or ChatGPT plan in one click. No key to paste, and the app shows how many requests it made, not money.
- **Export and delete everything.** Both are buttons in Settings.

## Your profile is the source of truth

- You confirm every fact. Of your profile facts, only confirmed ones are shown to the AI service.
- Anything uncertain waits under "Needs a look" and is not used until you accept or fix it.
- Hard facts (name, city, country, email, phone, LinkedIn, GitHub, website) are kept apart from the rest of your profile. CV import can fill a blank name, email, phone or LinkedIn field on this Mac for you to check. You can edit these fields yourself.
- What I want (pay and currency, places, work modes, the levels you'd take, and the countries where you can work without a visa or sponsorship) is yours too. Anywhere else, you'd need sponsorship. Your CV always carries a short "Authorised to work in" line built from those countries.
- In v1, CV bullets are chosen and ordered, not rewritten: they stay word for word as you wrote them.

## Your Mac. Your model. Your rules.

- **No telemetry.** No analytics, no crash reports.
- **One update check.** Truefit asks GitHub for the latest version when it starts and once a day. GitHub sees your IP address and the app version. Nothing about you or your jobs is sent.
- **Your data stays on your Mac.** Profile, jobs, CVs and history live in a local folder.
- **Keys are stored encrypted.** Your ChatGPT sign-in and your Telegram bot token are encrypted and protected by the macOS Keychain.
- **For job work, only verified profile facts reach the AI service.** Job prompts also carry your matching preferences (What I want) and, where needed for checking, earlier analysis or draft text, plus the job ad itself, which the service needs to read. Importing a CV is a separate send: the text of your CV goes to the AI service once. Before sending, Truefit hides names and contact details it can recognise, but unrecognised details, including a personal website, may still be sent.
- **Plans only.** The app connects with your own Claude or ChatGPT plan. It never asks for an API key.

One thing worth knowing: when you paste a job ad, the first part of it (up to 3,000 characters) goes to the AI service you chose for a small "is this a job ad?" check, using that service's cheapest model, before the full analysis. If the check cannot run, your job goes through anyway. If you paste a link, the app reads that page once.

## Tested, not promised

Measured on 2026-11-20 by running the project's own test commands (`npm test` in `engine/`, `npm run check` in `app/`) on an Apple silicon Mac:

| Suite | Test files | Result |
|---|---|---|
| Engine (`engine/`) | 52 | 1,052 checks passed, 0 failed |
| App (`app/`) | 26 (24 plain scripts and 2 Vitest files) | 323 checks and 102 Vitest tests passed, 0 failed; type check and lint clean |

These are the project's own tests, written by the project's authors. They show the code does what the authors intended. They are not an independent audit, and they say nothing about how well the AI service you choose will behave. Tests that need a screen (the real Electron window and the packaged app) are run by hand before a release and are not in these numbers.

## Under the hood

```mermaid
flowchart LR
  P[Your confirmed profile] --> A
  J[Job ad] --> G{Is it a job ad?}
  G --> A[Analyst]
  A --> C1[Code checks on the answer]
  C1 --> V[Three scores: skills fit, can you take it, job match]
  V -->|you press Build CV| W[Writer: chooses and orders your facts]
  W --> R[Code rules]
  R --> F[Render, fit and ATS checks]
  F --> K[Checker: every claim needs a quote from your profile]
  K --> D[One-page PDF]
  V -.->|on request| E[Extras: cover note, recruiter message, interview prep, company brief]
```

Plain code runs the steps in a fixed order and checks each AI answer before using it; the AI agents only analyse, choose and review. If the AI service is slow, signs you out or hits a limit, the job pauses and resumes where it stopped.

**Stack:** [Electron](https://www.electronjs.org/), React and TypeScript for the app; an engine in `engine/` run by Node with native type stripping (no build step); Claude through the Claude Agent SDK, or OpenAI over plain HTTPS.

## Next on the list

- A Windows version.
- An official, signed and notarised Mac app, so macOS opens it without the first-launch warning.
- Jobs found for you: matching openings to your skills, so you do not have to search.
- Support for more countries.

## Straight answers

**What does it cost?**
The app is free. You pay the AI service you choose: your existing Claude or ChatGPT plan. Requests from the app count towards that plan's usage, and Settings shows how many requests it made.

**Which AI services?**
Claude (your Claude plan) and ChatGPT (your ChatGPT plan). Choose a service, press Connect and approve it in your browser; the app tests the connection by itself. Anthropic and OpenAI decide how plans may be used. Using a ChatGPT plan is a beta preview that OpenAI may change or stop. If you used an API key in an earlier version, the app forgets it and asks you to connect.

**Where does my data go?**
It stays on your Mac, except what the chosen AI service needs to do the work (for job work, your confirmed profile facts, your matching preferences, earlier analysis or draft text where checking needs it, and the job ad; for a CV import, the text of your CV, with names and contact details hidden where Truefit can recognise them, so an unrecognised detail such as a personal website may still be sent), Telegram messages if you turn Telegram on, and a job link you paste, which the app reads once. The one other thing that leaves your Mac is the update check: Truefit asks GitHub for the latest version when it starts and once a day, and GitHub sees your IP address and the app version. Nothing about you or your jobs is sent. There is no telemetry.

**What about Talk on My profile?**
What you type or say, your earlier messages in the conversation, the facts already in your profile (jobs, achievements, skills, studies and the like, including any waiting for a look) and the text of files you attach are sent to the AI service you chose. Before sending, Truefit hides names and contact details it can recognise; an unrecognised detail, such as a personal website, may still be sent. Recordings stay on this Mac. Truefit suggests changes to your jobs, achievements, skills and studies; nothing is saved until you press Save, and your hard facts and preferences are never changed from there. The conversation is saved on this Mac. It is part of "Save a copy of everything" and of the automatic backups, and "Delete everything" removes it. The text of an attached file is not kept, only the facts found in it and the file's name.

**Can it make mistakes?**
Yes. The AI can misjudge a job or write something clumsy. The design limits the damage: the CV is built only from facts you confirmed, bullets are not rewritten in v1, and a checker must find a supporting quote in your profile for every claim. Read the CV before you send it.

**Which Macs?**
Apple silicon only. There is no Intel build.

**Why does macOS warn me?**
The app does not have an Apple Developer signature yet, so macOS blocks the first launch until you approve it once. See [Install the unsigned DMG](#install-the-unsigned-dmg).

**Do I need Telegram?**
No. It is optional. If you want it, you use your own bot, and it works while the app is open.

## Get Truefit

**Status: pre-release.** It works end to end, but it is not signed or notarised by Apple.

**You need:**
- An Apple silicon Mac. macOS 13 or later (the minimum the app declares; it has not been tested on versions that old).
- A Claude plan or a ChatGPT plan. Nothing else to install: the Claude program is inside the app, and OpenAI is reached directly.

### Install the unsigned DMG

Truefit is **unsigned** because it has no Apple Developer signature yet. That is why macOS stops it the first time. It does not mean Apple has reviewed it, and it does not mean anyone has certified it. What is true: the code is open, each release has a published SHA-256 checksum, and you should only download it from this repository's [Releases page](../../releases).

1. Download `Truefit-<version>-unsigned.dmg` from the [latest release](../../releases/latest).
2. Check it against the SHA-256 published on the release page:
   ```bash
   shasum -a 256 ~/Downloads/Truefit-<version>-unsigned.dmg
   ```
   The two values must match exactly. If they do not, delete the file.
3. Open the DMG and drag **Truefit** into your **Applications** folder.
4. Double-click it. When macOS warns you, click **Done** (do not move it to the Bin).
5. Open **System Settings → Privacy & Security**. Scroll down to the message about Truefit and click **Open Anyway**.
6. Enter your Mac password if asked, then click **Open** in the next box.

From then on it opens normally. If the app says it is damaged, open **Terminal** and run:

```bash
xattr -dr com.apple.quarantine /Applications/Truefit.app
```

then try again. Only do this for a copy you got from the place you trust. The same steps are in [docs/FIRST-RUN.md](docs/FIRST-RUN.md).

### Updating

When a newer version is out, Truefit shows **Update available** at the top of the window. **Download** opens the new disk image in your browser. Install it the same way as the first time. macOS will ask you to approve Truefit again (**Open Anyway**), because each build is unsigned. Your profile and jobs stay. macOS may also ask permission to use Truefit's saved sign-in after an update. If access is refused, you may need to connect again. Settings → About shows the last check.

### Run from source

```bash
cd app && npm ci
npm run dev          # the real app in development
npm run preview      # the pages in a browser with a pretend connection (http://localhost:5190/?scenario=jobs)
npm test             # every test that needs no screen
npm run e2e          # the real app in Electron (needs a screen)
npm run package      # a local, unsigned release .app (dist/release)
npm run e2e:packaged # builds the test .app and runs the packaged tests
npm run dmg          # an unsigned disk image of the release app
```

You need Node 24. The engine (`engine/`) holds the profile, the job pipeline and the AI access code; the app (`app/`) is Electron + React.

## Build with us

- Start with [CONTRIBUTING.md](CONTRIBUTING.md).
- Found a bug? [Open a bug report](../../issues/new?template=bug_report.yml).
- Have an idea? [Suggest a feature](../../issues/new?template=feature_idea.yml).
- Found a security problem? Do not open a public issue; follow [SECURITY.md](SECURITY.md).
- Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Licence

Copyright 2026 The Truefit authors. Released under the [MIT licence](LICENSE). Bundled third-party software, fonts and models keep their own licences: see [NOTICES.md](NOTICES.md).
