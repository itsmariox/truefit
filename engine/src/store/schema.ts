// The real migrations. NEVER edit a migration that has shipped: add a new one, with a migration test (tests/migrate.test.ts). Version 1 is the first format.
import type { Migration } from "./migrate.ts";
import { PROFILE_V2_VERSION } from "../profile-v2.ts";
import { upgradeProfileDoc } from "../profile-upgrade.ts";
import { recordFacts } from "./identity-history.ts";

export const MIGRATIONS: Migration[] = [
  {
    version: 1, name: "first format: profile, settings, job index",
    up(db) {
      db.exec(`
        CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        -- The profile is ONE document (the structured Profile the engine validates). It is saved whole, so it is never half-written.
        CREATE TABLE profile (id INTEGER PRIMARY KEY CHECK (id = 1), doc TEXT NOT NULL, profile_format INTEGER NOT NULL, updated_at TEXT NOT NULL);
        -- Settings: one row per key, value is JSON. Secrets (API key, Telegram token) are NEVER stored here: they live in the macOS Keychain.
        CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);
        -- The job index: one row per job folder. The folder is the truth; this table only makes History fast and can be rebuilt from the folders.
        CREATE TABLE jobs (
          folder TEXT PRIMARY KEY,
          status TEXT NOT NULL, source TEXT NOT NULL, url TEXT,
          company TEXT, role TEXT, verdict TEXT, fit INTEGER,
          created TEXT NOT NULL, updated TEXT NOT NULL
        );
        CREATE INDEX jobs_updated ON jobs(updated);
        CREATE INDEX jobs_status ON jobs(status);
      `);
    },
  },
  {
    // Phase 2d: History needs a stable job id (the folder is renamed once the company and role are known) and search over company and role.
    version: 2, name: "job id and History search",
    up(db) {
      db.exec(`
        ALTER TABLE jobs ADD COLUMN id TEXT;
        CREATE UNIQUE INDEX jobs_id ON jobs(id) WHERE id IS NOT NULL;
        CREATE VIRTUAL TABLE jobs_fts USING fts5(company, role, folder UNINDEXED, tokenize = 'unicode61 remove_diacritics 2');
        INSERT INTO jobs_fts(company, role, folder) SELECT COALESCE(company, ''), COALESCE(role, ''), folder FROM jobs;
      `);
    },
  },
  {
    // Phase 2 review: deleting rows from an FTS5 table leaves the deleted words in the index (they are lowercased tokens) until its segments are merged; neither
    // PRAGMA secure_delete nor VACUUM reaches them. FTS5's own secure-delete option overwrites them, and `optimize` rewrites what an older database already left behind.
    version: 3, name: "search index secure delete",
    up(db) {
      db.exec(`
        INSERT INTO jobs_fts(jobs_fts, rank) VALUES ('secure-delete', 1);
        INSERT INTO jobs_fts(jobs_fts) VALUES ('optimize');
      `);
    },
  },
  {
    // Phase 3e: a durable record of every Claude call (cost, tokens, outcome) for the usage total and the optional monthly spend cap. It lives in the database, NOT in the job
    // folders, so deleting jobs or importing an export does not reset the total. It holds no ad, CV or profile text and no secret.
    version: 4, name: "usage ledger",
    up(db) {
      db.exec(`
        CREATE TABLE usage (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          at TEXT NOT NULL,                    -- when the call finished (ISO time)
          job TEXT,                            -- the job folder name, for information only
          role TEXT NOT NULL,                  -- analyst, writer, checker, coach:verdict ...
          model TEXT,
          mode TEXT,                           -- subscription or apiKey (what the call was billed to)
          input_tokens INTEGER NOT NULL DEFAULT 0,
          output_tokens INTEGER NOT NULL DEFAULT 0,
          cost_usd REAL NOT NULL DEFAULT 0 CHECK (cost_usd >= 0),
          ok INTEGER NOT NULL CHECK (ok IN (0, 1)),
          error_code INTEGER,                  -- the exit code of a failed call
          ms INTEGER
        );
        CREATE INDEX usage_at ON usage(at);
      `);
    },
  },
  {
    // Which AI service made each call, so Settings can show Claude and OpenAI use separately. Every call recorded before this existed was a Claude call (the only service there was).
    version: 5, name: "usage ledger: which service",
    up(db) { db.exec("ALTER TABLE usage ADD COLUMN provider TEXT; UPDATE usage SET provider = 'claude' WHERE provider IS NULL;"); },
  },
  {
    // v0.0.2: the profile gets work authorisation as countries, github and website, own-venture roles, and loses "levels to avoid" and "roles to avoid" (see profile-upgrade.ts). The stored
    // document is rewritten once, in this migration's own transaction; the app takes a backup first (openStore), and a v0.0.1 app now sees format 3 and refuses it as too new instead of misreading it.
    version: 6, name: "profile for v0.0.2",
    up(db) {
      db.run("DELETE FROM settings WHERE key = 'showRightToWork'"); // the "show my right to work" setting is gone (the CV line is always printed); its stored row is removed, nothing else
      const row = db.get<{ doc: string; profile_format: number; updated_at: string }>("SELECT doc, profile_format, updated_at FROM profile WHERE id = 1");
      if (!row || row.profile_format >= PROFILE_V2_VERSION) return;
      const { profile } = upgradeProfileDoc(JSON.parse(row.doc), row.updated_at); // the time of the last save, never the clock: the same data always upgrades to the same document
      db.run("UPDATE profile SET doc = ?, profile_format = ? WHERE id = 1", JSON.stringify(profile), PROFILE_V2_VERSION);
    },
  },
  {
    // The durable, append-only list of every hard fact the person has ever saved (see identity-history.ts), seeded here from the profile already stored.
    version: 7, name: "identity history",
    up(db) {
      db.exec("CREATE TABLE IF NOT EXISTS identity_history (kind TEXT NOT NULL, value TEXT NOT NULL, first_seen TEXT NOT NULL, PRIMARY KEY (kind, value));");
      const row = db.get<{ doc: string; updated_at: string }>("SELECT doc, updated_at FROM profile WHERE id = 1");
      if (row) { try { const p = upgradeProfileDoc(JSON.parse(row.doc), row.updated_at).profile; recordFacts(db, { name: p.locked.identity.name, email: p.locked.contact.email, phone: p.locked.contact.phone, linkedin: p.locked.contact.linkedin, github: p.locked.contact.github, website: p.locked.contact.website, links: p.locked.contact.links }, new Date(row.updated_at)); } catch { /* an unreadable profile adds nothing */ } }
    },
  },
  {
    // v0.0.2 (jobs): the verdict label is gone. The index now keeps whether a job has been analysed (whatever its fit or any old label) and its "Can you take it" result. The old `verdict` column stays as raw data and is no
    // longer read. The values are filled in properly from the job folders by the start-up rebuild; the guess here (an old verdict means analysed) only covers the moment before that.
    version: 8, name: "jobs: analysed and can-take columns",
    up(db) {
      db.exec("ALTER TABLE jobs ADD COLUMN analysed INTEGER; ALTER TABLE jobs ADD COLUMN can_take TEXT;");
      db.run("UPDATE jobs SET analysed = CASE WHEN verdict IS NOT NULL OR fit IS NOT NULL THEN 1 ELSE 0 END");
    },
  },
  {
    // v0.0.2 "Talk": the saved conversation on My profile, and the suggestions (proposals) it made. A proposal waits here until the person presses Save or Not this; it holds the changes it would make
    // (facts only, never a CV's full text) and the profile revision it was made against. Deleted with everything else; part of the export and the automatic backup (see talk-store.ts).
    version: 9, name: "profile conversation",
    up(db) {
      db.exec(`
        CREATE TABLE talk_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('user', 'assistant')), text TEXT NOT NULL, files TEXT NOT NULL DEFAULT '[]', proposal_id TEXT);
        CREATE TABLE talk_proposals (
          id TEXT PRIMARY KEY, at TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('pending', 'saved', 'discarded', 'stale', 'expired')),
          base_revision TEXT NOT NULL, quote TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'said', ops TEXT, changes TEXT NOT NULL DEFAULT '[]', view TEXT NOT NULL DEFAULT '[]', notes TEXT NOT NULL DEFAULT '[]', files TEXT NOT NULL DEFAULT '[]', resolved_at TEXT
        );
      `);
    },
  },
];
