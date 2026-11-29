// The words on History and Settings (phase 7). STATUS: DRAFT, written without the owner's approval (see ISSUES.md, WORDING). Plain UK English.
import { branded } from "./service.ts";
const HISTORY_RAW = {
  title: "History", intro: "Every job you've looked at. Search by company or role.", search: "Search jobs", all: "Can you take it: any", sort: "Order", empty: "No jobs match.", none: "No jobs yet. Paste a job ad on New job to start.",
  sorts: { newest: "Newest first", oldest: "Oldest first", fit: "Best skills fit first", company: "Company A to Z" },
  summary: (s: { jobs: number; analysed: number; built: number; avgFit: number | null }) => `${s.jobs} job${s.jobs === 1 ? "" : "s"}, ${s.analysed} analysed, ${s.built} CV${s.built === 1 ? "" : "s"} built${s.avgFit === null ? "" : `, average skills fit ${s.avgFit}%`}.`,
  more: (shown: number, total: number) => `Showing ${shown} of ${total}. Show more`,
  takes: { ok: "Yes", unclear: "Unclear", blocked: "No" },
  takeLabel: "Can you take it",
  fitWord: (fit: number | null) => (fit === null ? "Skills fit unknown" : `Skills fit ${fit}%`),
};
const SETTINGS_RAW = {
  title: "Settings", saved: "Saved.",
  ai: "AI",
  cv: "Your CVs", tone: "Tone of messages", toneNote: "Used for cover notes and messages to recruiters. This is how each one sounds.", accent: "CV accent colour", accentNote: "The colour of your name and headings. This is how the top of your CV looks.", rtw: "Show my right to work on the CV",
  startup: "Start up", login: "Open the app when I log in",
  data: "Your data", dataNote: "Your profile and jobs are stored on this Mac. Truefit sends the AI service you chose only what it needs for each task, and checks GitHub for the latest version when it starts and once a day (the check contains no profile or job data; GitHub sees your IP address and the app version).",
  export: "Save a copy of everything", exported: (n: number) => `Saved ${n} job${n === 1 ? "" : "s"} to the file you chose.`, exportFailed: "The copy couldn't be saved.",
  delete: "Delete everything", deleteNote: "This removes your profile, jobs, CVs, saved sign-ins and settings from this Mac. It can't be undone. Type \"delete everything\" to confirm.", deleteLabel: 'Type "delete everything"', deleteGo: "Delete everything now", deleted: "Everything was deleted. The app will close.",
  searchLabel: "Search settings", searchNone: "No settings match that.", usage: "Usage", usageNote: "How many requests this app made to your AI service. Your plan is not billed per request, so there are no amounts here.", none: "Nothing used yet this month.",
  deleteJobs: "Delete jobs and CVs", deleteJobsNote: "This removes every job, CV and extra, and keeps your profile and settings. It can't be undone. Type \"delete jobs\" to confirm.", deleteJobsLabel: 'Type "delete jobs"', deleteJobsGo: "Delete jobs now", jobsDeleted: (n: number) => `Deleted ${n} job${n === 1 ? "" : "s"}.`,
  restore: "Restore from a copy", restoreNote: "Use a copy you saved above (for example on a new Mac). It replaces everything here: your profile, jobs and settings.", restorePick: "Choose a copy…", restoreBad: "That file isn't a copy made by this app.",
  restoreFound: (jobs: number, when: string, profile: boolean) => `This copy was saved ${when} and holds ${jobs} job${jobs === 1 ? "" : "s"}${profile ? " and a profile" : ""}.`, restoreLabel: 'Type "replace everything"', restoreHint: "Type \"replace everything\" to confirm.", restoreGo: "Replace everything with this copy", restored: "Restored. The app will close; open it again to carry on.",
  about: "About", guide: "First-run guide", guideNote: "Walk through the welcome steps again. Your profile and settings are not changed.", guideShow: "Show the guide", version: (v: string) => `Version ${v}`, problem: "That wasn't saved. Check the value and try again.",
};
const TELEGRAM_RAW = {
  title: "Telegram (optional)", intro: "Send job ads to your own Telegram bot and get your CV back on your phone. It only works while this Mac is awake and the app is open.",
  step1: "In Telegram, talk to @BotFather, create a bot, and paste its token here.", token: "Bot token", save: "Check and save",
  show: "Show the token while I type",
  malformed: "That doesn't look like a bot token. It looks like 123456789:ABC… with a colon in the middle; check for a missing or extra character.", refused: "Telegram didn't accept that token.", unreachable: "Couldn't reach Telegram. Check your internet connection.",
  saved: (n: string) => `Connected to your bot, @${n}.`, pair: "Pair with my Telegram", pairing: (c: string) => `In Telegram, send this code to your bot: ${c}`, cancel: "Cancel", paired: "Telegram is connected.", disconnect: "Disconnect Telegram",
};

// Light or dark (owner's decision 2026-11-20). STATUS: DRAFT, not yet approved by the owner.
export const APPEARANCE = {
  section: "Appearance", title: "How should Truefit look?", note: "Pick the look you find easiest to read. You can change it here at any time.",
  options: { light: "Light", dark: "Dark", system: "Match my Mac" } as const,
  welcomeTitle: "How would you like it to look?", words: ["theme", "dark mode", "light mode", "colours"],
};

// What each tone sounds like: the same short message to a recruiter, three ways. Fixed examples: choosing a tone never calls an AI service.
export const TONE_SAMPLES: Record<string, string> = {
  friendly: "Hi Sam, I saw the Marketing Executive role at Brightwell Home and I'd love to hear more. I've run email campaigns for three years and enjoy turning the numbers into clear next steps. Could we find 15 minutes this week?",
  neutral: "Hello Sam, I am writing about the Marketing Executive role at Brightwell Home. I have three years of experience running email campaigns and reporting on the results. I would welcome a short call this week.",
  concise: "Hello Sam. I'm interested in the Marketing Executive role at Brightwell Home. Three years running email campaigns. Free for a 15-minute call this week?",
};
// The colours of the CV accent choices, for the little previews only (the engine's own table, engine/src/cv/html.ts, is what the CV uses; a test keeps the two equal).
export const ACCENT_HEX: Record<string, string> = { oxford: "#002147", forest: "#1b4332", plum: "#4a1942", slate: "#2b3a4a", charcoal: "#222222" };

// The tables the screens read: worded for the chosen AI service (see service.ts).
export const HISTORY = branded(HISTORY_RAW);
export const SETTINGS = branded(SETTINGS_RAW);
export const TELEGRAM = branded(TELEGRAM_RAW);
