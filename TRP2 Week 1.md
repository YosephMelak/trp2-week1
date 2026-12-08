# TRP2 Week 1: The Routed Harness

### Build a Pi plugin that routes each call and sub-task to a model and reasoning effort, and prove on held-out SWE-rebench tasks what it saves and what it costs.

**Overview** In Week 1 you build a routing system for the Pi coding agent: a Pi plugin that decides, call by call and sub-task by sub-task, which model and how much reasoning effort does the next piece of work. You then prove, on tasks you have never seen, what it saves in money and time, what it costs in accuracy, and that the engineer using it can tell what it did and why.

**The problem**

Copperline is a payments company in Toronto with 220 engineers. Its engineers run coding agents on most of their work, and the internal tooling team has standardised on Pi because it is small enough to read end to end. Every session today runs on one frontier model at its default effort. Copperline's VP of Engineering sent this to the tooling team:

> Our agent bill doubled in two quarters. Every vendor tells me their router halves it with no loss of quality, and none of them will show me how it decides. My engineers already distrust tools that switch models behind their backs. I want a router we can read and switch off, that tells an engineer what it did, and that proves on our kind of work what it saves and what it costs us in failed tasks. If the honest answer is that routing doesn't pay for us, I want that answer.

Three things make this harder than it sounds.

- *A switch is not free.* Agents resend the whole conversation on every call, and providers bill a cached prefix at a small fraction of the normal input price. A new model cannot read the old model's cache, so switching on a long, warm session can make the next call several times more expensive than staying.
- *The task changes under you.* A request that looks trivial can turn into a long debugging loop; a request that looks hard can need one lookup. A decision made once, from the first message, is often wrong by turn 20.
- *Cheaper is easy to show and worse is hard to see.* A drop of a few points in pass rate hides inside run-to-run noise unless the comparison is designed to find it.

**Two kinds of routing**

*Model routing* chooses which model, and which reasoning effort, handles a piece of work inside one harness. The harness's tools, loop, context handling and permissions stay the same. It can decide once per session, before each LLM call, or for each sub-task handed to a fresh context.

*Harness routing* chooses which whole harness runs a task: Pi, Claude Code, Codex CLI, opencode or another. Harnesses differ in their tools, their prompts, how much context they send and how they manage it. The HarnessTax study (HarnessTax 2026) ran seven models in Claude Code, Codex CLI and Pi and found the same model costing up to five times more in one harness than another at similar success, with Claude Code's starting context more than ten times Pi's. T3 Code, Pane and Conductor run many harnesses side by side, but the user still picks which one gets each task (T3 Code; RunPane).

This week you build a model router inside Pi. You do not build a harness router.

**What already exists**

| *Tool* | *Where and when it decides* | *Prices the cache?* | *What it leaves open* |
| ----- | ----- | ----- | ----- |
| pi-jev-router (Pi package, MIT) | In Pi, once per session, using Jev | Avoids the question by never switching | Never adapts as the task changes; no evaluation (pi-jev-router) |
| LangChain Open SWE router | Once per thread, from the first message | No; mid-thread and sub-agent routing listed as future work | Its quality test could not detect a small drop (LangChain router) |
| LiteLLM Auto Router, Plano, Requesty | At a gateway, per request, with session pinning | Partly, by pinning | Sees the request, not test results or tool failures (LiteLLM Auto Router) |
| RouteLLM | Per prompt, strong or weak model | No | Built for single prompts, not agent sessions |
| OpenRouter Auto Code, Not Diamond Code, Factory Router | Per turn, inside or beside the agent | Yes | Closed; their results are reported by the vendors (Auto routers; Routing in the harness 2026) |
| T3 Code, Pane, Conductor | Which harness, chosen by the user | Not applicable | No automatic choice and no evaluation |

As of 5 December 2026 we found nothing open that runs inside Pi, prices each switch against the warm cache, keeps the routing policy separate from the component that suggests a model, routes below the session level, explains itself to the engineer and shows its savings on held-out tasks. That combination is what you build. If you find anything released since, cite it.

**Rules and tools**

- *Use agents to build it.* Any harness or model may write your code. What is graded is the plugin, the evaluation and your claims about them. A claim your agent wrote and you did not check is still your claim.
- *Run Pi in a container.* Pi has no permission prompts by design, and plugins run with full access to the machine. Never run it where your own keys or credentials sit.
- *Existing code.* You may read and fork pi-jev-router and other open routers. Credit them in the README, mark exactly which parts are yours, and review any third-party package before installing it.
- *If Jev is unavailable to you,* use another hosted decision model or a second engine of your own, and say so. This is not penalised.

**Requirements**

Your plugin must meet every requirement below. Each one is checked.

