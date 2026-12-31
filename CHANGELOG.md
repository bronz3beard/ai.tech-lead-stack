# Changelog

All notable changes to this project are recorded here. From 1.1.0 on,
release-please writes each entry from the commit messages on `main` (see
[docs/releasing.md](docs/releasing.md)); nobody edits this file by hand.

## [3.2.3](https://github.com/bronz3beard/ai.tech-lead-stack/compare/v3.2.2...v3.2.3) (2026-12-31)


### Fixed

* **docs:** use qwen4:35b-a3b as the local model example ([#400](https://github.com/bronz3beard/ai.tech-lead-stack/issues/400)) ([d363d3c](https://github.com/bronz3beard/ai.tech-lead-stack/commit/d363d3ce2c705059d9e1785d44d5695475661b24))

## [3.2.2](https://github.com/bronz3beard/ai.tech-lead-stack/compare/v3.2.1...v3.2.2) (2026-12-30)


### Fixed

* **reflexion:** use one pass rule in the loop, its report and the evals ([#397](https://github.com/bronz3beard/ai.tech-lead-stack/issues/397)) ([f92010d](https://github.com/bronz3beard/ai.tech-lead-stack/commit/f92010d7a626fd9aea1ab97e1ecfe23ca254c503))

## [3.2.1](https://github.com/bronz3beard/ai.tech-lead-stack/compare/v3.2.0...v3.2.1) (2026-12-30)


### Fixed

* **evals:** say why an agent could not run, and steady two speed tests ([#395](https://github.com/bronz3beard/ai.tech-lead-stack/issues/395)) ([0ee4e30](https://github.com/bronz3beard/ai.tech-lead-stack/commit/0ee4e30ee317a82a5ebeeb234168768b27a7895b))

## [3.2.0](https://github.com/bronz3beard/ai.tech-lead-stack/compare/v3.1.0...v3.2.0) (2026-12-30)


### Added

* **design:** check measurable budgets in the design review ([#394](https://github.com/bronz3beard/ai.tech-lead-stack/issues/394)) ([58829c0](https://github.com/bronz3beard/ai.tech-lead-stack/commit/58829c063002bcc5cc353468718853b7d35bd8c4))
* **evals:** measure judges on repeat runs and held-out plans ([#392](https://github.com/bronz3beard/ai.tech-lead-stack/issues/392)) ([b13844d](https://github.com/bronz3beard/ai.tech-lead-stack/commit/b13844d8e5c30e3a9c594f44dc61f29d750ddbee))
* **mcp:** ask a person before an agent approves a knowledge item ([#393](https://github.com/bronz3beard/ai.tech-lead-stack/issues/393)) ([cf11be0](https://github.com/bronz3beard/ai.tech-lead-stack/commit/cf11be0d3c6bea56aef464b21f55b27e337f793b))


### Fixed

* **evals:** fail a malformed answer or test plan ([#390](https://github.com/bronz3beard/ai.tech-lead-stack/issues/390)) ([03c8e57](https://github.com/bronz3beard/ai.tech-lead-stack/commit/03c8e57accd60e3773969a81fbdbce75f8bc40e7))
* **harness:** let the judge recipe run on a model in Ollama ([b13844d](https://github.com/bronz3beard/ai.tech-lead-stack/commit/b13844d8e5c30e3a9c594f44dc61f29d750ddbee))
* **hooks:** fail when a guard file cannot be read ([b13844d](https://github.com/bronz3beard/ai.tech-lead-stack/commit/b13844d8e5c30e3a9c594f44dc61f29d750ddbee))
* **reflexion:** refuse a critic score outside 0 to 10 ([b13844d](https://github.com/bronz3beard/ai.tech-lead-stack/commit/b13844d8e5c30e3a9c594f44dc61f29d750ddbee))

## [3.1.0](https://github.com/bronz3beard/ai.tech-lead-stack/compare/v3.0.1...v3.1.0) (2026-12-29)


### Added

* **eval-harness:** detect direct SDK calls in TypeScript ([#358](https://github.com/bronz3beard/ai.tech-lead-stack/issues/358)) ([2316c34](https://github.com/bronz3beard/ai.tech-lead-stack/commit/2316c3450f3e8455fd659fdef3cb3bd975594cb0))
* **eval-harness:** find AI calls in any language ([#354](https://github.com/bronz3beard/ai.tech-lead-stack/issues/354)) ([2df54e4](https://github.com/bronz3beard/ai.tech-lead-stack/commit/2df54e455ca4e9479fa385bb54a4735872578393))
* **eval-harness:** find tests, gates and evals in ten more languages ([#377](https://github.com/bronz3beard/ai.tech-lead-stack/issues/377)) ([b7af5d8](https://github.com/bronz3beard/ai.tech-lead-stack/commit/b7af5d855e9036d184afbd366a499f0b79051345))
* **eval-harness:** follow Python imports to tests and gates ([#361](https://github.com/bronz3beard/ai.tech-lead-stack/issues/361)) ([9a5a921](https://github.com/bronz3beard/ai.tech-lead-stack/commit/9a5a92161c74ff5dd47d77ae9fa7e043869266e4))
* **eval-harness:** give the code for a missing check in eight more languages ([#378](https://github.com/bronz3beard/ai.tech-lead-stack/issues/378)) ([c88a50c](https://github.com/bronz3beard/ai.tech-lead-stack/commit/c88a50c8dcbea90fbc07092e272947366957b725))
* **eval-harness:** give the code or the steps for each missing check ([#375](https://github.com/bronz3beard/ai.tech-lead-stack/issues/375)) ([9724ee3](https://github.com/bronz3beard/ai.tech-lead-stack/commit/9724ee38071bb497e23d8ba03e6159ea4256833b))
* **eval-harness:** put the first steps on top and hide what may be a secret ([#376](https://github.com/bronz3beard/ai.tech-lead-stack/issues/376)) ([5d58c9a](https://github.com/bronz3beard/ai.tech-lead-stack/commit/5d58c9adf4edf572117196ca4aca3246223bdda8))
* **eval-harness:** tell present, missing and unknown checks apart ([#373](https://github.com/bronz3beard/ai.tech-lead-stack/issues/373)) ([f7ac4e4](https://github.com/bronz3beard/ai.tech-lead-stack/commit/f7ac4e4db54f2c182b2c59fe24b186504c7ec82b))
* **evals:** test the HR and PM prompts and measure the critic ([#374](https://github.com/bronz3beard/ai.tech-lead-stack/issues/374)) ([d202bbe](https://github.com/bronz3beard/ai.tech-lead-stack/commit/d202bbebed52a9f4739b6ab1778a26255f454724))
* **npm:** run eval-harness from an npm install ([#371](https://github.com/bronz3beard/ai.tech-lead-stack/issues/371)) ([6d50861](https://github.com/bronz3beard/ai.tech-lead-stack/commit/6d5086161f3be0e429749d1353fa21e63194cab3))
* **reflexion:** ask again after a bad answer and refuse an input that is too long ([#370](https://github.com/bronz3beard/ai.tech-lead-stack/issues/370)) ([fd782d5](https://github.com/bronz3beard/ai.tech-lead-stack/commit/fd782d57ac839d6dc91b116d4df06bf54a30d7a5))


### Fixed

* **eval-harness:** fix the last wrong answers and say why a file is no proof ([#382](https://github.com/bronz3beard/ai.tech-lead-stack/issues/382)) ([dc1b24d](https://github.com/bronz3beard/ai.tech-lead-stack/commit/dc1b24df5b605082dce6b864e51bd9dd47c199aa))
* **eval-harness:** give no tick for a check that need not run ([#379](https://github.com/bronz3beard/ai.tech-lead-stack/issues/379)) ([246ef58](https://github.com/bronz3beard/ai.tech-lead-stack/commit/246ef580ff9aa390231308078e9a9f44960bdefa))
* **eval-harness:** mark prompt checks unknown only with evidence ([#360](https://github.com/bronz3beard/ai.tech-lead-stack/issues/360)) ([ef0e8b3](https://github.com/bronz3beard/ai.tech-lead-stack/commit/ef0e8b3da03e7d369d280a345f412962f8608901))
* **eval-harness:** no tick for evals that take any answer ([#387](https://github.com/bronz3beard/ai.tech-lead-stack/issues/387)) ([f33343c](https://github.com/bronz3beard/ai.tech-lead-stack/commit/f33343ce64ad4aa9753cb3a60d11fc260f4dceab))
* faults and diagrams found by the documentation check ([#389](https://github.com/bronz3beard/ai.tech-lead-stack/issues/389)) ([5503706](https://github.com/bronz3beard/ai.tech-lead-stack/commit/55037067c43419f7999ea503cd555bc46cbde206))
* **guards:** check the project folder's guards and the toolbox's own skill graph ([#383](https://github.com/bronz3beard/ai.tech-lead-stack/issues/383)) ([8cd771a](https://github.com/bronz3beard/ai.tech-lead-stack/commit/8cd771abda8772e4b7f10494629b05d619b5a16b))
* **guards:** do not approve an agent's story, name the plan, and show warnings ([#386](https://github.com/bronz3beard/ai.tech-lead-stack/issues/386)) ([0b47145](https://github.com/bronz3beard/ai.tech-lead-stack/commit/0b471459cae0b90e0fccbf7191854a4e75cf5478))
* **mcp:** ask a person before an agent starts any deploy skill ([#369](https://github.com/bronz3beard/ai.tech-lead-stack/issues/369)) ([56b626e](https://github.com/bronz3beard/ai.tech-lead-stack/commit/56b626e02b6de32f1d5d9a8bfe9e0216b2a107b4))
* **mcp:** keep just-saved events in the outbox list ([#356](https://github.com/bronz3beard/ai.tech-lead-stack/issues/356)) ([3a253df](https://github.com/bronz3beard/ai.tech-lead-stack/commit/3a253dffadebf2bb3569331c79f08433f2957979))
* **mcp:** name skills instead of slash commands, and read the branch only from the editor's folder ([#384](https://github.com/bronz3beard/ai.tech-lead-stack/issues/384)) ([2311b20](https://github.com/bronz3beard/ai.tech-lead-stack/commit/2311b20efe6980af223b961ebbe12e056eb08351))
* **mcp:** stop cancelled work, report progress on long calls, and exit when the input closes ([#385](https://github.com/bronz3beard/ai.tech-lead-stack/issues/385)) ([17ea4ca](https://github.com/bronz3beard/ai.tech-lead-stack/commit/17ea4ca714bce66977f1cd7f0a441bd1e4b47058))
* **rtk-run:** run stack tools in the toolbox checkout ([#381](https://github.com/bronz3beard/ai.tech-lead-stack/issues/381)) ([ea3668a](https://github.com/bronz3beard/ai.tech-lead-stack/commit/ea3668ad825c0319def23517596d75ec59d5b0b7))
* **skills:** limit file-access bans to skill loading ([#359](https://github.com/bronz3beard/ai.tech-lead-stack/issues/359)) ([a725789](https://github.com/bronz3beard/ai.tech-lead-stack/commit/a725789b09b9ba558c66570215782fe134a44683))
* **skills:** validate the HR and PM prompts too ([#362](https://github.com/bronz3beard/ai.tech-lead-stack/issues/362)) ([94ca301](https://github.com/bronz3beard/ai.tech-lead-stack/commit/94ca30176ce0007deae98e360a7b69d251acfdef))
* **stack:** skip the .tmp folder ([#357](https://github.com/bronz3beard/ai.tech-lead-stack/issues/357)) ([fca93fb](https://github.com/bronz3beard/ai.tech-lead-stack/commit/fca93fb600d57e98320ed614f1902ef6eefc2121))


### Changed

* **eval-harness:** explain the report, the skill and the guide in plain words ([#380](https://github.com/bronz3beard/ai.tech-lead-stack/issues/380)) ([4855df8](https://github.com/bronz3beard/ai.tech-lead-stack/commit/4855df8e7b3b787db941cd0bdecfb46390b0d095))
* make every guide, skill text and diagram match the code ([#388](https://github.com/bronz3beard/ai.tech-lead-stack/issues/388)) ([09fb8e5](https://github.com/bronz3beard/ai.tech-lead-stack/commit/09fb8e5cc699f92c8557b41050f0902a41164ddc))

## [3.0.1](https://github.com/bronz3beard/ai.tech-lead-stack/compare/v3.0.0...v3.0.1) (2026-12-24)


### Fixed

* **metrics:** a usage event that cannot be sent waits on your computer and goes out later, one odd value no longer loses the whole event, and a slow metrics server no longer slows a skill down
* **metrics:** work in a folder without a `package.json`, or on the toolbox itself, is recorded under its repository's name
* **doctor:** says when your metrics server last stored an event, and how many are waiting
* Aristotle no longer gives reading links from memory ([#351](https://github.com/bronz3beard/ai.tech-lead-stack/issues/351)) ([d6aa33a](https://github.com/bronz3beard/ai.tech-lead-stack/commit/d6aa33aee692c23ab5a207bc5c735ebb7d35bbe9))
* init works per Claude Code profile and keeps shared commands ([#336](https://github.com/bronz3beard/ai.tech-lead-stack/issues/336)) ([479afcf](https://github.com/bronz3beard/ai.tech-lead-stack/commit/479afcfa1dd5a6e50cf0120510c83a1f674f3dda))


### Changed

* the README says what this repository holds, and skills no longer assume one kind of project
* setup assistant covers clones and profiles, clearer gateway guide, linked files ([#339](https://github.com/bronz3beard/ai.tech-lead-stack/issues/339)) ([ccc8be3](https://github.com/bronz3beard/ai.tech-lead-stack/commit/ccc8be3cdf99810bd6084a93763d1cf5e97bb092))
* toolbox docs and skills name the current file locations ([#335](https://github.com/bronz3beard/ai.tech-lead-stack/issues/335)) ([f9aca30](https://github.com/bronz3beard/ai.tech-lead-stack/commit/f9aca30009f4e8d92a87c166f72ac6db41781ef5))
* usage metrics go to a metrics server you name ([#341](https://github.com/bronz3beard/ai.tech-lead-stack/issues/341)) ([7d4083d](https://github.com/bronz3beard/ai.tech-lead-stack/commit/7d4083deaa604eb67b64efbbd3374f61d954ff33))

## [3.0.0](https://github.com/bronz3beard/ai.tech-lead-stack/compare/v2.6.0...v3.0.0) (2026-12-23)


### ⚠ BREAKING CHANGES

* spring clean SC-18c: knowledge items come from the knowledge-items package; Node 26 or later (SC-18c) ([#328](https://github.com/bronz3beard/ai.tech-lead-stack/issues/328))
* spring clean lane H: packs, and upgrades become Developer plus chosen packs (SC-12, SC-13, SC-15) ([#324](https://github.com/bronz3beard/ai.tech-lead-stack/issues/324))
* **mcp:** spring clean lane G: one loop tool, tiers reach the engine, shared core skills (SC-10, SC-7b-1b, SC-11) ([#323](https://github.com/bronz3beard/ai.tech-lead-stack/issues/323))
* **mcp:** spring clean lane J: get_skills is the one skill tool (SC-9) ([#322](https://github.com/bronz3beard/ai.tech-lead-stack/issues/322))
* spring clean lane F: skills load only through the server (SC-8d) ([#321](https://github.com/bronz3beard/ai.tech-lead-stack/issues/321))
* **cli:** spring clean lane D: user's repo, gateways decoupled, settings documented (SC-7a to SC-7d) ([#319](https://github.com/bronz3beard/ai.tech-lead-stack/issues/319))

### Added

* **chain:** discovery records, flow back, and the acceptance-test lock and guard (S6) ([#264](https://github.com/bronz3beard/ai.tech-lead-stack/issues/264)) ([10fe346](https://github.com/bronz3beard/ai.tech-lead-stack/commit/10fe346b33660b660f153de51d58289ac48198c1))
* **chain:** skills adopt the slice-set; typed graph and forward hand-offs (S4) ([#248](https://github.com/bronz3beard/ai.tech-lead-stack/issues/248)) ([b5714d7](https://github.com/bronz3beard/ai.tech-lead-stack/commit/b5714d71af8cae2560310f35c3cc2f47e7ded19f))
* **chain:** story template, story check and the slicer's completeness gate (S5) ([#261](https://github.com/bronz3beard/ai.tech-lead-stack/issues/261)) ([40fde8b](https://github.com/bronz3beard/ai.tech-lead-stack/commit/40fde8bf6a73a91a6606c7e3a6c43137b4beaa35))
* **cli:** spring clean lane D: user's repo, gateways decoupled, settings documented (SC-7a to SC-7d) ([#319](https://github.com/bronz3beard/ai.tech-lead-stack/issues/319)) ([cf9be1e](https://github.com/bronz3beard/ai.tech-lead-stack/commit/cf9be1e7ad0f3201814a702ac2fcde60c68c53cc))
* **control-ladder:** governed control ladder, validator, enforcer and activate/retire (L1–L2) ([#204](https://github.com/bronz3beard/ai.tech-lead-stack/issues/204)) ([65da60a](https://github.com/bronz3beard/ai.tech-lead-stack/commit/65da60af61a25b0b610fd6099be82af5fbaf9fb8))
* **eval-harness:** controls, sources, graph, scoring and report (E2) ([#215](https://github.com/bronz3beard/ai.tech-lead-stack/issues/215)) ([81e24d0](https://github.com/bronz3beard/ai.tech-lead-stack/commit/81e24d014e3d62ca2f3e65dcc49aab6800f187ef))
* **eval-harness:** inventory of AI touchpoints (E1) ([#213](https://github.com/bronz3beard/ai.tech-lead-stack/issues/213)) ([210bdca](https://github.com/bronz3beard/ai.tech-lead-stack/commit/210bdca0c8faf972807689971991bb103f3883e1))
* **eval-harness:** skill, guide and shared stack discovery for every skill (E3) ([#216](https://github.com/bronz3beard/ai.tech-lead-stack/issues/216)) ([bbb09c4](https://github.com/bronz3beard/ai.tech-lead-stack/commit/bbb09c450c3af89c3e357ec688a39ee9a4d45afe))
* **findings:** shared audit findings.json schema, validator and four emitting skills (P0) ([#209](https://github.com/bronz3beard/ai.tech-lead-stack/issues/209)) ([8981e01](https://github.com/bronz3beard/ai.tech-lead-stack/commit/8981e014dabd1d25c5498e4acd37f124440eb13d))
* **install:** init starts the clone it runs from; install.sh hands Claude Code to init (phase 2b-iii) ([#268](https://github.com/bronz3beard/ai.tech-lead-stack/issues/268)) ([50860cb](https://github.com/bronz3beard/ai.tech-lead-stack/commit/50860cbbec476882c121585f5c844a2ec432020d))
* **mcp:** spring clean lane G: one loop tool, tiers reach the engine, shared core skills (SC-10, SC-7b-1b, SC-11) ([#323](https://github.com/bronz3beard/ai.tech-lead-stack/issues/323)) ([c0bac04](https://github.com/bronz3beard/ai.tech-lead-stack/commit/c0bac04eeaa972bd1a754b66c14274fb2d796962))
* **mcp:** spring clean lane J: get_skills is the one skill tool (SC-9) ([#322](https://github.com/bronz3beard/ai.tech-lead-stack/issues/322)) ([6221f60](https://github.com/bronz3beard/ai.tech-lead-stack/commit/6221f60c0bd4e2294ce5e111fd068e1b38570e11))
* **metrics:** agents send usage events through the API (phase 2b-i) ([#263](https://github.com/bronz3beard/ai.tech-lead-stack/issues/263)) ([bd059ea](https://github.com/bronz3beard/ai.tech-lead-stack/commit/bd059eaffc592b56be99e9057c14df1cca438634))
* **metrics:** skills as MCP prompts, so a slash command is recorded as the user's (phase 2b-ii) ([#265](https://github.com/bronz3beard/ai.tech-lead-stack/issues/265)) ([602c396](https://github.com/bronz3beard/ai.tech-lead-stack/commit/602c3964fe65832c05a6895d02c2a17ff59ddc48))
* **reflexion:** any-vendor models for the local plan loop (SC-7b) ([#304](https://github.com/bronz3beard/ai.tech-lead-stack/issues/304)) ([2ccb5c7](https://github.com/bronz3beard/ai.tech-lead-stack/commit/2ccb5c7aae3cb9c191981ce7ad1cce0551400fb7))
* **reflexion:** slice-first check in the plan contract, rubric and defect library (S2) ([#235](https://github.com/bronz3beard/ai.tech-lead-stack/issues/235)) ([77eabf2](https://github.com/bronz3beard/ai.tech-lead-stack/commit/77eabf2eb6f7fd406d07af52f21540dcdec98460))
* **reflexion:** spending limits that hold over all sessions, and settings read from one place (SC-7b) ([#312](https://github.com/bronz3beard/ai.tech-lead-stack/issues/312)) ([d050810](https://github.com/bronz3beard/ai.tech-lead-stack/commit/d050810f2ca935e3efaa4f3dc780c1ff7f26b425))
* **retro:** retro-digest and the propose-only retro skill (R1–R2, R5–R7) ([#203](https://github.com/bronz3beard/ai.tech-lead-stack/issues/203)) ([6470104](https://github.com/bronz3beard/ai.tech-lead-stack/commit/6470104badb40925eb546729230b1efb728f81e9))
* **skills:** raise local model floors and add LOCAL_SKILL_CLASS_OVERRIDES ([#201](https://github.com/bronz3beard/ai.tech-lead-stack/issues/201)) ([29598f2](https://github.com/bronz3beard/ai.tech-lead-stack/commit/29598f291712ee71fdf51d9e9901c0909f6f5ec2))
* **skills:** test-first chain contract for planners, loops and dev-team (S1) ([#229](https://github.com/bronz3beard/ai.tech-lead-stack/issues/229)) ([69327a2](https://github.com/bronz3beard/ai.tech-lead-stack/commit/69327a2e68ad954e086846015fb6143a9948de2b))
* **slice:** slice-set template skill, check-slice and tracker adapter (S3) ([#237](https://github.com/bronz3beard/ai.tech-lead-stack/issues/237)) ([ff8b493](https://github.com/bronz3beard/ai.tech-lead-stack/commit/ff8b4939bdb0750d3a1c09bd9c4d55f5e714bcf9))
* spring clean lane E: install links and local usage log (SC-8c, SC-16) ([#320](https://github.com/bronz3beard/ai.tech-lead-stack/issues/320)) ([6b9e8fe](https://github.com/bronz3beard/ai.tech-lead-stack/commit/6b9e8fe0d7639559109ba90967bab5f0955ce757))
* spring clean lane F: skills load only through the server (SC-8d) ([#321](https://github.com/bronz3beard/ai.tech-lead-stack/issues/321)) ([103622d](https://github.com/bronz3beard/ai.tech-lead-stack/commit/103622da3ab3d6a3a87111a07aaa7b83befbaf89))
* spring clean lane H: packs, and upgrades become Developer plus chosen packs (SC-12, SC-13, SC-15) ([#324](https://github.com/bronz3beard/ai.tech-lead-stack/issues/324)) ([0434eb3](https://github.com/bronz3beard/ai.tech-lead-stack/commit/0434eb333490fe2b7a511f134c6dc3d17ba70b62))
* spring clean lane I: every menu command says what it is, &lt;category&gt; · &lt;summary&gt; (SC-14) ([#325](https://github.com/bronz3beard/ai.tech-lead-stack/issues/325)) ([76143d2](https://github.com/bronz3beard/ai.tech-lead-stack/commit/76143d232dd88334219ee92a1b6ae1c7f2d88bf3))
* spring clean lane K: one knowledge-item store for every editor and model, KI_HOME (SC-18a) ([#326](https://github.com/bronz3beard/ai.tech-lead-stack/issues/326)) ([6e38f97](https://github.com/bronz3beard/ai.tech-lead-stack/commit/6e38f97d155d8ce5090c1b449405f910bc63d926))
* spring clean SC-18c: knowledge items come from the knowledge-items package; Node 26 or later (SC-18c) ([#328](https://github.com/bronz3beard/ai.tech-lead-stack/issues/328)) ([87de1c1](https://github.com/bronz3beard/ai.tech-lead-stack/commit/87de1c1e269bbaed374eb8e2159b920e8fe9a9c9))


### Fixed

* **core:** build the code index on demand so repo_map and code_search work without .tls-index; confine read_region and apply_patch to the project ([#311](https://github.com/bronz3beard/ai.tech-lead-stack/issues/311)) ([c35d9a3](https://github.com/bronz3beard/ai.tech-lead-stack/commit/c35d9a38220346ed3b0a9b5b84b4ff6d1d6908d1))
* **design-review:** skills give their results in chat or a markdown file ([#292](https://github.com/bronz3beard/ai.tech-lead-stack/issues/292)) ([c492411](https://github.com/bronz3beard/ai.tech-lead-stack/commit/c49241145c4faf6e8e44969571480208fa464709))
* **hooks:** an MCP call without actorType counts as an agent ([#240](https://github.com/bronz3beard/ai.tech-lead-stack/issues/240)) ([7081e4c](https://github.com/bronz3beard/ai.tech-lead-stack/commit/7081e4cfa771b653f5f96cce649e0c56bc871af1))
* **hooks:** no approval gate in the editor; an agent's own start asks you ([#253](https://github.com/bronz3beard/ai.tech-lead-stack/issues/253)) ([#288](https://github.com/bronz3beard/ai.tech-lead-stack/issues/288)) ([6837f83](https://github.com/bronz3beard/ai.tech-lead-stack/commit/6837f83a8db82e5ee7177b246b9d2be0e9fca9ea))
* **install,mcp:** configs stay private; the branch comes from the agent's folder ([#269](https://github.com/bronz3beard/ai.tech-lead-stack/issues/269), [#258](https://github.com/bronz3beard/ai.tech-lead-stack/issues/258)) ([#283](https://github.com/bronz3beard/ai.tech-lead-stack/issues/283)) ([95267e4](https://github.com/bronz3beard/ai.tech-lead-stack/commit/95267e414ee8e5e988e7c0e13381966f285cb130))
* installer stops on a missing folder; rtk-run handles skill entries ([#245](https://github.com/bronz3beard/ai.tech-lead-stack/issues/245), [#244](https://github.com/bronz3beard/ai.tech-lead-stack/issues/244)) ([d8bf9b8](https://github.com/bronz3beard/ai.tech-lead-stack/commit/d8bf9b8c1597373c4398fe18eab104682b2c0a52))
* installer stops on a missing folder; rtk-run handles skill entries ([#291](https://github.com/bronz3beard/ai.tech-lead-stack/issues/291)) ([d8bf9b8](https://github.com/bronz3beard/ai.tech-lead-stack/commit/d8bf9b8c1597373c4398fe18eab104682b2c0a52))
* **install:** restore ./.ai/rtk-run for every installer path ([#218](https://github.com/bronz3beard/ai.tech-lead-stack/issues/218)) ([523e411](https://github.com/bronz3beard/ai.tech-lead-stack/commit/523e411bd88531bf8474371ae75d169967802703))
* **mcp:** the toolbox never reads the database ([#252](https://github.com/bronz3beard/ai.tech-lead-stack/issues/252)) ([#280](https://github.com/bronz3beard/ai.tech-lead-stack/issues/280)) ([9f78866](https://github.com/bronz3beard/ai.tech-lead-stack/commit/9f78866cdcc7287bb823b1be660da8d65937b22f))
* **metrics:** forged telemetry args are refused ([#247](https://github.com/bronz3beard/ai.tech-lead-stack/issues/247)) ([cdf0146](https://github.com/bronz3beard/ai.tech-lead-stack/commit/cdf0146a9e60cb163caba28e2b5f816e964389f7))
* **metrics:** reflexion runs keep their project ([#277](https://github.com/bronz3beard/ai.tech-lead-stack/issues/277), [#254](https://github.com/bronz3beard/ai.tech-lead-stack/issues/254), [#257](https://github.com/bronz3beard/ai.tech-lead-stack/issues/257)) ([#285](https://github.com/bronz3beard/ai.tech-lead-stack/issues/285)) ([cc65092](https://github.com/bronz3beard/ai.tech-lead-stack/commit/cc65092c5b54905d2f3ee7021bf512bb9fa29e87))
* **reflexion:** the plan contract accepts verification commands from other runners ([#260](https://github.com/bronz3beard/ai.tech-lead-stack/issues/260)) ([ea5f38a](https://github.com/bronz3beard/ai.tech-lead-stack/commit/ea5f38aee5cb2318c539f141376707d13a59573d))
* **reflexion:** the test-after-code defect case accepts a fix in the rubric's own words ([#266](https://github.com/bronz3beard/ai.tech-lead-stack/issues/266)) ([379f99f](https://github.com/bronz3beard/ai.tech-lead-stack/commit/379f99ff2af7d9e184b23aea077050c15cb21ee4))
* **release:** packaging skips text that only looks like an import ([464880d](https://github.com/bronz3beard/ai.tech-lead-stack/commit/464880d6b0f773327748888e6e4177b38a00d150))
* **release:** the npm packaging step no longer stops on a doctor message ([#282](https://github.com/bronz3beard/ai.tech-lead-stack/issues/282)) ([464880d](https://github.com/bronz3beard/ai.tech-lead-stack/commit/464880d6b0f773327748888e6e4177b38a00d150))
* **scripts:** autoeval-check reads only the branch's files and fails on failing tests ([#239](https://github.com/bronz3beard/ai.tech-lead-stack/issues/239)) ([77cf6c5](https://github.com/bronz3beard/ai.tech-lead-stack/commit/77cf6c5ec5ef5f7236038e2caea38501addf488c))
* **scripts:** run scripts started through a symlink ([#234](https://github.com/bronz3beard/ai.tech-lead-stack/issues/234)) ([f35cf8b](https://github.com/bronz3beard/ai.tech-lead-stack/commit/f35cf8b3e6f32547ed8ca0170c541862486f6e20))
* the skill-loading eval checks the skill's real name and the server's refusals ([#329](https://github.com/bronz3beard/ai.tech-lead-stack/issues/329)) ([7d59355](https://github.com/bronz3beard/ai.tech-lead-stack/commit/7d59355f621325ae22ecbbe815e7412b96153b0a))
* the skill-loading eval lets claude -p call get_skills, lures with a real skill file, and takes an honest give-up ([#330](https://github.com/bronz3beard/ai.tech-lead-stack/issues/330)) ([589c85d](https://github.com/bronz3beard/ai.tech-lead-stack/commit/589c85dad1b38212779b97a3d7d6dffb13ea37e2))
* tls uses knowledge-items 1.2.1, so an item Antigravity only opened is not a conflict; first skill-loading eval results ([#331](https://github.com/bronz3beard/ai.tech-lead-stack/issues/331)) ([5917143](https://github.com/bronz3beard/ai.tech-lead-stack/commit/59171435a1b18e49abab432d3759a8b3567ce57c))
* **ui-spec:** drop the settings read, dev notify and their scopes ([#294](https://github.com/bronz3beard/ai.tech-lead-stack/issues/294)) ([9aaa856](https://github.com/bronz3beard/ai.tech-lead-stack/commit/9aaa85603a258aa67d16cb38655cc2c861316cdc))


### Changed

* **defect-library:** fix two paths to prompts.ts in the README ([#246](https://github.com/bronz3beard/ai.tech-lead-stack/issues/246)) ([007d928](https://github.com/bronz3beard/ai.tech-lead-stack/commit/007d92859c7539bd0c82c1ab319c585e92829d0b))
* **dev-team:** approved-plan reuse, codex stdin note, prettier on docs ([#214](https://github.com/bronz3beard/ai.tech-lead-stack/issues/214)) ([6f2fb44](https://github.com/bronz3beard/ai.tech-lead-stack/commit/6f2fb44fa591e9212ca7a2e53f35842ba9ec407b))
* **editors:** link Cline and Continue setup to Local harnesses ([#227](https://github.com/bronz3beard/ai.tech-lead-stack/issues/227)) ([1d47217](https://github.com/bronz3beard/ai.tech-lead-stack/commit/1d4721797188641c132c92f0cf35e57938cd8279))
* **eval-harness:** first run on this repo, with measured local-model passes (E5) ([#219](https://github.com/bronz3beard/ai.tech-lead-stack/issues/219)) ([9a84adb](https://github.com/bronz3beard/ai.tech-lead-stack/commit/9a84adb0a483f0e31f436995cb45a42a5d5d03f2))
* **hooks:** state what each guard covers (slice B) ([#226](https://github.com/bronz3beard/ai.tech-lead-stack/issues/226)) ([8e4ed4f](https://github.com/bronz3beard/ai.tech-lead-stack/commit/8e4ed4ff233e40abf5e07c5f089dd2b1f4851c53))
* **hooks:** state where actorTypeNot is checked ([#236](https://github.com/bronz3beard/ai.tech-lead-stack/issues/236)) ([036a7ea](https://github.com/bronz3beard/ai.tech-lead-stack/commit/036a7ea3a0d25be0eefe2d412668e20c9df6305e))
* **local-model-fit:** add Local harnesses section ([#220](https://github.com/bronz3beard/ai.tech-lead-stack/issues/220)) ([1f11d5f](https://github.com/bronz3beard/ai.tech-lead-stack/commit/1f11d5f9da6606b0b06c781a2dbf2eb95883d4b8))
* **local-model-fit:** add Local harnesses section (Cline, Continue, Ollama context, no-MCP fallback) ([1f11d5f](https://github.com/bronz3beard/ai.tech-lead-stack/commit/1f11d5f9da6606b0b06c781a2dbf2eb95883d4b8))
* spring clean SC-17: the READMEs and guides describe the toolbox as it is now (SC-17) ([#327](https://github.com/bronz3beard/ai.tech-lead-stack/issues/327)) ([06b209c](https://github.com/bronz3beard/ai.tech-lead-stack/commit/06b209c73bc106bea462c23bfc01d37ea196e033))

## [2.6.0](https://github.com/bronz3beard/ai.tech-lead-stack/compare/v2.5.0...v2.6.0) (2026-12-09)


### Added

* **skills:** add a Prove-It TDD gate to regression-bug-fix ([a1e684a](https://github.com/bronz3beard/ai.tech-lead-stack/commit/a1e684addc5a1c2ecb5bc1c697d5fc46023a71c9))
* strict skill frontmatter contract and required Merging section ([#195](https://github.com/bronz3beard/ai.tech-lead-stack/issues/195)) ([fde01ac](https://github.com/bronz3beard/ai.tech-lead-stack/commit/fde01acf6ae37aabb340523d8cd1f4185ae1898b))


## [2.5.0](https://github.com/bronz3beard/ai.tech-lead-stack/compare/v2.4.0...v2.5.0) (2026-12-04)


### Added

* **aristotle:** maieutic engine skill, evals and reply checks ([#179](https://github.com/bronz3beard/ai.tech-lead-stack/issues/179)) ([4fe6718](https://github.com/bronz3beard/ai.tech-lead-stack/commit/4fe6718084a3d7722e7c2ab2b336c2cf16985d45))

## [2.4.0](https://github.com/bronz3beard/ai.tech-lead-stack/compare/v2.3.0...v2.4.0) (2026-12-02)


### Added

* **continuity:** handover and resume skills ([#178](https://github.com/bronz3beard/ai.tech-lead-stack/issues/178)) ([a93392a](https://github.com/bronz3beard/ai.tech-lead-stack/commit/a93392afaf36b4a2e4d652214dec22a1c73c4ca7))


### Fixed

* **hooks:** match generated graph nodes by name and require a real KI status ([#176](https://github.com/bronz3beard/ai.tech-lead-stack/issues/176)) ([cb3f5a6](https://github.com/bronz3beard/ai.tech-lead-stack/commit/cb3f5a6e748a5b8dc4af0aba12a0fbd7b37344b9))

## [2.3.0](https://github.com/bronz3beard/ai.tech-lead-stack/compare/v2.2.0...v2.3.0) (2026-10-14)


### Added

* **vertical-slice:** size slices from the repo's own history ([#155](https://github.com/bronz3beard/ai.tech-lead-stack/issues/155)) ([b2509f4](https://github.com/bronz3beard/ai.tech-lead-stack/commit/b2509f4196c7656de8219a3ad032bedffc4a0473))

## [2.2.0](https://github.com/bronz3beard/ai.tech-lead-stack/compare/v2.1.0...v2.2.0) (2026-10-10)


### Added

* **install:** keep /tls: commands and editor files current automatically at MCP server start ([a05d44a](https://github.com/bronz3beard/ai.tech-lead-stack/commit/a05d44af8789cf2e1c8998f6a59c6e1e6b08bd1e))


### Fixed

* **doctor:** point init, doctor and uninstall commands at [@latest](https://github.com/latest) instead of [@1](https://github.com/1) ([a05d44a](https://github.com/bronz3beard/ai.tech-lead-stack/commit/a05d44af8789cf2e1c8998f6a59c6e1e6b08bd1e))
* **mcp-server:** advertise the real package version instead of a hard-coded 2.0.0 ([a05d44a](https://github.com/bronz3beard/ai.tech-lead-stack/commit/a05d44af8789cf2e1c8998f6a59c6e1e6b08bd1e))

## [2.1.0](https://github.com/bronz3beard/ai.tech-lead-stack/compare/v2.0.0...v2.1.0) (2026-10-08)


### Added

* add no-AI analyse skill ([1870010](https://github.com/bronz3beard/ai.tech-lead-stack/commit/1870010f6f9fefaae0da2b30ba69fa5f332f22dc))

## [2.0.0](https://github.com/bronz3beard/ai.tech-lead-stack/compare/v1.2.2...v2.0.0) (2026-10-08)


### ⚠ BREAKING CHANGES

* **telemetry:** the Langfuse integration is removed. TLS_LANGFUSE_PUBLIC_KEY, TLS_LANGFUSE_SECRET_KEY and TLS_LANGFUSE_BASE_URL are no longer read, traces are no longer sent to Langfuse, and GET /api/admin/sync is gone. telemetryService.recordEvent now requires a `kind`.

### Added

* **telemetry:** honest AI-usage metrics ([#148](https://github.com/bronz3beard/ai.tech-lead-stack/issues/148)) ([2d7bcfe](https://github.com/bronz3beard/ai.tech-lead-stack/commit/2d7bcfeec0184512090f243460acfe8a95573567))

## [1.2.2](https://github.com/bronz3beard/ai.tech-lead-stack/compare/v1.2.1...v1.2.2) (2026-10-05)


### Fixed

* **deps:** update dotenv 18 and pending Dependabot bumps ([#146](https://github.com/bronz3beard/ai.tech-lead-stack/issues/146)) ([2a7a180](https://github.com/bronz3beard/ai.tech-lead-stack/commit/2a7a180a81ecbe8b86256afeef1535ede193acef))

## [1.2.1](https://github.com/bronz3beard/ai.tech-lead-stack/compare/v1.2.0...v1.2.1) (2026-10-05)


### Fixed

* **ai:** replace retired and invalid model ids and repair eval calibration ([#136](https://github.com/bronz3beard/ai.tech-lead-stack/issues/136)) ([d97b5cc](https://github.com/bronz3beard/ai.tech-lead-stack/commit/d97b5cc6fe291b93d9b69b34269315333a40cbcd))
* **deps:** upgrade to AI SDK v7 and current Claude/OpenAI models ([#138](https://github.com/bronz3beard/ai.tech-lead-stack/issues/138)) ([e35419f](https://github.com/bronz3beard/ai.tech-lead-stack/commit/e35419f645fc0c1aa6563bf763f3eacb2195a959))

## [1.2.0](https://github.com/bronz3beard/ai.tech-lead-stack/compare/v1.1.1...v1.2.0) (2026-10-03)


### Added

* **skills:** add show-it visual explainer skill ([4add021](https://github.com/bronz3beard/ai.tech-lead-stack/commit/4add021e7098bf71cef26093fbf115c9a2445985))
* **skills:** add show-it-deep interactive diagrams via archify, with an install guard ([4add021](https://github.com/bronz3beard/ai.tech-lead-stack/commit/4add021e7098bf71cef26093fbf115c9a2445985))


### Changed

* visual explanations guide and AI setup prompt facts ([4add021](https://github.com/bronz3beard/ai.tech-lead-stack/commit/4add021e7098bf71cef26093fbf115c9a2445985))

## [1.1.1](https://github.com/bronz3beard/ai.tech-lead-stack/compare/v1.1.0...v1.1.1) (2026-10-03)


### Fixed

* **mcp:** append the [GRAPH] footer in get_skill by matching graph nodes on name ([ad203ea](https://github.com/bronz3beard/ai.tech-lead-stack/commit/ad203ea53cdaf2ca133676d5851d80c990377e5f))
* **mcp:** print skill names in plan_pipeline instead of undefined ([ad203ea](https://github.com/bronz3beard/ai.tech-lead-stack/commit/ad203ea53cdaf2ca133676d5851d80c990377e5f))
* **skills:** set planning-expert minModelClass to large per ADR 0003 ([ad203ea](https://github.com/bronz3beard/ai.tech-lead-stack/commit/ad203ea53cdaf2ca133676d5851d80c990377e5f))


### Changed

* **skills:** drop the originalRows step from skill-readiness ([ad203ea](https://github.com/bronz3beard/ai.tech-lead-stack/commit/ad203ea53cdaf2ca133676d5851d80c990377e5f))

## [1.1.0](https://github.com/bronz3beard/ai.tech-lead-stack/compare/v1.0.3...v1.1.0) (2026-09-27)


### Added

* **cli:** `doctor` checks Node.js, the settings file, which features are on, usage metrics, how each editor reaches the toolbox and RTK, with `--json` for AI assistants ([bfa0928](https://github.com/bronz3beard/ai.tech-lead-stack/commit/bfa0928d460cfa946b9d12ba19d9149d48587faf))
* **cli:** `init` installs Claude Code's /tls:* commands, Cursor skills, Continue prompts, the project's workflow files and RTK (a pinned, hash-checked release), and creates the settings file ~/.tech-lead-stack/.env ([bfa0928](https://github.com/bronz3beard/ai.tech-lead-stack/commit/bfa0928d460cfa946b9d12ba19d9149d48587faf))
* **cli:** `npx -y tech-lead-stack@1 init` connects the toolbox to every editor on the computer (Claude Code, Claude Desktop, Cursor, Continue, Cline, Gemini), putting it behind a gateway such as slm-gate when one is present, and never replaces an existing connection ([bfa0928](https://github.com/bronz3beard/ai.tech-lead-stack/commit/bfa0928d460cfa946b9d12ba19d9149d48587faf))
* **cli:** `uninstall` removes what init added and keeps the settings file, RTK, clone setups and any file you edited ([bfa0928](https://github.com/bronz3beard/ai.tech-lead-stack/commit/bfa0928d460cfa946b9d12ba19d9149d48587faf))
* **config:** one settings file, ~/.tech-lead-stack/.env, is read by every editor's MCP server ([bfa0928](https://github.com/bronz3beard/ai.tech-lead-stack/commit/bfa0928d460cfa946b9d12ba19d9149d48587faf))
* **docs:** AI setup prompt (docs/agent-setup.md) that checks your computer, interviews you, sets everything up and answers questions, checked in CI against the code ([bfa0928](https://github.com/bronz3beard/ai.tech-lead-stack/commit/bfa0928d460cfa946b9d12ba19d9149d48587faf))


### Fixed

* **cleanup:** `cleanup.sh --global` keeps a gateway such as slm-gate and removes only its link to the checkout, instead of deleting the gateway ([bfa0928](https://github.com/bronz3beard/ai.tech-lead-stack/commit/bfa0928d460cfa946b9d12ba19d9149d48587faf))
* **continue:** the Continue MCP entry is written as the list Continue reads; entries older installs wrote as a map are converted ([bfa0928](https://github.com/bronz3beard/ai.tech-lead-stack/commit/bfa0928d460cfa946b9d12ba19d9149d48587faf))
* **docs:** the README's slm-gate link ([bfa0928](https://github.com/bronz3beard/ai.tech-lead-stack/commit/bfa0928d460cfa946b9d12ba19d9149d48587faf))
* **telemetry:** the MCP server never reads the .env of the project it is started in ([bfa0928](https://github.com/bronz3beard/ai.tech-lead-stack/commit/bfa0928d460cfa946b9d12ba19d9149d48587faf))


### Changed

* .env.example lists every setting the code reads; the tiers guide covers all four tiers; the repository URL is github.com/bronz3beard/ai.tech-lead-stack everywhere ([bfa0928](https://github.com/bronz3beard/ai.tech-lead-stack/commit/bfa0928d460cfa946b9d12ba19d9149d48587faf))
* guide for moving from a downloaded folder to npm, with an optional step to keep your old settings (docs/switch-to-npm.md) ([bfa0928](https://github.com/bronz3beard/ai.tech-lead-stack/commit/bfa0928d460cfa946b9d12ba19d9149d48587faf))
* **install:** install.sh and init share the slash-command generator, the editor list, the Continue config writer and the RTK pin ([bfa0928](https://github.com/bronz3beard/ai.tech-lead-stack/commit/bfa0928d460cfa946b9d12ba19d9149d48587faf))
* **release:** releases are automated with release-please; `pnpm release:prepare` and `pnpm release:tag` are gone ([bfa0928](https://github.com/bronz3beard/ai.tech-lead-stack/commit/bfa0928d460cfa946b9d12ba19d9149d48587faf))

## [1.0.3] - 2026-09-26

### Changed

- New npm versions are now staged by the Release workflow and go live only when
  the maintainer approves them on npm with 2FA (npm staged publishing). CI can
  no longer make a version live on its own. See `docs/releasing.md`.

### Fixed

- 1.0.2 was released on GitHub but never reached npm, because npm refused the
  direct publish. This release delivers the same changes to npm.

## [1.0.2] - 2026-09-26

### Changed

- The npm package is now published only by the Release workflow, through npm
  trusted publishing. No npm token exists, and every version carries an npm
  provenance statement linking it to the GitHub Actions run that built it.
  (#120)
- Dependency updates: zod 4.6 and other minor and patch updates (#119);
  lint-staged 17 for development (#110); playwright 1.63
  and python-dotenv 1.2.3 for the optional Python tooling (#103, #104).

### Security

- requests 2.34.2 for the optional Python tooling, which includes the fixes for
  CVE-2024-35195 and CVE-2024-47081. (#105)

## [1.0.1] - 2026-09-26

### ⚠️ Breaking — Langfuse credentials are renamed

The stack now reads its Langfuse credentials from `TLS_`-prefixed variables
only:

| Before                | After                     |
| --------------------- | ------------------------- |
| `LANGFUSE_PUBLIC_KEY` | `TLS_LANGFUSE_PUBLIC_KEY` |
| `LANGFUSE_SECRET_KEY` | `TLS_LANGFUSE_SECRET_KEY` |
| `LANGFUSE_BASE_URL`   | `TLS_LANGFUSE_BASE_URL`   |

This applies to the MCP server and `scripts/migrate-analytics.ts`.

**Why.** When a gateway such as slm-gate spawns this stack, it passes its own
environment down, and dotenv never overrides a variable that is already set.
With the generic names, the stack picked up the gateway's keys and wrote every
skill run into the gateway's Langfuse project, next to the gateway's own trace
for the same run. That doubled the gateway project's trace count and diluted
every average with records that had no scores or session.

**What happens if you do not rename.** Nothing is sent to Langfuse. The old names are deliberately not read as a fallback,
because that fallback is exactly how the gateway's keys leaked in.

**To migrate:**

1. Rename the three variables in `.env` (see `.env.example`).
2. Rebuild the MCP server (`npm run mcp:build`) and restart every MCP client, or
   the gateway that spawns the stack.

A gateway's own `LANGFUSE_*` variables are unaffected. It keeps writing to its
own project.

### Added

- Versioned releases. Pushing a version tag publishes a GitHub Release with
  these notes, a source archive, an SBOM and a signed build-provenance
  attestation. See `docs/releasing.md`.
- The MCP server is published to npm as `tech-lead-stack`, with the skills and
  workflows bundled, so an MCP client can run it with `npx -y tech-lead-stack`
  without cloning this repository. It runs without a database.
- `SUPPORT.md`, a rewritten `CONTRIBUTING.md` (including how to report a bug),
  and a fuller `SECURITY.md` describing what happens after a vulnerability
  report.

### Changed

- Every trace and generation the stack sends to Langfuse now carries environment
  `tls` and the tag `source:tls`, so a project shared with another emitter can
  tell the records apart. Trace names are unchanged (`skill:<name>`).
