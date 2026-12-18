# PowerBatch — Design direction & low-fidelity wireframes
Planning documentation only: no implementation or prebuilt screens. Product audience: busy shop owners on familiar mobile devices. Design for clear action and glanceable numbers, not enterprise analytics clutter.

## Creative concept: calm, practical, Nigerian SME tool
Name: PowerBatch. Tagline: Power your business. Protect your profits.
Visual metaphor: two stacked blocks or adjacent time slots, with a small lightning notch indicating energy-aware batching. Use a simple wordmark and one recognizable icon; avoid generic robot/AI sparkles dominating the brand. No stock imagery needed in the working dashboard; the product is a focused utility. Real shop photography (permission or appropriate licensing) can be used in the pitch deck if available, not necessary for MVP.
Mood: deep evergreen + warm off-white + distinct amber for generator activity, calm emerald for verified success, neutral gray for uncertainty. Use color plus text/icon; never color alone to convey risk.
Voice: plain Nigerian English, action-oriented, no inflated AI jargon or unverified forecasts.

## Design tokens (proposed)
| Token | Hex | Use |
|---|---|---|
| Canvas | #F5F7F4 | Page background |
| Surface | #FFFFFF | Cards, forms |
| Ink | #14251F | Primary text |
| Muted ink | #50645A | Secondary text |
| Strong brand | #12362B | Navigation, headers |
| Primary action | #17664A | White-text buttons |
| Primary hover | #115139 | Button hover |
| Brand accent | #C9ECA4 | Decorative accent on dark brand |
| Border | #DCE5DF | Panels, dividers |
| Grid confirmed | #146447 | Text/icon on pale #E5F5ED |
| Grid assumed | #1D4E89 | Text/icon on pale #E9F0FB, dashed outline |
| Generator | #8A4B10 | Text/icon on pale #FFF1DE |
| Unknown | #55615C | Text/icon on #EDF1EF |
| Danger | #A52A2A | Text/icon on pale #FDEBEB |
| Focus | #2463A3 | Visible focus ring |
| Disabled | #E8ECE8 | Disabled fill, retain legible label |

Avoid using accent lime on white for text. Use semantic states consistently: grid confirmed (solid + label), assumed grid (dashed + “assumed”), generator (amber + “generator”), unknown (gray + label), risk (red + explicit reason).

Typography: system font stack (Inter if already available without network; system UI fallback). Headings 24–32 desktop, 22–26 mobile; body 14–16; labels 12–13. Large KPI figures 28–36 tabular numerals. Minimum touch targets 44px. Spacing: 4/8/12/16/24/32. Card radius 12–16px, control radius 8–10px; barely visible shadows or borders only. Layout max 1200px, 24–32px desktop margin, 16px mobile margin. No heavy animations, gradients or decorative badges. Responsive, keyboard-friendly, clear focus and field labels.

## Information architecture
One primary working page (dashboard/planner) with an integrated orders panel and energy settings drawer or responsive sheet. Optional separate settings page only when necessary. Primary action = Generate plan / Replan. Secondary actions = Add order, Edit energy settings, Reset sample. Do not add unnecessary navigation or registration.
- Desktop: compact top header, two-column workspace (planner 2/3, order queue 1/3); full-width recommendation and risk summary.
- Mobile: single column, action recommendation → metrics → schedule → orders. Add order and settings are sheets or straightforward dialogs; sticky bottom action only if it does not obscure content.

