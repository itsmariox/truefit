// The words of the update banner and the About row (plain English, short sentences).
export const UPDATE = {
  title: (v: string) => `Update available: v${v}`,
  body: "After installing, macOS will ask you to approve Truefit again (Open Anyway), like the first time. Your profile and jobs stay. macOS may also ask for your Mac password to let the new version use \"Truefit Safe Storage\" in your Keychain. Choose Always Allow.",
  download: "Download", later: "Not now",
  aboutTitle: "Updates",
  aboutNote: "Truefit asks GitHub for the latest version when it starts and once a day. GitHub sees your IP address and the app version. Nothing about you or your jobs is sent.",
  none: "Not checked yet.",
  upToDate: (at: string) => `You have the latest version. Checked ${at}.`,
  available: (v: string, at: string) => `Version ${v} is available. Checked ${at}.`,
  failed: (at: string) => `Couldn't check for updates (are you offline?). Tried ${at}.`,
} as const;
