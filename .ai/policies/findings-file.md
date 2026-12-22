> [!IMPORTANT] **Findings file (audit skills)**
>
> At the end of the audit, leave the findings other skills can read.
>
> 1. **Only in write mode.** In read-only chat write nothing and say
>    "findings.json not written: read-only mode".
> 2. **Path:** `.tls/output/<skill-name>/<YYYY-MM-DD>/findings.json` in the
>    project's root folder (today's date; a re-run the same day overwrites it).
>    Never under `.ai`: in a linked project it is shared with other projects. If
>    `.tls/.gitignore` is missing, create it holding the one line `*`; never
>    change the project's own `.gitignore`. If `.tls`, or a folder or file in
>    that path, is a link, save nothing: tell the user to remove or rename it (a
>    link can point at any file).
> 3. **Shape:** the schema in
>    `packages/core/src/lib/findings/audit-finding-schema.ts` is the source of
>    truth: `{ schemaVersion: 1, source, generatedAt, findings }`, at most 100
>    findings, each
>    `{ id, source, file, line?, symbol?, category, severity, kind, evidence }`.
>    `source` is your skill name. No findings: write an empty `findings` list
>    ("ran, found nothing").
> 4. **`file`** is the repo-relative file the evidence came from. An observation
>    with no file evidence stays in the report, not in the file.
> 5. **`kind`:** `mechanical` when a rule, lint or metric could detect it;
>    otherwise `judgement`.
> 6. **`severity`:** `critical` (security, data loss or a broken build), `high`
>    (blocks change), `medium` (slows change), `low` (cosmetic), `info`
>    (observation).
> 7. **`evidence`** (at most 500 characters) says where and why. Never copy a
>    secret value into it.
> 8. **Validate.** In a linked project:
>    `./.ai/rtk-run run validate-findings <path>`; in the stack repo:
>    `npm run validate:findings -- <path>`. On failure fix the file once and run
>    it again; on a second failure delete the file and report "findings.json not
>    written: invalid". With no validator available, report "findings.json
>    written, not validated".
