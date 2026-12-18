# Submission, pitch & judge preparation
Planning-only narrative. Replace proposed claims with actual implementation and results. Follow briefing instructions and their exact upload format.

## Submission
Official hackathon rules: https://join.kwara.ai/hackathon/
Title (≤80 chars):
PowerBatch: Energy-Aware Production Planning for Nigerian Small Businesses

Draft description (≤600; remove any unimplemented feature before submitting):
PowerBatch helps electricity-dependent Nigerian small businesses schedule customer orders around power availability, energy costs and delivery deadlines. Starting with printing shops in Ilorin, it creates cost-aware production plans, updates them when conditions change, and explains estimated savings and delivery risks. It prioritises on-time delivery and compares same-workload alternatives using deterministic scheduling. AI-assisted development is documented; optional AI order intake turns messages into human-reviewed drafts. The demonstration uses synthetic data.

Submit working prototype OR code repository link, demo video ≤120s, presentation PDF ≤5 slides and title/description. Prefer deploy link plus repo link where form permits. Confirm permissions, file sizes and how judges inspect AI evidence. Save upload confirmation. Do not expose confidential material.

## Deadline-relative runbook
Adapt immediately after briefing. Estimate actual work hours, protect materials time.
- T−4h: P0 verified, optional improvements only if time permits.
- T−3h: stop new features; fix high-priority defects, run checks; push checkpoint.
- T−2h: record demo, review playback and audio; make clean PDF.
- T−90m: confirm title, description, links, access and video format/size.
- T−60m: submit if possible; confirm receipt and leave buffer.
- T−30m: reserved for upload failure, connection or required metadata.
If fewer than 4 hours remain, skip optional features; preserve minimum 45–60 minutes or as much as the schedule allows. Do not violate authorized build hours. If deployment fails, submit reproducible repository if allowed and include local recording. Do not misrepresent a mockup as working software.

## Judging strategy
| Weight | Evidence to show |
|---|---|
| Impact 25% | local user story; same-workload cost and deadlines; honest assumptions; genuine interview evidence if available |
| Building with AI agents 25% | actual agent prompts, review, corrections, tests, commit/log evidence. Not just output screenshots |
| Innovation 20% | deliberate deferral, uncertainty, deadline protection and contingency; not electricity monitoring or generic order manager |
| Feasibility 15% | one working focused use case; reproducible, low dependency, graceful failure |
| Presentation 15% | concise story, clear demo, quantified scenario and transparent limits |

## 2-minute video storyboard
| Time | Screen / narration |
|---|---|
| 0:00–0:15 | Problem: sample printing shop, power outage and delivery commitments |
| 0:15–0:35 | Input three sample jobs; show manual input or AI draft only if built |
| 0:35–1:03 | Generate plan; compare ₦2,700 vs ₦1,200 and 3/3 conditional; show assumptions |
| 1:03–1:28 | Confirm A completed; grid fails; replan remaining, show ₦2,700 and still-feasible deadlines |
| 1:28–1:48 | Actual agent task, human decision/correction, test evidence |
| 1:48–1:58 | Next: pilot with local owners; no claims of actual savings or traction |
Aim 1:55 to allow margin. Record at readable zoom, stable mic, notifications off; no secrets. Use actual interface and results. If optional intake not implemented, show manual entry and state build-agent use. Keep local and accessible backup video, screenshots and PDF.

## Five-slide PDF (outline; create after actual build)
1. Problem — “Unreliable electricity should not mean unreliable profits.” One specific shop story, real evidence if collected; no fake testimonial.
2. Solution — PowerBatch: Orders → Energy constraints → Plan/replan. Screenshot of working product.
3. Impact — side-by-side costs and on-time jobs for same workload; conditional synthetic scenario; disruption fallback. Clear units/limits.
4. Built with AI — agent-directed task → human review → test → corrected result. Actual evidence only.
5. From Ilorin to Nigeria — five-shop pilot hypothesis, measurement and willingness to pay; close with one memorable sentence.

Brand: deep evergreen and warm white; amber generator and blue assumed grid; use accessible contrast and real product screenshots. Avoid dense paragraphs and decorative UI. Label all illustrative data.

## Pitch opener
“Every time electricity goes off, a printing-shop owner must choose between spending money on fuel, delaying a customer or risking lost business. PowerBatch helps them make that decision intelligently.”

## Pitch close
“We cannot guarantee that electricity will return. We can help small businesses make better decisions with what they have. PowerBatch starts in Ilorin, with production plans that protect deadlines and estimate avoidable energy costs.”

## Judge Q&A
- Is this an electricity forecast? No. User-confirmed and explicitly assumed windows; no guaranteed prediction. Replan when reality changes.
- Why isn't this a spreadsheet? The prototype evaluates feasible schedules with explicit deadlines and constraints and recomputes trade-offs on disruption. Compare to actual owner practice in a pilot.
- What is unique? Customer commitments, power uncertainty and cost-aware planning in one workflow, not merely electricity monitoring.
- Why AI? Agent assisted development is central; if built, structured AI order intake saves manual effort while deterministic code handles money/deadlines. Be precise about actual usage.
- How accurate are costs? Estimated from configured hourly rates and duration; excludes startup, maintenance and other expenses. Show same-workload comparison and assumptions.
- What if grid/generator unavailable? Explicit unmet commitments and options; no false promise.
- Can owner work offline? Local calculation and verified local persistence where supported; external AI requires connectivity. No offline PWA guarantee unless implemented/tested.
- Will businesses pay? Hypothesis only. Interview shop owners, compare against manual batching, run an opt-in pilot, then test willingness to pay.
- How scale? Start with single-machine shops; multi-machine scheduling, actual energy data and integrations are future work.
- How did you verify agent work? Cite actual commands, test cases and human-reviewed decisions. Do not invent a correction.
- What is not implemented? Clearly state what was cut and what remains unverified.

## Pilot discovery questions (if time/permission)
Ask 2–3 shop owners about how they currently batch jobs, fuel exposure, missed deadlines, waiting and tariff/cost estimates. Do not pressure them to adopt. Keep notes anonymous; permission for quotations. Do not distract from build time. If not conducted, say validation is next step.

## Competition finish
Keep final repo commit and submission receipt. Be present for finalist announcement and awards. Have local demo, deployed URL, backup video and PDF ready. Avoid last-minute changes after submission unless organizers permit. Ask mentors about incubation and pilot connections; capture contacts with consent.
