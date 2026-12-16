---
paths:
  - 'src/main/store.ts'
  - 'src/main/store/**/*.ts'
---

# Persistence

- Choose recovery by what the loss costs the user. Data they can set again (settings): move the
  unreadable file aside and start from defaults. Data they cannot recreate (session history):
  keep every readable record, and tell the user when something could not be loaded.
  Why: an empty stats screen looks like the truth, so the user never looks for the backup.
- A file from a newer app version is not corrupt. Never replace irreplaceable data because of it.
  Why: going back to an older build is a normal user action.
- Never silently overwrite a file. Write atomically (temp file + rename).
  Why: a crash mid-write must not cost the user their data.
- Versioned JSON is the default (ADR-0003). If the data outgrows it (frequent appends, queries over
  a large history), propose a new ADR instead of working around the store.
  Why: JSON was chosen for tiny volumes and to avoid native modules, not as a goal in itself.
- A schema change bumps `schemaVersion` and adds a pure, tested, forward-only `migrate_vN_to_vN+1`
  in `src/main/store/migrations.ts`.
  Why: users skip releases, so every old version must upgrade step by step.
- Session-history IDs: `crypto.randomUUID()`; order by `startedAt`.
