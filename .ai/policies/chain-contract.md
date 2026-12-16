> [!IMPORTANT] **Chain contract (test first)**
>
> One contract for every step between the user story and the merged change.
>
> 1. **Slice-first test.** The first task of each slice writes the acceptance
>    test from the slice's Given-When-Then and runs it. It must fail, and the
>    task says why on one line: `Expected failure: <assertion or error>`.
> 2. **Cycle.** Every task after it goes Red → Green → Refactor, then verify and
>    commit. The last task of the slice proves the acceptance test and the full
>    suite green.
> 3. **Who runs it.** In read-only chat give the test and the exact command; the
>    user pastes the output back; never claim a run. In an IDE or MCP session
>    write the test and run it yourself.
> 4. **The test guards the requirement.** Never delete, skip or weaken an
>    acceptance test to make code pass. If what it asserts has to change, the
>    requirement has changed: that is a discovery (7).
> 5. **Bugs.** A bug slice starts with a failing test that reproduces the bug.
> 6. **No behaviour change.** A plan that changes no behaviour writes
>    `Behaviour change: none` and the reason. It then needs no slice-first test.
> 7. **Discoveries.** When the work shows what the plan did not know, append a
>    record to `discoveries.md` beside the plan. Never delete one.
>
>    ```text
>    ## D1
>
>    - **Slice and task:** S1, task 3.
>    - **Observation:** the route already limits requests.
>    - **Evidence:** `api/auth.ts:42`
>    - **Impact:** technical-only.
>    - **Decision:** reuse the limiter; task 4 amended.
>    - **Status:** accepted.
>    - **Approver:** not needed.
>    - **Follow-ups:** none.
>    ```
>
>    Evidence: `path:line`, or a command with its output. Impact: technical-only
>    | acceptance criteria | scope | tests | slice boundary | business rule.
>    Status: proposed | accepted | superseded.
>
> 8. **Triage.** Technical-only: record, amend the plan, continue. Anything
>    else: stop and ask the human, and the PM for a business rule.
> 9. **Flow back.** An accepted record is cited by id in the plan; in the
>    slice-set when criteria, tests, scope or a slice boundary change; in the
>    story when a business rule changes.
> 10. **Lock and guard.** After a slice's red run:
>     `./.ai/rtk-run run check-discoveries <discoveries> --plan <plan> --slice-set <slice-set> --record`.
>     Its closing task runs the same with `--guard`. Later cases go in another
>     file; only an approved record changes a locked test
>     (`--record --discovery <id>`). A Knowledge Item may mirror a record.