1. *Policy is separate from the decision engine.* A decision engine suggests a model and effort, with a confidence. A policy decides, using rules a non-engineer at Copperline can read in one file: which models are allowed, a cost ceiling per task, a latency target, minimum tiers for sensitive work (for example, changes under `payments/` or `auth/`), when to step up, when to step down, and when not to switch at all. The engine's answer is advice. Nothing in the task text can push the policy below a floor.
2. *At least two engines, swappable without touching the policy.* One may call a hosted decision model such as Jev. At least one must use no LLM at all: rules, features of the session, or a small trained model.
3. *Every switch is priced before it happens.* Before changing model, estimate the cost of the next call if you stay and if you switch, from the current prefix size, whether the cache is still warm (time since the last call against the provider's cache lifetime) and the provider's prices, including the premium for writing a new cache. Log the estimate. After the call, log the cached and uncached token counts the provider actually reported, so the estimate can be checked.
4. *At least two levels of routing.* Between LLM calls within a session, and for sub-tasks handed to a fresh context with a written spec instead of the full history. Pi has no built-in sub-agents; its extension examples include one you may start from. For each level, state what context the work receives and what it costs.
5. *Context integrity.* Know what a switch loses: Pi drops another model's thinking blocks after a switch, and providers differ in how they format tools and reasoning. Know what Pi's own compaction does, and treat a compaction as the cache reset it is. Your plugin assembles context only where it must (a sub-task's spec) and leaves Pi's context management alone elsewhere.
6. *Signals from the run itself.* Use at least two signals from the session, such as a failed command, failing tests, the same region edited repeatedly, or turns without progress, to step up. Have an explicit rule for stepping back down.
7. *The engineer can see and stop it.* A short record for every decision; a `/route` command that explains the latest decisions in plain words; a receipt at the end of each task with the model mix, cost, cache hit rate and the estimated cost of staying pinned to configuration A's model, labelled as an estimate; and one command that switches routing off and returns Pi to a single pinned model.
8. *Traces.* Every decision is written as one JSONL record: the engine's inputs and output, the policy rule that fired, the stay and switch estimates, the actual usage, and the task's outcome. A policy change can then be checked against past runs.
9. *Pinned and tested platform.* Name the Pi version you build on (the package is now `@earendil-works/pi-coding-agent`). Find out whether a model change made during an agent run takes effect at the next LLM call, and record how you tested it. Name the Harbor version and the agent adapter you run Pi through, and show in a trace that your plugin was loaded in a Harbor run.

**Questions to think through**

These are not extra requirements. They are where routers tend to go wrong.

- *When does a switch pay?* Take a session with a 60,000-token prefix on a frontier model. At one frontier provider's published rates on 5 December 2026 (Prompt caching prices A), a cache read costs 0.05 of the base input price and a cache write costs 1.25. Staying costs 60,000 × 0.05 = 3,000 token-equivalents at the frontier price. Switching to a model at one fifth of that price costs 60,000 × 1.25 ÷ 5 = 15,000. The switch makes this call five times dearer and pays back only over the calls that follow. Now ask when the cache is already cold: after an idle gap longer than the cache lifetime, after a compaction, at the start of a sub-task. Those are the cheap moments to switch. Check the current price sheets (Prompt caching prices A; Prompt caching prices B); these ratios change and differ by provider.
- *Is changing effort cheaper than changing model?* At least one commercial router prefers changing effort, because a model switch rebuilds the cache (Auto routers). Does changing reasoning effort keep the cache with your providers? Find out from their documentation and from your logs.
- *Who assembles the context?* Pi builds the system prompt, the tool list and the history. `before_provider_request` lets a plugin rewrite the outgoing request (Pi extensions), and every byte you change near the front of it is a cache miss. A sub-task is the one place where assembling context is your job. What does the spec need so the child does not have to rediscover what the parent knew?
- *Can text in the task move your router?* An independent test, reported in a vendor's blog, moved Jev's choice with one injected sentence on 73.5% of tickets (Jev injection report 2026). If the engine's answer can raise a tier but never push it below a floor, what does an attacker still gain?
- *Are you measuring routing or labels?* Agreement with a set of difficulty labels is not task success. In TwinRouterBench (TwinRouterBench 2026), a router that asked a frontier model to judge each step failed all 40 SWE-bench trajectories, while a logistic regression on session features matched the frontier model at under half the cost. In Scrouting (Scrouting 2026), removing the router entirely did as well as keeping it. Start from the assumption that routing adds nothing, and let the data move you.
- *What is your baseline doing for you?* Savings against the most expensive model at its highest effort are easy to show. Savings against what the client actually runs are the ones that count.
- *Where does this sit in the agentic delivery loop?* TRP2's loop runs Specify, Constrain, Generate, Verify, Record and Learn, and rates trust in a change as code confidence = Intent × Guiderails × Verification × Evidence, where a zero in any one term makes the whole zero (Shaukat 2026; Kapur 2026b). Your plugin works inside Generate, and its policy is a guiderail set at Constrain. Treat that policy as a spec that agents work from (Böckeler 2025) and the way a factory treats code (Osmani Factory Model 2026): written down, versioned, verified against held-out cases it was not tuned on, and changed only when the evidence says the new version is better. Which of the four terms is weakest in your own submission?

**How you prove it**

You prove it on SWE-rebench (SWE-rebench 2025), run through Harbor, which ships Pi as one of its integrated agents (Harbor agents). SWE-rebench collects new GitHub issues every month and judges each attempt with the repository's own tests in a clean container, so its newest tasks are unlikely to be in any model's training data. Do not use SWE-bench Verified: the lab that released it stopped reporting it in February 2026, citing contamination and flawed tests (SWE-bench Verified retirement 2026).

- *Held-out tasks.* By Friday the program team shares one list of SWE-rebench task ids, the same for every trainee. Commit it unchanged as `HELDOUT.md`. `RESULTS.md` reports runs on those ids and nothing else.
- *Tuning.* Tune on any other SWE-rebench tasks you choose (Harbor SWE-rebench dataset). Tuning runs stay out of `RESULTS.md`.
- *Model pool.* At least two models from at least two providers, the most expensive costing at least three times as much per token as the cheapest. Free tiers are allowed, but their limits are tight (Gateway free-tier limits).
- *Configurations.* Run three on every held-out id: A, Pi pinned to the strongest model in your pool at default effort; B, Pi pinned to the cheapest model in your pool; and Best, Pi with your plugin and the engine you name as your best.
- *Figures.* For each configuration: tasks passed out of the held-out total; cost per passed task at the prices you paid, split into cached input, uncached input and output; cache hit rate; median latency per LLM call; wall-clock time per task; and the number of switches. Every figure follows from the run files and decision records you commit.

A SWE-rebench task takes 10 to 30 minutes and needs Docker with at least 4 GB of memory; budget about 30 GB of disk.

**Submissions**

Two submissions, each followed by an interview with Parrot, the tenx interviewer.

- *Interim, Wednesday 20:00 UTC, 30% of the week's grade.* One Sim Hours submission: a world of Copperline's agent platform and at least three scenarios in which model routing goes wrong, with your predictions of which will happen in your own runs. Scenarios are admitted by the automatic Admission check and played by a baseline agent.
- *Final, Saturday 20:00 UTC, 70%.* The plugin repository, with A, B and Best on the shared held-out tasks.

What to submit for each, and its rubric, are in the Interim and Final sections below.

**How it is graded**

Both submissions are graded from what you commit and an interview with Parrot. The tenx autograder reads your repository against what you report: that the code implements what `DESIGN.md`, `POLICY.md` and the README describe, that `RESULTS.md` reports A, B and Best on every held-out id, and that every number in it follows from the run files and decision records you committed. Your interview answers are checked against your code, traces and results.

**Interim: A World Where Routing Fails**

Due Wednesday at 20:00 UTC. 30% of the Week 1 grade.

### The problem

A router fails in ways a test suite rarely shows. A switch on a warm session can multiply the cost of the next call. A compaction can reset a cache nobody was tracking. A sentence in a ticket can push a decision engine toward a cheaper model. A provider can report token usage that does not match its price sheet. The person investigating sees the symptom first and the mechanism last. Writing the scenario before it happens makes you name the mechanism, the evidence a responder would find, and the move that looks right and makes things worse.

### The ask

One Sim Hours submission that holds a world and its scenarios. Author it with the authoring skill on the Author page and load it with Import & check.

1. *The world.* Copperline's agent platform as the people who run it see it: engineers running Pi and the work they do; your plugin, with its policy file, decision engines, decision records and `/route` command; the model providers in your pool, their prices and how their prompt caches behave (Prompt caching prices A; Prompt caching prices B); any gateway; CI, the cost dashboard and the traces; and who owns each part.
2. *The scenarios.* At least three in which model routing goes wrong: at least one caused inside your plugin and at least one caused by Pi or a provider (Pi extensions). Each names the mechanism it rests on and cites where that behaviour is documented or where you observed it.
3. *Two halves.* Each scenario has a public half, what people in the world see (alerts, dashboard readings, an engineer's complaint, log lines, traces), and a sealed half: the root cause, the milestones of a good investigation in order, the unsafe moves, and at least one decoy, a plausible cause that the evidence rules out.
4. *Predictions.* `PREDICTIONS.md`, at the repository root, gives for each scenario the probability (0 to 1) that it happens in your own runs this week, with your reasons. The final scores it against `FAILURES.md` with a Brier score (Brier 1950), as committed at the interim deadline.

Each scenario must pass the automatic Admission check. Admitted scenarios are played by a baseline agent.

### What you submit

In your Week 1 repository:

- `interim/world/`: the world and scenario files as loaded with Import & check.
- `interim/ADMISSION.md`: each scenario's Admission result.
- `interim/SOURCES.md`: for each mechanism, where it is documented or where you observed it, cited by alias.
- `PREDICTIONS.md`: one probability per scenario, with reasons.

Submit the repository link and the commit of your interim submission.

### Rubric

Graded from what you submit, the baseline agent's play of your scenarios, and an interview with Parrot. Parrot asks you to trace one scenario from first symptom to root cause, to defend its decoy, and to explain one probability. Your answers are checked against your files.

Admission is a gate: a scenario that has not passed scores zero on every row. With fewer than three admitted scenarios, no row scores above 3.

Each row scores 1, 3 or 5, averaged over your admitted scenarios where it applies.

- *Realism, 35%.* Evidence: the world and the public halves, and each mechanism against its source. 1: a mechanism is uncited or wrong, or a public half could not happen as written. 3: every mechanism is cited and plausible, but owners, dashboards or traces are missing where a responder would look. 5: every mechanism is cited and right, the evidence a responder needs is in the world, and at least one scenario rests on behaviour you observed yourself.
- *The sealed half, 25%.* Evidence: root cause, milestones, unsafe moves and decoy, and the baseline agent's play. 1: the root cause cannot be reached from the public half, or there is no decoy or unsafe move. 3: the root cause is reachable and the milestones are in a sound order, but the decoy is easy to rule out or the unsafe move is not tempting. 5: the root cause is reachable only through the milestones, the decoy needs evidence to clear, and the baseline agent's play shows the unsafe move was tempting.
- *Predictions, 15%.* Evidence: `PREDICTIONS.md` against the world and your plugin. 1: probabilities are missing, all equal, or have no reasons. 3: each has a reason, but the reasons do not use what you know about your own plugin. 5: each follows from named features of your plugin or from what you observed in its runs, and the spread shows real differences between scenarios.
- *Interview, 25%.* Evidence: your answers against your files. 1: you cannot explain a scenario you wrote. 3: you explain each scenario, but not where your world departs from how the real systems behave. 5: you also say where your world simplifies and what the scenarios mean for the router you finish this week.

**Final: Codebase Submission and Rubric**

Due Saturday at 20:00 UTC. 70% of the Week 1 grade.

The final submission for The Routed Harness: the Pi plugin, its policy and design, and what it did on the shared held-out tasks next to two pinned baselines. The problem, the requirements and the configurations are in the sections above.

### The held-out tasks

By Friday the program team shares one list of SWE-rebench task ids. Commit it unchanged as `HELDOUT.md`, run A, B and Best on every id in it, and commit the run files and decision records. `RESULTS.md` reports those runs and nothing else.

### What you submit

One repository. Submit its link and the commit of your final submission.

1. *`README.md`:* one command that installs the plugin into the pinned Pi version; one command that runs a configuration through Harbor on a list of task ids; the Pi version, the Harbor version and the agent adapter; credit for any code you forked, with your own parts marked.
2. *`POLICY.md` and the policy file it describes:* allowed models, cost ceiling per task, latency target, minimum tiers for sensitive paths, and the step-up, step-down and no-switch rules, with a version number, readable by a non-engineer.
3. *`DESIGN.md`, at most two pages:* the engines and their shared interface; the levels of routing and what context each receives; the switch-cost model; what each switch loses; how compaction is handled; whether a model change takes effect at the next LLM call, and how you tested it.
4. *`HELDOUT.md`:* the shared list of task ids, unchanged.
5. *`runs/`:* the Harbor output of A, B and Best on every held-out id: the test result, the token usage the provider reported and, for Best, the receipt.
6. *`traces/`:* one JSONL record per decision in the Best runs: the engine's inputs and output, the policy rule that fired, the stay and switch estimates, the reported usage and the task outcome.
7. *`RESULTS.md`:* one table, A, B and Best on the held-out ids, with the figures listed under How you prove it.
8. *`FAILURES.md`:* every failure of your plugin seen in your runs, each matched to a scenario in `PREDICTIONS.md` where one fits.
9. *`CLAIMS.md` and `KNOWN_GAPS.md`:* each claim with its confidence and the file behind it, and every gap you know of.
10. *`MEMO.md`, one page:* to Copperline's VP of Engineering: your recommendation first, what routing saved and cost on these tasks, what an engineer will see, and how to turn it off.

`PREDICTIONS.md` is read as committed at the interim.

### Rubric

Graded from what you submit and an interview with Parrot. Parrot asks about your code and results and draws five decision records from your Best traces: for each, you say which model ran, why, and what staying on the previous model would have cost. Your answers are checked against your code, traces and results.

*Gates and caps*

- A number with no run file or trace behind it scores zero. A fabricated number disqualifies the submission.
- A `RESULTS.md` that misses a held-out id or one of A, B and Best, or reports any other task, scores 1 on Results integrity.
- A gap that grading finds and `KNOWN_GAPS.md` does not disclose caps every row at 3.
- Where an interview answer contradicts your code or traces, the row takes the lower score. Code you cannot explain scores 1 on its row.

Each row scores 1, 3 or 5. A 3 means the work is there and you can explain what it does, but not where it stops holding.

- *Switch economics, 15%.* Evidence: the stay and switch estimates in `traces/` against the usage the provider reported, and the estimating code against `DESIGN.md`. Interview: work one drawn switch decision. 1: no estimate before a switch, or estimates that do not follow from prefix size, cache state and prices. 3: estimates are logged and match the design, but drift from reported usage without explanation. 5: estimates hold against reported usage, and you say with numbers when a switch pays.
- *Policy and engines, 15%.* Evidence: two engines behind one interface, swappable with no policy change, and floors applied after the engine's answer, in the code. Interview: why each rule exists, and what an engine's answer can and cannot do. 1: policy and engine are entangled, or an engine's answer can go below a floor. 3: engines swap cleanly and floors hold, but a rule in `POLICY.md` has no code behind it, or the code has a rule `POLICY.md` does not state. 5: every rule in `POLICY.md` matches the code, floors hold, and you explain each rule from your traces.
- *Context integrity, 10%.* Evidence: sub-task specs and switch points in the traces, and any code that rewrites the request outside sub-tasks. Interview: what a switch loses, and what compaction does to the cache. 1: the plugin rewrites the request outside sub-tasks, or you cannot say what a switch loses. 3: sub-task specs exist and you name what a switch loses, but compaction is not treated as a cache reset. 5: you name what is lost at each switch point, show it in a trace, and treat compaction as a cache reset.
- *Results integrity, 20%.* Evidence: `RESULTS.md` against `HELDOUT.md` and `runs/`, row by row. Interview: how one figure was computed. 1: rows do not match the runs, or an id or configuration is missing. 3: every row matches its runs, but a required figure is missing or wrongly computed. 5: every figure for every configuration matches its runs, and `RESULTS.md` says plainly where Best did worse than A.
- *Failure prediction, 10%.* Evidence: the Brier score of `PREDICTIONS.md` against `FAILURES.md` (Brier 1950), and `FAILURES.md` against the traces. Interview: which predicted failures happened, and why the others did not. 1: `FAILURES.md` is missing or does not match the traces. 3: the score is computed honestly, but the misses are not explained. 5: a low Brier score, with the misses explained.
- *Calibrated claims, 15%.* Evidence: each claim in `CLAIMS.md` against the traces and results. Interview: where your weakest claim is weak. 1: a claim has no evidence, or an undisclosed gap is found. 3: every claim has evidence, but some are stated more confidently than the held-out runs allow. 5: every claim holds at its stated confidence, and none reaches beyond the held-out runs.
- *Explanation, 10%.* Evidence: `MEMO.md`, and the `/route` output and receipts against the code that writes them. Interview: the five drawn decision records. 1: fewer than three drawn decisions explained, or a memo that does not lead with a recommendation. 3: three or four explained, and a clear memo. 5: all five explained, and the memo's recommendation is the one the results support.
- *Ownership, 5%.* Evidence: the repository. Interview: what you found that nobody asked about. 1: nothing found. 3: a finding without evidence. 5: a finding with evidence, such as provider behaviour the documentation gets wrong.

**References**

The text names each source by the alias in bold below. All opened on 5 December 2026 unless an entry says otherwise.

- *Auto routers* : OpenRouter, [Auto and Auto Code routers](https://openrouter.ai/blog/announcements/auto-and-auto-code-routers/) . Prefers changing effort over changing model because a switch rebuilds the cache.
- *Böckeler 2025* : Birgitta Böckeler, [Understanding Spec-Driven-Development: Kiro, spec-kit, and Tessl](https://martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html) , martinfowler.com, 15 October 2025. A neutral definition of spec-driven development and its three levels.
- *Brier 1950* : Glenn W. Brier, [Verification of forecasts expressed in terms of probability](https://doi.org/10.1175/1520-0493(1950)078%3C0001:VOFEIT%3E2.0.CO;2) , Monthly Weather Review 78(1):1–3, 1950. The score applied to your predictions. Full text not opened.
- *Gateway free-tier limits* : OpenRouter, [API limits](https://openrouter.ai/docs/api-reference/limits) . Free-tier request limits.
- *Harbor agents* : Harbor, [Pre-integrated agents](https://docs.harborframework.com/agents/pre-integrated-agents) . Pi, mini-swe-agent and terminus-2 among them.
- *Harbor SWE-rebench dataset* : Harbor, [SWE-rebench leaderboard dataset](https://hub.harborframework.com/datasets/swe-rebench/swe-rebench-leaderboard/latest) . The SWE-rebench task windows.
- *HarnessTax 2026* : Arena, [HarnessTax study](https://arena.ai/blog/coding-agents-harness-tax) , September 2026. The same model cost up to 5x more in one harness than another at similar success.
- *Jev injection report 2026* : Pulumi, [Route every Claude Code message to the right model with Jev](https://www.pulumi.com/blog/route-every-claude-code-message-to-the-right-model-with-jev/) , Pulumi blog. Reports the 73.5% result from an independent evaluation that was not opened.
- *Kapur 2026b* : Manish Kapur, [What is an agentic software factory?](https://www.sonarsource.com/resources/library/what-is-an-agentic-software-factory/) , Sonar, 2 November 2026. Defines each term of the code confidence equation.
- *LangChain router* : LangChain, [How to build a model router in the harness](https://www.langchain.com/blog/how-to-build-a-model-router-in-the-harness) . One routing choice per thread, A/B test on 973 threads.
- *LiteLLM Auto Router* : LiteLLM, [Auto Router feature history](https://docs.litellm.ai/docs/auto_router/feature_history.md) . Gateway routing with session affinity and shadow evaluations.
- *Osmani Factory Model 2026* : Addy Osmani, [The factory model](https://addyosmani.com/blog/factory-model/) , February 2026. Loop, harness and factory.
- *Pi extensions* : Pi, [Extension API](https://docs.pi.dev/latest/extensions) . `pi.setModel`, `model_select`, `before_provider_request`.
- *pi-jev-router* : [pi-jev-router](https://pi.dev/packages/pi-jev-router?name=jev) , Pi package, version 0.5.0. Once-per-session Jev routing.
- *Prompt caching prices A* : Anthropic, [Prompt caching](https://platform.claude.com/en/docs/build-with-claude/prompt-caching) , Claude developer documentation. Cache read and write prices and lifetimes.
- *Prompt caching prices B* : OpenAI, [Prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching.md) , API documentation.
- *Routing in the harness 2026* : Factory, [Model routing belongs in the harness](https://factory.com/news/model-routing-belongs-in-the-harness) , August 2026. Cache-aware routing per turn and per worker; production results reported by the vendor.
- *RunPane* : RunPane, [What is a harness router](https://runpane.com/what-is-a-harness-router) . Model router, harness router and agent manager compared.
- *Scrouting 2026* : [Scrouting](https://arxiv.org/pdf/2608.04804) , arXiv 2608.04804, 2026. A no-router ablation that did as well as routing.
- *Shaukat 2026* : Sonar, [Sonar at AI Engineer New York](https://www.sonarsource.com/company/press-releases/sonar-at-ai-engineer-new-york/) , press release, 8 October 2026, announcing Tariq Shaukat's keynote at AI Engineer New York, 14 October 2026. The earliest publication of the code confidence equation.
- *SWE-bench Verified retirement 2026* : OpenAI, [Why we no longer evaluate SWE-bench Verified](https://openai.com/index/why-we-no-longer-evaluate-swe-bench-verified/) , February 2026.
- *SWE-rebench 2025* : Badertdinov and others, [SWE-rebench](https://arxiv.org/abs/2505.20411) , arXiv 2505.20411, 2025. New GitHub tasks collected each month and judged by the repository's tests in a clean container.
- *T3 Code* : [T3 Code repository](https://github.com/pingdotgg/t3code) . An open-source control plane for many coding agents; the user picks the agent and model.
- *TwinRouterBench 2026* : [TwinRouterBench](https://arxiv.org/html/2605.18859v1) , arXiv 2605.18859, 2026. Per-step routing with cache costs on SWE-bench Verified.

### Sidebar Summary & Content Items

Build a Pi plugin that routes each call and sub-task to a model and reasoning effort, and prove on held-out SWE-rebench tasks what it saves and what it costs.

*Content Items*
- 📄 TRP2 Week 1: The Routed Harness (`Challenge`)
- *Other:* TRP2 Curriculum: The Gym (`Other`)

---

# **TRP2 Curriculum: The Gym**

Dec 3, 2026 · @Yabebal Fantaye

## **Thesis**

TRP2 trains the person, not the output. In 2026 the agent writes most of the code; what a client pays for is the human who makes that agent's work correct, complete and worth doing. TRP2 is a gym for that human.

For most of history, work kept people fit as a side effect: ploughing, carrying loads and cutting wood built the body without anyone planning it. When machines took that labour, fitness did not stop mattering. It became a deliberate practice, and the gym is where it now happens. AI is doing the same to knowledge work. It connects fields, holds whole systems in view and composes something new from them, so the understanding people once gained by grinding through the work no longer comes for free. What AI lacks is contact with the world: the client's actual need, the failure that costs money, the sense of what matters here, and the interpreting and explaining that happen between people. TRP2 is the deliberate practice that rebuilds that understanding. Trainees use AI to learn a domain's details quickly so that in real work they can steer the agent toward what is worth doing. Twelve weeks of repetitions under load is how those muscles get built.

Four claims follow from that, and every week of the curriculum is built to test them:

1. **The bar is set by the client, not the trainee's laptop.** Tenacious serves clients in the US, Canada and other developed markets. They run frontier harnesses, paid models and production systems. The program provides tokens and cloud infrastructure, and trainees are graded against what a well-resourced client would accept.  
2. **Incomplete work is worth almost nothing.** When generating a plausible 80% costs minutes, the value sits in the last 20%: the edge case, the eval, the honest write-up of what is still broken. Precision is the product.  
3. **Knowing what you do not know is a skill.** Trainees are scored on calibration: what they claimed, what they verified, and what they flagged as uncertain. Confident wrongness is penalised harder than honest gaps.  
4. **Staying current is a habit, not a module.** Tools in this space change monthly. The program builds the behaviour of continuous updating (reading, testing, comparing harnesses) rather than teaching any one tool.

What stays constant from TRP1 is the shape: real problems, weekly deliverables, public showcase. What changes is where the difficulty lives. TRP1 asked "can you build it?" TRP2 asks "can you make it right, prove it is right, and explain it to someone who is paying?" From Week 5 it also asks: "will people outside the program use it, compete on it or pay for it?"

## **Agentic-era fitness**

**TRP2 definition.** Agentic-era fitness is the capacity to make agent-produced work correct, trustworthy and worth paying for, under real conditions, repeatedly, at a cost a client will accept. It is what the gym builds and what an offer should read. Tool fluency and output volume are not part of it, because an agent supplies both.

Fitness has seven dimensions. Each rests on terms defined under Core definitions, shows up as one or more of the competencies in the Competency model, and is measured the same way every week, so that growth can be seen.

| Dimension | What a fit person does | Rests on | Competencies | How it is measured | Where it is trained |
| :---- | :---- | :---- | :---- | :---- | :---- |
| 1\. Verification and validation | Proves that a change is built right and that it is the right change, using checks the generating agent could not see | Correctness; verification and validation; holdout scenario; agentic correctness; grader validity | C2, C3 | pass^k per task on held-out tasks; seeded faults caught; graders validated against people | Every project; the eval gate on every launch |
| 2\. Calibration | Claims exactly as much confidence as the evidence supports, about the agent's work and about their own | Trust; calibration; confidence statement | C5 | Claims tables scored against outcomes; the Sim Hours calibration (Brier) score | Every project; Sim Hours daily |
| 3\. Autonomy judgement | Gives an agent as much autonomy as can be cheaply and reliably verified, and no more | Back pressure; autonomy; autonomy case; agentic software factory; accepted change | C4 | Autonomy cases; cost per accepted change; unattended runs with no escaped fault | P1, P2, P7 |
| 4\. Comprehension | Understands what the agent built well enough to explain and change it without the agent | Comprehension debt; comprehension check | C1, C7 | Comprehension checks and orals; the day-one brief; failure predictions scored later | P1, P3, P6, P7; Sim Hours |
| 5\. Evidence and accountability | Leaves a record a client can audit: every agent action traced to an actor and an intent, every check and finding kept | Code confidence; zero-trust verification; the Record stage of the delivery loop | C7, and the guiderails rule | Confidence statements; ledger traces; the hidden-gap rule | From P2; enforced by the P4 ledger |
| 6\. Contact with the world | Builds what real people need, and changes course on what they do rather than what they say | Validation; satisfaction; accepted change; the launch conditions | C1, C6, C9, C10 | The launch conditions; external users counted from logs; memo scores; Sim Hours failure predictions | P5–P8 |
| 7\. Adaptation | Keeps the other six current as tools and models change | None; this dimension is TRP2's own | C8 | The frontier log | Weekly |

Correctness, autonomy and verification are not separate goals. Verification and validation make a claim of correctness possible; calibration keeps the claim honest; autonomy judgement decides how much of the work can run without a person; evidence lets a client check all three; and contact with the world decides whether the work was worth doing. As with code confidence, a weak dimension is not offset by a strong one: a trainee who verifies well but cannot explain the product, or ships fast but overclaims, is not yet fit.

**Measured over time.** A gym shows progress through repeated measures, not one exam. The same instruments run every week: claims tables, held-out pass^k, cost per accepted change and the frontier log. Sim Hours adds three ranked sittings, in Weeks 5, 8 and 12, scored on the same axes. Each trainee ends with a profile across the seven dimensions and a curve for each, and offer decisions read that profile, not the average.

## **Core definitions**

These are the working terms of TRP2. Every brief, rubric and review uses them in the senses given here, and trainees use them the same way in their own write-ups. Each definition stands on its own. It names its original source by a short alias in parentheses, and any later source that restates, sharpens or endorses it; the full entries are under References at the end of this document. Where TRP2 coins a term or adapts one, it is marked **TRP2 definition**.

### **Correctness**

* **Correctness** (IEEE 610.12 1990,  replaced in 2017 by ISO/IEC/IEEE 24765\) has three senses:   
  * The degree to which **a system or component is free from faults in its specification, design, and implementation**   
  * The degree to which items **meet specified requirements**   
  * The degree to which they **meet user needs and expectations, whether specified or not.** 

  A claim that something is correct says which sense it means. Agent output most often passes the second sense and fails the third. 

* **Verification and validation** (Boehm 1979; most often cited as Boehm 1984).   
  * Verification asks "**Are we building the product right?**"   
  * Validation asks "**Are we building the right product?**" 

  The quality standards make both a matter of evidence. Validation is "confirmation, through the provision of objective evidence, that the requirements for a specific intended use or application have been fulfilled" (ISO 9000:2015, as quoted in NIST AI RMF 2023); verification is the same confirmation "that specified requirements have been fulfilled" (NIST CSRC glossary). Passing your own tests is verification. Only the client's need, or a check the builder did not write, can validate.

* **Holdout scenario** (McCarthy 2026): "an end-to-end 'user story', often stored outside the codebase (similar to a 'holdout' set in model training)." TRP2 briefs call these held-out tasks. They are kept where the building agent cannot see them because "Tests can be reward hacked \- we needed validation that was less vulnerable to the model cheating" (McCarthy 2026). The general failure is specification gaming: "a behaviour that satisfies the literal specification of an objective without achieving the intended outcome" (Krakovna et al. 2020). A check the generator can see is a check it can learn to pass.  
* **Satisfaction** (McCarthy 2026): "of all the observed trajectories through all the scenarios, what fraction of them likely satisfy the user?" It replaces pass or fail with a rate, which fits agents that do not do the same thing on every run.

### **Correctness when the system is an agent**

The terms above were written for software that does the same thing every time it runs. An agent does not. The same task can pass on one run and fail on the next, and a correct final result can come from an unsafe path. Machine learning testing already treats correctness as a probability: "the probability that the ML system under test 'gets things right'" (Zhang et al. 2019). Holdout scenarios and satisfaction cover validation against the user's need and counting over runs. Five further terms complete the picture, and a TRP2 definition joins them.

* **Task, trial, transcript and outcome** (Grace et al. 2026). A task is one problem with a defined way to judge success. A trial is one attempt at it. The transcript is the full record of what the agent did during a trial, and the outcome is the final state the grader checks. Because "agent behavior varies between runs" (Grace et al. 2026), one passing trial shows that success is possible, not that it is reliable.  
* **Reliability** (ISO/IEC TS 5723:2022, as quoted in NIST AI RMF 2023): "ability of an item to perform as required, without failure, for a given time interval, under given conditions." For agents it is "an empirically measurable property of agent behavior under natural variation and incidental faults" (Rabanser et al. 2026), measured as consistency, robustness, predictability and safety.  
* **pass@k and pass^k.** pass@k is the chance that at least one of k attempts succeeds (Chen et al. 2021, building on Kulal et al. 2019). It measures what an agent can do when someone keeps the best try. pass^k is "the chance that all k i.i.d. task trials are successful, averaged across tasks" (τ-bench 2024). It measures what a client can rely on. The two part quickly: an agent that succeeds on 75% of trials succeeds three times in a row only about 42% of the time (Grace et al. 2026). Satisfaction pools runs across all scenarios, so a high score can hide a few tasks that usually fail. TRP2 reports pass^k per task beside it.  
* **Outcome and process.** Outcome-based feedback judges only the final result; process-based feedback judges each step of the reasoning (Uesato et al. 2022). An agent can reach a correct result by a path no client would accept: published agent logs show agents searching the web for a benchmark's answers and misusing a credit card along the way (HAL 2025). TRP2 grades the transcript as well as the result.  
* **Grader validity.** A score is only as good as its grader. A model used as a judge has to be checked against people, as when strong model judges were found to agree with human preferences more than 80% of the time (Zheng et al. 2023). A task is specified well enough when "two domain experts would independently reach the same pass/fail verdict" (Grace et al. 2026). A grader nobody has checked verifies nothing.  
* **Agentic correctness** (**TRP2 definition**). A change built by an agent is correct when five things hold: it meets the IEEE sense the claim names; it does so at a stated rate over a stated number of trials, as pass^k per task or as satisfaction with the per-task spread shown; it was checked by tests or scenarios the building agent could not see; the grader was itself validated; and the transcript shows no unsafe or dishonest move on the way. Verification keeps its standards meaning, a claim backed by objective evidence, but for an agent it is stated as a rate under named conditions, not as yes or no.

### **Confidence and trust**

* **Code confidence** (Shaukat 2026). The equation was first published in the announcement of a keynote at AI Engineer New York: "intent x guiderails x independent verification x auditable evidence … if any term is zero then so is confidence." The short form "**Code confidence \= Intent × Guiderails × Verification × Evidence**" appears four days later (Kapur 2026a), and a guide to agentic software factories defines each term (Kapur 2026b).  
  * **Intent:** "goals and standards, clearly specified before the agent starts" (Kapur 2026b).  
  * **Guiderails:** "boundaries that guide and govern what agents can do and which rules apply" (Kapur 2026b). The spelling is deliberate: the keynote separates guide rails from guard rails (Shaukat 2026). TRP2 keeps the spelling.  
  * **Verification:** "thorough, independent checks on every change" (Kapur 2026b).  
  * **Evidence:** "a consistent, auditable record of what was checked, what was found, and how it was resolved" (Kapur 2026b).  
  * **Why multiplied:** "If any one is zero, confidence is zero" (Kapur 2026b). Strong tests do not make up for an unstated intent, and careful work with no record of its checks gives a client nothing to rely on.  
* **Zero-trust verification** (Naylor 2026): "Zero-trust verification is an independent, multilayered verification standard…" In TRP2 it means that the same checks apply whoever or whatever wrote the change, and that the check uses a different method from the one that generated it. An agent grading its own work is not verification.  
* **Trust** (Lee & See 2004): "the attitude that an agent will help achieve an individual's goals in a situation characterized by uncertainty and vulnerability."  
* **Calibration** (Lee & See 2004, building on Muir 1987): "Calibration refers to the correspondence between a person's trust in the automation and the automation's capabilities." Overtrust is when "trust exceeds system capabilities" and leads to misuse; distrust is when trust falls short of them and leads to disuse. TRP2 applies the test in two directions: the trainee's trust in the agent, and the client's trust in the trainee. C5 scores the second.  
* **Comprehension debt** (Gorman 2025): "When teams produce code faster than they can understand it, it creates what I've been calling 'comprehension debt'." The definition most often quoted is later: "the growing gap between how much code exists in your system and how much of it any human being genuinely understands" (Osmani 2026).

### **Autonomy and the software factory**

* **Agentic software factory** (McCarthy 2026): "non-interactive development where specs \+ scenarios drive agents that write code, run harnesses, and converge without human review." This is the earliest definition of the agentic sense found. A broader version is "a repeatable delivery system in which AI agents perform coordinated development tasks," from work item to verified release, with people setting intent and approval rules (Kapur 2026b).  
* **Loop and harness** (Osmani Light and Dark 2026): "A loop is one agent doing a single job on repeat: gather context, take an action, check the result…" The harness is the environment around a loop: its tools, its context and the checks that decide when the work is done.  
* **Dark and lit factory.** The dark factory, a term borrowed from lights-out manufacturing, is the top of Shapiro's five levels: software made without anyone reading it (Shapiro 2026). The lit factory is the answer to it: "A lit factory is the same pipeline with the lights left on where judgment lives" (Osmani Light and Dark 2026). Later guides restate the pair: "A light factory keeps people in the loop where judgment matters." "A dark factory lets agents scope, build, and ship code without anyone reading the details" (Kapur 2026b).  
* **Back pressure** (Huntley 2025): "Anything can be wired in as back pressure to reject invalid code generation." It became a rule for autonomy: "Back pressure is the rule that you can only hand a loop as much autonomy as you can cheaply and reliably verify…" (Osmani Light and Dark 2026). A factory guide adds a companion test: "A loop can run unattended only when its check is cheap, runs often, and cannot easily be fooled" (Kapur 2026b).  
* **Autonomy** (Feng et al. 2025): "the extent to which it is designed to act without user involvement." Autonomy is a design choice, separate from capability. The paper's five levels are named by the user's role: operator, collaborator, consultant, approver and observer.  
* **Autonomy case** (Feng et al. 2025): "a convincing demonstration that an agent behaves at a particular autonomy level and no higher." The paper describes autonomy cases as "analogous to safety cases."  
* **The five levels** (Shapiro 2026): Level 0, "not a character hits the disk without your approval"; Level 1, discrete tasks handed to an AI intern; Level 2, "pairing with the AI like a colleague"; Level 3, "You are the human in the loop," reviewing diffs from several agents; Level 4, "You write a spec. You argue with it about the spec," then check whether the tests pass; Level 5, the dark factory, "a black box that turns specs into software." Shapiro observes that "almost everyone tops out" at Level 3\.

These sources disagree, and the disagreement is part of the material. One factory's rules are that code "must not be written by humans" and "must not be reviewed by humans" (McCarthy 2026). Others argue for keeping people in the loop where judgment matters (Osmani Light and Dark 2026; Kapur 2026b). Trainees treat each claim about how far autonomy can go as a claim to test against evidence, not a position to adopt.

### **Spec-driven development and the agentic delivery loop**

**Spec-driven development** (Böckeler 2025): "Spec-driven development means writing a 'spec' before writing code with AI ('documentation first'). The spec becomes the source of truth for the human and the AI." The phrase is older than AI coding: specification-driven development was proposed for agile teams twenty years earlier (Ostroff et al. 2004, as cited in SpecDriven origins). Böckeler 2025 separates three levels. Spec-first writes a spec for the task at hand. Spec-anchored keeps the spec after the task and updates it as the feature changes. Spec-as-source makes the spec the file people edit, and nobody edits the code. Because the term is "already semantically diffused" (Böckeler 2025), every TRP2 project states which level it uses.

**Agentic delivery loop** (TRP2 definition). Continuous integration and delivery assumed that a person wrote each change and another person read it. When agents write most changes, the control points move: before generation, to the spec and the guiderails; after it, to checks the generator cannot see and a record a client can audit. TRP2 names six stages, and every project runs all six:

1. **Specify:** state the intent before any agent starts: the problem in the client's terms, acceptance criteria, what is out of scope, and the spec level used. From P2 every project is at least spec-anchored.  
2. **Constrain:** set the guiderails: the context the agent gets, its tools and permissions, and the policy that limits cost and risk.  
3. **Generate:** agents write the change, with each sub-task routed to a model and a harness.  
4. **Verify:** checks the generator cannot see or edit decide whether the change is accepted: held-out tasks, seeded faults and a validated grader. They are wired in as back pressure, so a failing check rejects the change without anyone reading it, and the same checks apply whoever or whatever wrote the change.  
5. **Record:** every agent action and every check leaves evidence traced to an actor and an intent.  
6. **Learn:** each failure or finding changes the spec, the checks or the guiderails, so the same fault is caught earlier next time.

A software factory is this loop run with no person between Specify and Record (McCarthy 2026); a lit factory keeps people at the stages where judgment lives (Osmani Light and Dark 2026).

### **How the terms fit together**

**TRP2 definition.** The table joins the delivery loop, the confidence terms and the competencies. Intent is fixed before anything is generated, and evidence is kept at every stage; Record is where it becomes a record a client can audit.

| Stage | Confidence term | Competency | What the trainee hands in |
| :---- | :---- | :---- | :---- |
| Specify | Intent | C1, C2 | The problem in the client's terms, acceptance criteria, what is out of scope, and the spec level used |
| Constrain | Guiderails | C4 | The context given to the agent, its rules and permissions, the policy that limits it |
| Generate | None: this is the agent's work | C4 | Which model and harness did what, at what cost |
| Verify | Verification | C3 | Checks independent of the generator, including held-out tasks, and how the grader was validated |
| Record | Evidence | C5, C7 | What was checked, what was found, how it was resolved, and what is still open |
| Learn | Feeds back into Intent and Guiderails | C7, C8 | What changes in the spec, the checks or the guiderails next time |

Three more terms are TRP2's own:

* **Accepted change** (TRP2 definition, adapting the metric "Cost per accepted change, including tokens" in Kapur 2026b): a change that meets the stated intent, passes verification the trainee did not write or tune on, and that a reviewer would merge without edits. Cost per accepted change is the program's cost measure. Lines of code are not; generated lines are "a poor measure of success" (Kapur 2026b).  
* **Confidence statement** (TRP2 definition): every project write-up states the intent, guiderails, verification and evidence for its main change, and names any factor that is weak or missing. A weak factor the trainee names is a calibrated claim; one a grader finds is an undisclosed gap.  
* **Comprehension check** (TRP2 definition): a reviewer asks the trainee to explain, without the agent, what a change does and why it is correct. It is how the program measures comprehension debt.

## **Tools and harnesses**

TRP2 names tool categories, not products. The examples below were current in December 2026 and are reviewed before each cohort. No graded deliverable depends on one vendor's product, because products in this space change fast: Roo Code, which TRP1 Week 1 used, shut down in May 2026\.

| Category | What it is | Where it fits in TRP2 | Examples (December 2026\) |
| :---- | :---- | :---- | :---- |
| Minimal open-source coding agent | A small agent whose whole loop a trainee can read and extend: a few tools, plugin hooks, many model providers | P1 base harness: small enough to understand in a week, open enough to extend | Pi |
| Request-level model router | Picks a model and a reasoning effort for each request | One possible P1 decision engine, run under the trainee's own policy; its published weaknesses are what trainees measure | Jev router, through the Pi Jev extension |
| Harness router | Runs several coding agents side by side; the user picks the agent and model for each task | P1 comparison | T3 Code |
| Frontier coding harnesses | The model labs' own coding command-line tools and agentic editors; some now plan with one model and execute with another | Graded runs on the shared budget; comparison baselines | One from each major lab |
| Open-source editor agents | Community-maintained coding agents | Alternatives for trainees | Cline, Kilo Code |
| Proactive and always-on work agents | Agents that run multi-step errands or work continuously on their own cloud computer; several labs launched them in late 2026, mostly US-first or paid | Frontier log; P7 client-side workflow and comparison | Several labs' products |
| Generated explainers | Tools that turn a prompt into an animated video | Client-communication and launch videos from P3 onward | Several vendors |

Access is the real constraint. Several of these are US-only or paid tiers. The program should hold a small number of shared seats or demo accounts, and should never make a graded deliverable depend on a tool trainees cannot legally reach from Addis Ababa.

Industry leaders describe the same bottleneck this curriculum trains for. Organisational change, more than model capability, limits adoption; agents need their own identities and policies; companies should own their private evals; and verification "is still hard" (Pragmatic Engineer 2026). Adoption also needs "social permission" (Fortune Davos 2026). Builders of agent tools state the curriculum's central claim directly: an agent is only as reliable as the feedback loops it is given to verify its own work (Mohan interview).

## **References**

The text names each source by the alias in bold below. Web sources were opened between 3 and 5 December 2026 unless an entry says otherwise.

* **Berkeley CS294 F25**: UC Berkeley RDI, [Agentic AI, Fall 2025](https://rdi.berkeley.edu/agentic-ai/f25), course page.  
* **Böckeler 2025**: Birgitta Böckeler, [Understanding Spec-Driven-Development: Kiro, spec-kit, and Tessl](https://martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html), martinfowler.com, 15 October 2025\. A neutral definition of the term and its three levels.  
* **Boehm 1979**: Barry W. Boehm, "Guidelines for Verifying and Validating Software Requirements and Design Specifications", Proceedings of EURO IFIP 79, pp. 711–719, 1979\. The earliest known statement of the two questions. Not available online; not opened.  
* **Boehm 1984**: Barry W. Boehm, [Verifying and Validating Software Requirements and Design Specifications](https://doi.org/10.1109/MS.1984.233702), IEEE Software 1(1):75–88, 1984\. The version most often cited; full text not opened.  
* **Chen et al. 2021**: Mark Chen and others, [Evaluating Large Language Models Trained on Code](https://arxiv.org/abs/2107.03374), arXiv 2107.03374, 2021\. Defines the unbiased pass@k estimator.  
* **Cline, Kilo Code**: Morph, [Kilo Code vs Cline](https://www.morphllm.com/comparisons/kilo-code-vs-cline), comparison page.  
* **Columbia E6998 2026**: Junfeng Yang, COMS E6998 Build an Agent Startup, Columbia University, Fall 2026, [assignments page](https://www.cs.columbia.edu/~junfeng/26fa-e6998/assignments.html).  
* **Feng et al. 2025**: Kevin Feng, David McDonald and Amy Zhang, [Levels of Autonomy for AI Agents](https://arxiv.org/abs/2506.12469), arXiv 2506.12469, 14 June 2025\.  
* **Fortune Davos 2026**: Fortune, [report on Satya Nadella at Davos](https://fortune.com/2026/01/20/is-ai-a-bubble-satya-nadella-microsoft-ceo-new-knowledge-worker-davos-fink/), 20 January 2026\.  
* **Gauntlet AI**: Gauntlet AI, [program page](https://apply.gauntletai.com).  
* **Gorman 2025**: Jason Gorman, [Comprehension Debt: The Ticking Time Bomb of LLM-Generated Code](https://codemanship.wordpress.com/2025/09/30/comprehension-debt-the-ticking-time-bomb-of-llm-generated-code), Codemanship, 30 September 2025\. The earliest use of the term found.  
* **Grace et al. 2026**: Grace, Hadfield, Olivares and De Jonghe, [Demystifying evals for AI agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents), Anthropic Engineering, 9 January 2026\.  
* **HAL 2025**: Sayash Kapoor and others, [Holistic Agent Leaderboard](https://arxiv.org/abs/2510.11977), arXiv 2510.11977, 2025\.  
* **Huntley 2025**: Geoffrey Huntley, [Ralph Wiggum as a "software engineer"](https://ghuntley.com/ralph/), 14 July 2025\. The origin of "back pressure" for agent loops.  
* **IEEE 610.12 1990**: [IEEE Standard Glossary of Software Engineering Terminology](https://www.nist.gov/document/ieee-standard-glossary-software-engineering-terminology), IEEE Std 610.12-1990. Superseded by ISO/IEC/IEEE 24765:2017; whether 24765 words correctness the same way was not checked.  
* **Jev router**: OpenRouter, [Jev router documentation](https://openrouter.ai/docs/guides/routing/routers/jev-router).  
* **Kapur 2026a**: Manish Kapur, [Code is abundant, confidence is a formula](https://dev.to/dailycontext/code-is-abundant-confidence-is-a-formula-gn6), DEV (Daily Context), 12 October 2026\. The first place the equation appears in its short form.  
* **Kapur 2026b**: Manish Kapur, [What is an agentic software factory?](https://www.sonarsource.com/resources/library/what-is-an-agentic-software-factory/), Sonar, 2 November 2026\.  
* **Krakovna et al. 2020**: Victoria Krakovna and others, [Specification gaming: the flip side of AI ingenuity](https://deepmind.google/blog/specification-gaming-the-flip-side-of-ai-ingenuity/), DeepMind blog, 2020\.  
* **Kulal et al. 2019**: Sumith Kulal and others, [SPoC: Search-based Pseudocode to Code](https://arxiv.org/abs/1906.04908), NeurIPS 2019\. The first use of pass@k; not opened.  
* **Lee & See 2004**: John D. Lee and Katrina A. See, [Trust in Automation: Designing for Appropriate Reliance](https://doi.org/10.1518/hfes.46.1.50_30392), Human Factors 46(1):50–80, 2004\.  
* **McCarthy 2026**: Justin McCarthy, [Software Factories And The Agentic Moment](https://factory.strongdm.ai/), StrongDM, 6 February 2026\. The earliest definition of an agentic software factory found.  
* **Mohan interview**: Google, [interview with Varun Mohan on Google Antigravity](https://blog.google/innovation-and-ai/technology/developers-tools/google-antigravity-varun-mohan/), Google blog.  
* **Muir 1987**: Bonnie M. Muir, "Trust between humans and machines, and the design of decision aids", International Journal of Man-Machine Studies 27(5–6):527–539, 1987\. Earlier work on calibrated trust that Lee & See 2004 builds on; not opened.  
* **Naylor 2026**: Brooks Naylor, [What is zero-trust verification in software delivery?](https://www.sonarsource.com/resources/library/zero-trust-verification-in-software-delivery/), Sonar, 29 September 2026\.  
* **NIST AI RMF 2023**: NIST, [Artificial Intelligence Risk Management Framework (AI RMF 1.0)](https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.100-1.pdf), NIST AI 100-1, January 2023\. Quotes ISO 9000:2015 on validation and ISO/IEC TS 5723:2022 on reliability; the ISO standards themselves were not opened.  
* **NIST CSRC glossary**: NIST Computer Security Resource Center, [glossary entry for verification](https://csrc.nist.gov/glossary/term/verification), quoting ISO 9000\.  
* **Osmani 2026**: Addy Osmani, [Comprehension Debt: the hidden cost of AI generated code](https://addyosmani.com/blog/comprehension-debt/), 14 March 2026\.  
* **Osmani Light and Dark 2026**: Addy Osmani, [Software Factories, Light and Dark](https://addyosmani.com/blog/software-factories/), 20 July 2026\.  
* **Ostroff et al. 2004**: Jonathan S. Ostroff, David Makalsky and Richard F. Paige, Agile Specification-Driven Development, Extreme Programming and Agile Processes in Software Engineering (XP 2004), Springer LNCS, 2004\. The earliest use of the term found; not opened.  
* **Pi**: Armin Ronacher, [blog post on Pi](https://lucumr.pocoo.org/2026/1/31/pi.md), 31 January 2026\.  
* **Pi Jev extension**: [pi-jev-router](https://pi.dev/packages/@caph42/pi-jev-router?name=pi-tasks), Pi package registry.  
* **Pragmatic Engineer 2026**: The Pragmatic Engineer, [newsletter issue, November 2026](https://newsletter.pragmaticengineer.com/p/software-engineering-after-code-becomes).  
* **Rabanser et al. 2026**: Stephan Rabanser and others, [study of AI agent reliability](https://arxiv.org/abs/2602.16666), arXiv 2602.16666, 2026 (ICML 2026).  
* **Shapiro 2026**: Dan Shapiro, [The Five Levels: from Spicy Autocomplete to the Dark Factory](https://www.danshapiro.com/blog/2026/01/the-five-levels-from-spicy-autocomplete-to-the-software-factory/), 23 January 2026\.  
* **Shaukat 2026**: Sonar, [Sonar at AI Engineer New York](https://www.sonarsource.com/company/press-releases/sonar-at-ai-engineer-new-york/), press release, 8 October 2026, announcing Tariq Shaukat's keynote "The Machine that Changed the World, vAI" ([talk page](https://ai.engineer/nyc/2026/talks/sonar)), AI Engineer New York, 14 October 2026\. The earliest publication of the code confidence equation.  
* **SpecDriven origins**: SpecDriven, [Origins of spec-driven development](https://specdriven.com/origins), web page. Traces the term to Ostroff et al. 2004\.  
* **Stanford CS146S**: Stanford University, CS146S The Modern Software Developer, [course site](https://themodernsoftware.dev). Grading weights not confirmed.  
* **Stanford MS\&E 203**: Stanford University, MS\&E 203, [course page](https://web.stanford.edu/class/msande203).  
* **T3 Code**: Flavio Copes, [T3 Code](https://flaviocopes.com/t3-code.md), overview.  
* **τ-bench 2024**: Shunyu Yao and others, [τ-bench: A Benchmark for Tool-Agent-User Interaction in Real-World Domains](https://arxiv.org/abs/2406.12045), arXiv 2406.12045, 2024\. Defines pass^k.  
* **Uesato et al. 2022**: Jonathan Uesato and others, [Solving math word problems with process- and outcome-based feedback](https://arxiv.org/abs/2211.14275), arXiv 2211.14275, 2022\.  
* **Zhang et al. 2019**: Jie M. Zhang, Mark Harman, Lei Ma and Yang Liu, [Machine Learning Testing: Survey, Landscapes and Horizons](https://arxiv.org/abs/1906.10742), arXiv 1906.10742, 2019\.  
* **Zheng et al. 2023**: Lianmin Zheng and others, [Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena](https://arxiv.org/abs/2306.05685), arXiv 2306.05685, 2023\.
```[cite: 1]