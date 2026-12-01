// CV import: what is sent, and what is accepted back. No AI, no network.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
const dir = path.dirname(fileURLToPath(import.meta.url));
const { maskForImport } = await import("../src/profile-import.ts");
const { importerPrompt } = await import("../src/agents/prompts.ts");
const { SCHEMAS } = await import("../src/agents/schemas.ts");
let failures = 0; const ok = (n: string, c: boolean) => { if (!c) failures++; console.log((c ? "PASS " : "FAIL ") + n); };
const CV = `Sam Example
sam.example@example.com | 07700 900456 | linkedin.com/in/sam-example
Marketing Coordinator, Northfield Retail, Leeds, March 2021 - Present
- Grew the newsletter list from 1,200 to 3,600 subscribers in 12 months.
- Built a weekly Google Analytics report for 4 store managers.
Assistant, Eastgate Ltd, York, 2018 - 2021
- Answered customer emails within one working day.
Skills: Google Analytics, Copywriting
BA Business, University of Leeds, 2014 - 2017`;
const masked = maskForImport(CV);
ok("1. before anything is sent, emails, phone numbers and LinkedIn links are removed from the CV text and line breaks are kept", !/@example|07700|linkedin\.com/.test(masked) && masked.split("\n").length >= 8 && /Northfield Retail/.test(masked));
const prompt = await importerPrompt({ skillsDir: path.join(dir, "..", "skills"), cvText: masked });
ok("2. the prompt holds ONLY the CV block (no profile, no other text), the instructions forbid rewriting and inventing, and the schema is the importer's", /^<cv>/.test(prompt.prompt) && prompt.prompt.endsWith("</cv>") && !/<profile>/.test(prompt.prompt) && /Copy, never rewrite/.test(prompt.system) && /Never invent/.test(prompt.system) && prompt.schema === "importer" && prompt.web === false && !/@example|07700/.test(prompt.prompt));
ok("3. the importer's schema asks for roles (with bullets), skills and education and nothing else", JSON.stringify(Object.keys((SCHEMAS.importer as any).properties)) === '["roles","skills","education"]');
{ const { maskForImport } = await import("../src/profile-import.ts");
  const cv = ["Jane Doe", "Marketing Lead", "2020-2025 Engineer at employer.com", "", "Experience", "Acme Ltd 2020-2023", "See my portfolio at https://portfolio.example.test/", "Website: launched employer.com to support a \u00a31M campaign.", "Ran email campaigns, see https://acme.example/case"].join("\n"), m = maskForImport(cv);
  ok("import redaction: 'my portfolio' wording anywhere in the CV redacts that address", /See my portfolio at \[link\]/.test(m) && !m.includes("portfolio.example.test"));
  ok("import redaction: a labelled line that introduces a sentence keeps its employer address and the whole achievement", m.includes("Website: launched employer.com to support a \u00a31M campaign."));
  ok("import redaction: a role/date/company line in a headingless header keeps its company address", m.includes("2020-2025 Engineer at employer.com"));
  ok("import redaction: an unlabelled address outside the header is left as it is", m.includes("see https://acme.example/case") && maskForImport("Jane\njane.example.dev | Leeds").includes("[link] | Leeds"));
}
{ const { maskForImport } = await import("../src/profile-import.ts"), m = (t: string) => maskForImport(["Experience", t].join("\n"));
  ok("import redaction: a label that introduces ONLY an address (any generic label, closing punctuation allowed) is contact; one that introduces a sentence is not", m("Website: https://portfolio.example.test/") === "Experience\nWebsite: [link]" && m("Site: portfolio.example.test.") === "Experience\nSite: [link]." && m("Website: launched employer.example.com to support a campaign") === "Experience\nWebsite: launched employer.example.com to support a campaign");
}
{ const { maskForImport, proposeName } = await import("../src/profile-import.ts"), cv = ["Jane Doe", "Marketing Lead", "jane@jane-doe.dev | Leeds", "", "Experience", "Marketing Lead at Acme (www.acme-corp.example) 2019-2023", "- Grew sign-ups by 40% on https://acme.example/case", "See jane-doe.dev for samples. Referee: Jane Doe, Acme"].join("\n"), m = maskForImport(cv);
  ok("first import: ONLY the guessed name line in the header and a name-based personal site are redacted (the name elsewhere stays: an unconfirmed guess never drives document-wide masking); the employer's address and the role line are kept", m.startsWith("[name]\n") && m.includes("Referee: Jane Doe") && !/jane-doe\.dev/.test(m) && m.includes("www.acme-corp.example") && m.includes("https://acme.example/case") && m.includes("Marketing Lead at Acme"));
  ok("first import: the name is still proposed to the person locally (by the same heuristic), and one fact on its own is not treated as a header", proposeName(cv) === "Jane Doe" && maskForImport("Project Management", { header: false }) === "Project Management");
}
{ const { maskForImport, proposeName } = await import("../src/profile-import.ts");
  const cv1 = ["Curriculum Vitae", "Marketing Lead", "Acme Ltd 2019-2023", "", "Experience", "Marketing Lead at Acme", "Ran email campaigns"].join("\n");
  ok("name guess: 'Curriculum Vitae' is skipped and a job title ('Marketing Lead', followed by a company and dates) is not taken as a name: nothing is masked and the role title stays in Experience", proposeName(cv1) === null && maskForImport(cv1) === cv1 && maskForImport(cv1).includes("Marketing Lead at Acme") && proposeName("CV\nSenior Software Engineer\nJane Doe") === "Jane Doe" && proposeName("Résumé\nJane Doe\nMarketing Lead") === "Jane Doe");
  const cv2 = ["Rhea Patel", "rhea@acme-work.example.com | https://studio-lumen.example.org", "", "Experience", "Marketing Lead, Acme 2019-2023", "- Launched https://acme-work.example.com/campaign for the Acme marketing team"].join("\n"), m2 = maskForImport(cv2);
  ok("work email host is NOT personal evidence: the employer's address that matches it is kept in the experience line, while a personal (non-name-based) address in the header block of the same CV is masked", m2.includes("https://acme-work.example.com/campaign") && !m2.includes("studio-lumen") && !m2.includes("rhea@"));
}
void readFileSync;

{ // the independent review (2026-11-18): more contact shapes are masked before a CV goes to Claude
  const t = "Tel: (020) 7946 0958, (555) 123-4567, 555.123.4567, 00 44 7700 900123\nsam [at] example.com | sam(at)example.com\nhttps://github.com/someone and github.com/foo/bar\nMarketing lead, 2019 - 2022. Grew the list from 12 000 to 45 000. Budget 250000 over 24 months, a 250 000 000 contract and 1 500 000 000 users.";
  const out = maskForImport(t);
  ok("import: phone numbers with brackets, dots or 00 prefixes, obfuscated emails and profile links are masked", !/7946|123-4567|555\.123|7700|sam \[|example\.com|github\.com/.test(out));
  ok("import: ordinary numbers in a CV (years, 12 000, 250000, 24 months) are left alone", /2019 - 2022/.test(out) && /12 000 to 45 000/.test(out) && /250000 over 24 months/.test(out) && /250 000 000 contract/.test(out) && /1 500 000 000 users/.test(out));
}
if (failures) { console.log(`\n${failures} FAILED`); process.exit(1); } else console.log("\nALL PASS");
