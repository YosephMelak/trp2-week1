# Held-out tasks (`HELDOUT.md`)

**Status:** awaiting the shared task list. The program team issues one `SWE-rebench` task-id list for every trainee; it has not been issued yet.

When it is issued:

1. Replace this file with the exact shared ids, one per line, **without edits**.
2. Commit the file unchanged.
3. Treat it as frozen. Tuning runs must use other `SWE-rebench` tasks and must not appear in `RESULTS.md`.

No ids are guessed, substituted, or generated here. `RESULTS.md` will report only the ids in this file, and only from saved run directories under `runs/`.

**Rule:** if the shared list is unavailable, the held-out evaluation is not run and `RESULTS.md` stays empty. A synthetic or re-used list is not a held-out set.
