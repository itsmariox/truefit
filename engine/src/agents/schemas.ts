// The shapes the models must answer in (the SDK forces the answer into these). Phase 1 step 7a: the generic versions. The old schemas in agent.ts stay
// until the cutover. See skills/README.md for the list of what changed (focus types instead of archetypes, the Writer returns a CvSelection).
const S = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({ type: "object", additionalProperties: false, required, properties });
const str = { type: "string" }, bool = { type: "boolean" };
const arr = (items: unknown) => ({ type: "array", items });
const en = (...v: string[]) => ({ type: "string", enum: v });
const nullable = (t: string) => ({ type: [t, "null"] });

export const SCHEMAS = {
  // The Analyst EXTRACTS what the ad says (each fact with a quote from the ad) and rates the requirements. Code decides "Can you take it", "Job match" and "Skills fit" (src/scoring.ts).
  analyst: S({
    company: str, role: str, location: str, salary_text: nullable("string"), seniority: str, years_required: nullable("number"), experience: S({ years: { type: "number" }, basis: str }),
    requirements: arr(S({ text: str, priority: en("must", "nice"), rating: en("strong", "moderate", "weak", "missing"), evidence_quote: str, note: str })),
    extracted: S({
      countries: arr(S({ name: str, quote: str })),
      places: arr(S({ text: str, quote: str })),
      work_mode: en("remote", "hybrid", "on_site", "not_stated"), work_mode_quote: str,
      remote_regions: arr(S({ text: str, quote: str })),
      salary: S({ stated: bool, min: nullable("number"), max: nullable("number"), currency: str, period: en("year", "month", "week", "day", "hour", "unknown"), quote: str }),
      level: en("entry", "junior", "mid", "senior", "lead", "executive", "not_stated"), level_quote: str,
      sponsorship: arr(S({ scope: str, status: en("offered", "not_offered", "must_have_right"), quote: str })),
    }),
    focus_id: nullable("integer"), focus_note: str,
    strengths: arr(S({ text: str, bullet_id: str })), gaps: arr(S({ gap: str, requirement: str, handle: str })),
    unverified_needed: arr(str), injection_suspected: bool, summary: str,
  }),
  writer: S({
    focus_id: nullable("integer"), summary: str, achievements: arr(S({ id: str, bold: str })),
    roles: arr(S({ role: str, bullets: arr(str) })), skills: arr(str), questions: arr(str), notes: str,
  }),
  writerReword: S({
    focus_id: nullable("integer"), summary: str, achievements: arr(S({ id: str, bold: str })),
    roles: arr(S({ role: str, bullets: arr(str) })), skills: arr(str), questions: arr(str), notes: str, rewrites: arr(S({ id: str, text: str })),
  }),
  checker: S({ claims: arr(S({ claim: str, evidence_quote: str, supported: bool, problem: str })), rule_breaks: arr(str), verdict: en("pass", "fail") }),
  checkerReword: S({ claims: arr(S({ claim: str, evidence_quote: str, supported: bool, problem: str })), rule_breaks: arr(str), rewrite_checks: arr(S({ id: str, supported: bool, problem: str })), verdict: en("pass", "fail") }),
  importer: S({
    roles: arr(S({ title: str, company: str, location: str, start_year: nullable("integer"), start_month: nullable("integer"), end_year: nullable("integer"), end_month: nullable("integer"), current: bool, bullets: arr(S({ text: str, tags: arr(str) })) })),
    skills: arr(str), education: arr(str),
  }),
  // Talk (My profile): a short reply and the changes the Interviewer proposes. Every operation field a kind does not use is null. Code checks every operation (talk-interviewer.ts); the model never writes trust.
  interviewer: S({
    reply: str,
    ops: arr(S({
      op: en("addRole", "editRole", "removeRole", "addBullet", "editBullet", "removeBullet", "addSkill", "editSkill", "removeSkill", "addEducation", "editEducation", "removeEducation", "addLanguage", "editLanguage", "removeLanguage", "addCertification", "editCertification", "removeCertification", "addProject", "editProject", "removeProject"),
      id: nullable("string"), ref: nullable("string"), role_id: nullable("string"), title: nullable("string"), company: nullable("string"), location: nullable("string"), text: nullable("string"), name: nullable("string"), new_name: nullable("string"),
      group: nullable("string"), level: nullable("string"), issuer: nullable("string"), year: nullable("integer"), start_year: nullable("integer"), start_month: nullable("integer"), end_year: nullable("integer"), end_month: nullable("integer"),
      current: nullable("boolean"), own_venture: nullable("boolean"), tags: arr(str),
    })),
  }),
  coach: S({ message: str }),
  // The gate in front of New job: is the pasted text a job ad at all? Only a confident "no" ever blocks anything (see access/adgate.ts).
  adcheck: S({ is_job_ad: bool, confidence: en("high", "low"), kind: en("job_ad", "question_or_chat", "other_document", "gibberish", "too_vague"), reason: str }),
} as const;
export type SchemaName = keyof typeof SCHEMAS;
