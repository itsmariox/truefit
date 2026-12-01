// A pretend Claude for the PACKAGED TEST BUILD and the build tests only (phases 4h, 6). It is imported only behind `__TEST_BUILD__`, which the release build defines as false, so the
// bundler removes it: the release build is checked to contain none of this (see scripts/package.ts). It follows the real program's message stream and answers every role.
import { readFileSync } from "node:fs";
import { profileToPersona, type Profile } from "../../../../engine/src/profile.ts";
import { selectionBudget } from "../../../../engine/src/cv/selection.ts";

const SUMMARY = "Builds and runs practical programmes that teams adopt, using verified results from recent roles. Brings clear reporting and steady delivery to busy teams.";
export type FakeControls = { questions: string[]; failChecker: boolean; importAnswer: unknown; interviewAnswer: unknown; seen: { role: string; prompt: string }[] };

// The canned answer for one call, chosen by which skill the system prompt carries. Shared by the fake SDK stream (fakeQuery) and the fake provider (fake-provider.ts).
export function fakeAnswer(profileOrPath: string | Profile, controls: Partial<FakeControls>, system: string, prompt: string): unknown {
  {
    const profile: Profile = typeof profileOrPath === "string" ? JSON.parse(readFileSync(profileOrPath, "utf8")) : profileOrPath, ctx = profileToPersona(profile, new Date());
    const quote = (i: number) => ctx.bullets[i].text.slice(0, 60);
    const label = /# Job ad check/.test(system) ? "adcheck" : /# CV import/.test(system) ? "importer" : /# Profile interviewer/.test(system) ? "interviewer" : /# Fit analysis/.test(system) ? "analyst" : /# CV writing/.test(system) ? "writer" : /# Fact check/.test(system) ? "checker" : "coach";
    controls.seen?.push({ role: label, prompt });
    let answer: unknown = { message: `Looks like a good fit (test build). ${label}` };
    if (label === "coach" && /^mode: question/m.test(prompt)) answer = { message: `I need a fact that isn't in your profile: ${(controls.questions ?? []).join(" ")} Answer it, or build without it.` };
    // The pretend gate decides like a careful reader would, from the words: a vacancy talks about a role, duties or requirements; a question or a recipe does not. Only a clear "no" is high confidence.
    if (label === "adcheck") { const isAd = /\b(role|job|position|vacancy|responsibilit\w*|requirements?|experience|salary|apply|candidate)\b/i.test(prompt); answer = isAd ? { is_job_ad: true, confidence: "high", kind: "job_ad", reason: "It describes a role." } : { is_job_ad: false, confidence: "high", kind: "question_or_chat", reason: "It is not a vacancy." }; }
    if (label === "importer") answer = controls.importAnswer ?? readCv(prompt);
    // The pretend Interviewer reads the person's message: "Kubernetes" adds a skill; "40%" corrects the first achievement listed in <facts>; anything else is only a question.
    if (label === "interviewer") {
      const msg = prompt.match(/<message>\n([\s\S]*?)\n<\/message>/)?.[1] ?? "", first = prompt.match(/^ {4}\[([^\]]+)\] (.+?)(?: \[needs a look\])?$/m), none = (t: string) => ({ reply: t, ops: [] as unknown[] });
      answer = controls.interviewAnswer ?? (/kubernetes/i.test(msg) ? { reply: "Got it. I would add Kubernetes to your skills.", ops: [{ op: "addSkill", name: "Kubernetes", tags: [] }] }
        : /40%/.test(msg) && first ? { reply: "Got it. Here is what I would change.", ops: [{ op: "editBullet", id: first[1], text: `${first[2].replace(/[.]$/, "")}, a 40% rise in sign-ups.`, tags: [] }] } : none("Tell me a little more about that."));
    }
    if (label === "analyst") {
      // The pretend Analyst reads the ad's words (the same simple patterns every time), so a test can make a job blocked, unclear or fine by what the ad says. Every quote is a piece of the ad text, as the real one must give.
      const ad = /<job_ad>\n([\s\S]*?)\n<\/job_ad>/.exec(prompt)?.[1] ?? "", pick = (re: RegExp) => ad.match(re)?.[0] ?? "";
      const modeQ = pick(/\b(remote|hybrid|on-?site)\b/i), mode = /remote/i.test(modeQ) ? "remote" : /hybrid/i.test(modeQ) ? "hybrid" : /site/i.test(modeQ) ? "on_site" : "not_stated";
      const countries = [["United Kingdom", /\b(UK|United Kingdom)\b/], ["Germany", /\bGermany\b/], ["United States", /\b(USA|United States)\b/]].flatMap(([n, re]) => (ad.match(re as RegExp) ? [{ name: n as string, quote: pick(new RegExp(`[^.]*${(re as RegExp).source}[^.]*`)).trim() }] : []));
      const pay = ad.match(/[£€$]\s?([\d,]+)\s?(?:k)?\s?(?:-|to)\s?[£€$]?\s?([\d,]+)\s?(k)?(?:\s*(?:per|a|\/)\s*(year|month|annum))?/i), amt = (x: string, k: boolean) => Number(x.replace(/,/g, "")) * (k ? 1000 : 1);
      const levelRe = /\b(entry|junior|mid|senior|lead)\b|\bexecutive[- ]level\b/i, level = pick(levelRe).toLowerCase().replace(/[- ]level$/, "");
      const no = pick(/[^.]*\b(no|not|unable to|cannot)\b[^.]*sponsor[^.]*/i).trim(), yes = no ? "" : pick(/[^.]*\bwe (do )?sponsor[^.]*/i).trim();
      answer = { company: "Test Company", role: "Marketing Executive", location: "Leeds", salary_text: pay ? pay[0] : null, seniority: level || "mid", years_required: 2, experience: { years: 8, basis: "dated roles" },
        requirements: [{ text: "reporting", priority: "must", rating: "strong", evidence_quote: quote(1), note: "" }],
        extracted: { countries, places: [], work_mode: mode, work_mode_quote: modeQ, remote_regions: mode === "remote" ? countries.slice(0, 1).map((c) => ({ text: c.name, quote: c.quote })) : [],
          salary: pay ? { stated: true, min: amt(pay[1], !!pay[3] && Number(pay[1]) < 1000), max: amt(pay[2], !!pay[3]), currency: /£/.test(pay[0]) ? "GBP" : /€/.test(pay[0]) ? "EUR" : "USD", period: pay[4] ? (/month/i.test(pay[4]) ? "month" : "year") : "year", quote: pay[0] } : { stated: false, min: null, max: null, currency: "", period: "unknown", quote: "" },
          level: level || "not_stated", level_quote: level ? pick(levelRe) : "", sponsorship: no ? [{ scope: "all", status: "not_offered", quote: no }] : yes ? [{ scope: "all", status: "offered", quote: yes }] : [] },
        focus_id: 1, focus_note: "", strengths: [], gaps: [], unverified_needed: [], injection_suspected: false, summary: "A fake analysis made by the test build." };
    }
    if (label === "writer") {
      // Test build only: words in the ad choose what the pretend Writer and Checker do, so every state of a job can be reached through the real app ("[fake:question]" asks for a fact, "[fake:refuse]" makes the Checker refuse the CV).
      const ad = /<job_ad>\n([\s\S]*?)\n<\/job_ad>/.exec(prompt)?.[1] ?? ""; (controls as { markerFail?: boolean }).markerFail = /\[fake:refuse\]/.test(ad);
      if (/\[fake:question\]/.test(ad)) controls = { ...controls, questions: ["Have you managed a paid search budget? If so, how large?"] };
      const focus = 1, b = selectionBudget(ctx, focus);
      const ids = (r: string) => ctx.bullets.filter((x) => x.employer === r && (!ctx.focusRestrictions[x.id] || ctx.focusRestrictions[x.id].includes(focus))).map((x) => x.id);
      const roles = b.roles.map((r) => ({ role: r.id, bullets: ids(r.id).slice(0, r.min) })), rest = b.roles.flatMap((r) => ids(r.id).slice(r.min)), take = new Map(ctx.bullets.map((x) => [x.id, x]));
      answer = { focus_id: focus, summary: SUMMARY, achievements: rest.slice(0, b.achievements).map((id) => ({ id, bold: take.get(id)!.text.split(/\s+/).slice(0, 3).join(" ") })), roles, skills: ctx.skills.allowed.slice(0, Math.max(b.skills.min, 2)), questions: controls.questions ?? [], notes: "" };
    }
    if (label === "checker") { const fail = (controls.failChecker === true || (controls as { markerFail?: boolean }).markerFail === true) && !/<text_to_check>/.test(prompt); answer = { claims: [0, 1, 2, 3].map((i) => ({ claim: `claim ${i}`, evidence_quote: quote(i % 2), supported: true, problem: "" })), rule_breaks: fail ? ["a test failure"] : [], verdict: fail ? "fail" : "pass" }; }
    return answer;
  }
}