## Desktop wireframe (1440px concept)
```
┌───────────────────────────────────────────────────────────────────────┐
│ [⚡ PowerBatch]  Production planner          [Sample data] [Settings]  │
├───────────────────────────────────────────────────────────────────────┤
│ Today, 18 Dec  ·  9:00 AM              [Power: Unavailable] [Update]    │
│ PLAN YOUR NEXT MOVE                                                   │
│ Run generator for urgent documents now.                               │
│ Shift two flexible jobs to 11:00 assumed grid; review at 11:00.        │
│ [Generate / Replan]                            [View assumptions]     │
├──────────────────┬──────────────────┬─────────────────────────────────┤
│ ₦1,200           │ ₦1,500           │ 3 / 3                           │
│ Planned cost     │ Est. savings     │ On-time (conditional)           │
│ Baseline ₦2,700  │ 60 min avoided   │ [Scenario, not guarantee]       │
├─────────────────────────────────────────────┬─────────────────────────┤
│ Production timeline                         │ Orders (3)              │
│ 09:00    10:00    11:00    12:00    13:00     │ [+ Add order]           │
│ Grid  [unavailable       ][assumed?  ][?]     │ Urgent documents        │
│ Jobs  [A—gen]             [B-grid][C-grid]    │ Due 10:00 · 30 min      │
│ Legend: generator | confirmed | assumed      │ Handouts                │
│ [Assumed window did not occur]               │ Due 12:30 · 40 min      │
│                                             │ Photocopies             │
│ Plan notes / risks                          │ Due 13:00 · 20 min      │
│ Conditional on grid returning.              │ [Edit] [Mark completed] │
├─────────────────────────────────────────────┴─────────────────────────┤
│ Cost breakdown | Baseline policy | Assumptions/limitations            │
└───────────────────────────────────────────────────────────────────────┘
```

## Mobile wireframe (390px concept)
```
┌────────────────────────────┐
│ ⚡ PowerBatch    [Settings] │
│ Sample data · Today 09:00  │
│ Power: Unavailable [Update]│
├────────────────────────────┤
│ Recommended next action    │
│ Run urgent job now.        │
│ Review at 11:00.           │
│ [Generate / Replan]        │
├──────────────┬─────────────┤
│ ₦1,200       │ ₦1,500      │
│ Plan cost    │ Est. savings│
├──────────────┴─────────────┤
│ 3/3 on time · conditional  │
│ Production plan            │
│ 09:00–09:30 [Generator] A  │
│ 11:00–11:40 [Assumed] B    │
│ 11:40–12:00 [Assumed] C    │
│ [Simulate grid failure]    │
│ Grid window is assumed.    │
├────────────────────────────┤
│ Orders (3) [+ Add order]   │
│ Urgent documents           │
│ 30 min · Due 10:00 [Edit]  │
│ ...                        │
│ Assumptions & comparator   │
└────────────────────────────┘
```
Prefer an ordered vertical plan list on mobile over horizontally scrolling timeline as the only representation. Times and sources remain visible.

## Add order sheet
1. Tabs or segmented buttons: Manual | Paste message (only when AI intake built).
2. Fields: order label, duration in minutes, earliest available time, customer deadline; optional quantity and speed-based suggestion (owner confirms).
3. AI extracts draft fields, displays missing/uncertain entries, and asks the owner to confirm or edit. No automatic commitment; no customer identity.
4. Use inline validation, disabled submission while invalid, safe cancellation.

## Energy settings sheet
- Current planning time, operating horizon.
- Grid availability windows: start/end, confirmed or assumed. Unknown outside defined windows. Do not provide fake live status.
- Generator availability and rate (₦/hour); grid cost rate (₦/hour).
- “Apply & replan” action, show unsaved changes if relevant.
- Explicit scenario controls for sample demonstration (“Confirm grid return”, “Grid failed to return”). Clearly label synthetic mode.

## States to design
- Fresh: sample scenario CTA or add first order.
- Loaded: next action, cost and timeline.
- Conditional: assumed window banner and contingency plan.
- Disruption: “Grid unavailable; plan updated” plus changed cost, schedule and risks.
- Infeasible: amber/red warning listing affected orders, why and alternatives; not a fake success.
- AI unavailable: “Couldn't extract this message. Enter order manually.” Existing work remains usable.
- Empty plan/no power: honest constraints explanation.
- Loading: short nonblocking feedback, ensure no duplicate actions.
- Persistence failure: “Changes may not be saved on this device”; keep working and expose reset/export if feasible.

## Visual acceptance
At desktop and mobile widths, no clipped labels, red/green-only meanings, inappropriate tiny text or accidental hidden critical controls. Use realistic labels/units and consistent time formats. Screen-record the clean sample state and disruption state; test keyboard access and browser zoom. Design priority: clear next action → quantified impact → schedule → order details.
