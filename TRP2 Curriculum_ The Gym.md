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