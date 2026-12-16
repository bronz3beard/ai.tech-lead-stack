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
>    requirement has changed: stop and ask the human.
> 5. **Bugs.** A bug slice starts with a failing test that reproduces the bug.
> 6. **No behaviour change.** A plan that changes no behaviour writes
>    `Behaviour change: none` and the reason. It then needs no slice-first test.