// A tiny reader for CVs written as "Title at Company 2019 - 2022", "- an achievement" lines and "Skills: a, b" (the pretend Importer of the test build and of the tests).
function readCv(prompt: string): unknown {
  const roles: Record<string, unknown>[] = [], skills: string[] = []; let cur = null as { bullets: { text: string; tags: string[] }[] } | null;
  for (const line of (prompt.match(/<cv>\n([\s\S]*?)\n<\/cv>/)?.[1] ?? "").split("\n")) {
    const m = line.replace(/^\(continued\) /, "").match(/^(.+?) at (.+?)\s+(\d{4}) - (\d{4}|Present)$/);
    if (m) { cur = { title: m[1], company: m[2], location: "", start_year: +m[3], start_month: 1, end_year: m[4] === "Present" ? null : +m[4], end_month: null, current: m[4] === "Present", bullets: [] } as never; roles.push(cur as never); }
    else if (line.startsWith("- ") && cur) cur.bullets.push({ text: line.slice(2), tags: [] });
    else if (line.startsWith("Skills: ")) skills.push(...line.slice(8).split(", "));
  }
  return { roles, skills, education: [] };
}

export function fakeQuery(profileOrPath: string | Profile, controls: Partial<FakeControls> = {}) {
  return (a: { prompt?: string; options: any }) => {
    const answer = fakeAnswer(profileOrPath, controls, String(a.options.systemPrompt), String(a.prompt ?? ""));
    const analystAd = /# Fit analysis/.test(String(a.options.systemPrompt)) ? String(a.prompt ?? "") : "";
    return (async function* () {
      yield { type: "system", subtype: "init", tools: ["StructuredOutput"], mcp_servers: [], plugins: [], skills: [], cwd: a.options.cwd, permissionMode: "default", apiKeySource: a.options.env.ANTHROPIC_API_KEY ? "ANTHROPIC_API_KEY" : "none" };
      // Test build only: words in the ad hold the analysis for a few seconds ("[fake:slow]", so a second job can be seen WAITING its turn, or the app closed mid-run) or make it fail like a sign-in that expired ("[fake:auth]").
      if (/\[fake:slow\]/.test(analystAd)) await new Promise((r) => setTimeout(r, 6000));
      if (/\[fake:auth\]/.test(analystAd)) { yield { type: "assistant", error: "authentication_failed" }; yield { type: "result", subtype: "success", is_error: true, api_error_status: null, result: "Not logged in · Please run /login", total_cost_usd: 0, modelUsage: {}, errors: [] }; throw new Error("Claude Code returned an error result: Not logged in · Please run /login"); }
      yield { type: "result", subtype: "success", is_error: false, structured_output: answer, total_cost_usd: 0.01, modelUsage: { m: { inputTokens: 100, outputTokens: 20 } }, errors: [] };
    })();
  };
}
