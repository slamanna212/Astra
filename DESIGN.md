# Astra design language

Version 1 · December 2026 · Applies to `frontend/src`

This document governs every UI change in Astra. Read it before adding a page, a component or a colour. The visual reference lives in `docs/design/` (`Astra Design Language.dc.html` and `Astra Screens.dc.html`; serve the folder over HTTP, e.g. `python3 -m http.server`, and open them in a browser with `support.js` alongside). Tokens live in `frontend/src/theme.ts` (Mantine) and `frontend/src/styles/tokens.css` (CSS Modules). If this file and the code disagree, fix the code.

---

## 1. Principles

1. **The frame is the bot.** The coloured L (header + navbar) carries the active bot's colour. Nothing inside the content panel uses the bot colour except two sanctioned places (§3.3). You always know which bot you're in. The content stays calm.
2. **Fills group, borders separate.** Grouping comes from surface steps (recess → base → surface → raised). Borders mark the edge of a panel or an input. A bordered box around plain text is not a component. Do not use `Paper withBorder` as a default wrapper.
3. **Colour means state.** Teal = interactive/running, sand = needs you, green = done, red = failed, graphite = idle/queued/cancelled. These meanings never change between pages.
4. **Progress is counted, not guessed.** Anything that runs shows `X of Y steps` from real events. Never a fake percentage, never an indeterminate spinner when a count exists.
5. **Mantine first.** Use a Mantine component with theme defaults before writing CSS. Write a CSS Module only for layout or for what Mantine can't express. Never hardcode a hex. Use theme colours in TSX and `var(--astra-*)` in CSS.

---

## 2. App shell

### 2.1 The chrome frame
- Header 48px (40px on phone) and navbar rail 60px (240px drawer on phone) share `--astra-chrome-bg`.
- The content panel sits inside the L with `border-top-left-radius: var(--astra-radius)` and the existing inset shadow. That shadow is the signature. Keep it.
- The chrome colour comes from the active bot (`applyChromeColor`). Text on chrome uses `--astra-chrome-text`. Light bot colours flip to dark ink automatically. Never put a fixed white on chrome.

### 2.2 Header layout
`[burger/back] [mark] Astra / Section` · `[search]` · `[context action]`

- **Left:** On phone inside a detail view (a chat, a skill, a cron job), the burger becomes a back chevron.
- **Centre:** Search (⌘K). It's an icon only on phone.
- **Right:** The **context action**, one white button. Nothing else goes on the right. Logout moves to the profile menu (§2.4).

### 2.3 Context action button
- One per route. It is the single most likely "create" or "act" verb for that page.
- Style: `--astra-chrome-active-bg` fill with `--astra-chrome-active-text`, the same pair as the active nav item, so it flips correctly on light bot colours. Height 30, radius `sm`, 13px/600, leading 16px Tabler icon.
- Desktop: icon + label. Phone: 32px icon-only `ActionIcon` with `aria-label` and Tooltip.
- **The fallback is "New chat".** The button is never hidden.
- Routes declare it. Add `action` to `NavItem` / route handle (`{ label, icon, onClick | to }`) and let `AppLayout` read it from the matched route. Pages must not render their own header-level primary button.

| Route | Desktop | Phone |
|---|---|---|
| Chats (list) | New chat | New chat (icon) |
| Chat open | New chat | Chat options: opens a sheet with Activity display, Artifacts from this chat, Export, Rename |
| Task center | New chat | New chat |
| Artifacts & review | Save revision (Artifacts tab) / New review (Review tab) | same, icon |
| Browser | Open active chat; falls back to New chat when idle | same |
| Capabilities | Refresh MCP | Refresh |
| Scheduled tasks | New scheduled task | New (icon) |
| Skills | New skill | New (icon) |
| Bots | New bot | New (icon) |
| Files | Upload | Upload (icon) |
| Memories, Insights, Logs, Settings | New chat | New chat |

### 2.4 Profile menu (replaces header logout)
- Navbar footer: the existing status card becomes a `Menu` trigger. It shows the bot avatar, the bot name and the agent online dot. On the rail it's just the avatar with the status dot.
- Menu contents: Switch bot (roster), Settings, Divider, Log out (`color="red"`).
- On phone the same items sit at the bottom of the drawer.

### 2.5 Navigation
- Every nav item is top-level. Task center stays one click away.
- There are three groups, separated by a 28px hairline (`--astra-chrome-border`, 6px vertical margin):
  - **Work:** Chats, Task center, Artifacts & review
  - **Agent:** Scheduled tasks, Skills, Memories, Bots, Capabilities
  - **System:** Browser, Files, Insights, Logs
- Grouping is data-driven (`group` on each `NavItem` in `layout/navItems.ts`) so it can be rearranged without touching the layout.
- Settings leaves the nav and lives in the profile menu (§2.4). The existing profile filters still apply: Capabilities is default-only, and Memories is hidden on Work.
- On the 240px drawer each group gets a label. No headers on the rail. Rail items are 42×38 with a 6px radius and a 20px icon at 1.6 stroke.
- A nav item may show a count badge only for things that need the user, as an 8px sand dot (e.g. the Task center waiting count). Never for totals.

---

## 3. Colour

### 3.1 Surfaces (dark)
| Token | Hex | Use |
|---|---|---|
| `--astra-recess-bg` | #090B0D | transcript, sunk scroll wells |
| `--astra-bg` | #0E1013 | page background inside the panel |
| `--astra-surface` | #171B20 | cards, inputs, list groups |
| `--astra-surface-raised` | #1E232A | user bubble, hover on surface, selected chip |
| `--astra-border` | #272C34 | panel and input edges only |
| `--astra-divider` | #1F242B | rows inside a surface |

**Rule:** step up one surface per nesting level. Never put a border and a fill change on the same edge.

Light mode wasn't mocked. It follows the same surface roles with the light values in `tokens.css` (`--astra-surface-raised` light = `#EEF0F2`).

Status tints: `--astra-primary-soft` (teal), `--astra-accent-soft` (sand), `--astra-ok-soft` (green), `--astra-danger-soft` (red). Card footers and table headers use `--astra-surface-footer` (graphite-8 in dark).

### 3.2 Status: one map, used everywhere
| State | Mantine color | Token | Badge |
|---|---|---|---|
| running | `teal` | `--astra-primary` | dot pulses |
| waiting (needs you) | `sand` | `--astra-accent` | solid dot |
| done / completed | `green` | `--astra-ok` | check |
| failed | `red` | `--astra-danger` | × |
| queued | `graphite` | `--astra-text-dim` | hollow dot |
| cancelled / ended | `graphite` | `--astra-text-disabled` | square |

This lives in one module: `lib/status.ts` (`STATUS[status] → { color, label, icon }`). Never use Mantine's `orange`, `blue` or `yellow` for a status. (Session types are not states and have their own hues, §3.4.)

### 3.3 The bot colour inside content
Only two places:
1. The user's own chat bubble, if the user picks "Bot colour" bubbles in Settings (§6.1).
2. The 2px selected-row rail in the session list.

Everything else uses teal for interaction.

### 3.4 Session types: one hue each
Session sources (types) are not states, but they do get their own hue so they read apart at a glance on the session-row dot, `SourceBadge` and the type filter. One module: `lib/sources.ts` (`sourceColor(source)`, a Mantine colour name, drawn at shade 6).

| Source | Mantine color |
|---|---|
| webui | `green` |
| cli | `blue` |
| tui | `pink` |
| discord | `discord` (brand blurple) |
| subagent | `violet` |
| cron | `lime` |
| oneshot / unknown | `graphite` |

Rules:
- A type hue never equals the running (`teal`) or needs-you (`sand`) colour, nor `red` (failed). `yellow`, `orange`, `grape` and `cyan` stay unused (too close to sand, red or teal). `blue` is allowed **only** as the `cli` type hue, never for status or interaction.
- When a session has a live turn, the state colour replaces the type hue on its dot (effect in §7). The user must always be able to tell "what kind" from "what's happening".

---

## 4. Type
IBM Plex Sans / IBM Plex Mono (self-hosted via `@fontsource`). The theme scale is already set. Use it, don't inline sizes.

| Role | Mantine | Size/weight |
|---|---|---|
| Page title | `Title order={2}` | 19/600 |
| Section title | `Title order={4}` | 14/600 |
| Eyebrow / label | `.astraLabel` | Mono 10.5, 0.1em, uppercase |
| Body | `Text` | 14 (chat follows `--astra-chat-font-size`) |
| Meta | `Text size="xs" c="dimmed"` | 11–12 |
| IDs, durations, counts | `ff="monospace"` + tabular nums | 11–12 |

Use `Title order={1}` only on the login page. Raw IDs (session, turn, sha) are mono, truncated to 8 characters with a copy button (`components/ui/ShortId`). They are never a primary label.

---

## 5. Components
Each one is a thin wrapper over Mantine in `frontend/src/components/ui/`. A new page is assembled from these.

| Component | Built from | Rule |
|---|---|---|
| `PageHeader` | `Group` + `Title order={2}` + `Text c="dimmed"` | Title, one-line description, optional right-side *secondary* controls (segmented filter, refresh). Never a primary button (that's the context action). Sticky, `--astra-bg`, bottom divider on scroll. |
| `Section` | `Stack` + `.astraLabel` + count `Badge` | Label + count, then content. No Paper around it. |
| `ListGroup` / `ListRow` | `Paper` (surface, **no border**) + `UnstyledButton` rows | Rows split by `--astra-divider`. Row: status icon · title (600) · meta line (dimmed) · trailing slot (StepProgress mini, time, chevron). Height ≥ 52 (≥ 56 on phone). The whole row is the link. |
| `StatusBadge` | `Badge variant="dot"` with the colour from `lib/status` | Sentence case label. |
| `StatusIcon` | Tabler icon / dot from `lib/status` | The leading icon of a row. Running pulses. |
| `StepProgress` | `Progress.Root` + `Progress.Section` per status, or segments when ≤ 24 steps | See §5.1. |
| `Notice` | `Alert variant="light"` with the status map colour, `radius="md"` | Only for things the user must act on or understand. Not for empty states. |
| `EmptyState` | `Stack align="center"` + icon in a 40px raised circle + one sentence + optional button | Replaces bare "No X yet." text. |
| `KeyValue` | `SimpleGrid cols={{base:1, sm:2}}` of label/value pairs | Replaces runs of `Text>Label: value</Text>`. |
| `Inventory` | `Accordion variant="separated"` + `Pill` list | Replaces raw `<details>` + comma-joined strings. |
| `Metric` | `.astraLabel` + 22/600 tabular number | Only when the number drives a decision. |
| `ShortId` | mono `Text` + `CopyButton` | Raw ids: 8 chars, copyable. |
| `SplitPage` | `PageHeader` across the top + 330px list column + detail | Every list/detail page (Scheduled tasks, Skills; Artifacts is the reference mock). Search pinned above the list; rows in `ListGroup`s, grouped by `Section` when there are categories. On phone: the list, or the detail once one is selected. |

### 5.1 StepProgress: the "X of Y steps" pattern
- Text: `8 of 11 steps` (mono numbers), then `· 2 running · 1 failed` only if non-zero.
- Bar: green done, teal running, red failed, graphite-5 pending. Segments 4px tall, 2px gaps, radius 2, at most 28px wide each and left-aligned, so a short turn doesn't stretch across a wide bar. Above 24 steps, switch to continuous sections.
- Sizes:
  - **inline**: title + text + bar, inside the live turn.
  - **dock**: pinned above the composer while running, 36px tall, with a chevron that scrolls to the activity. The dock is the only running indicator on the composer.
  - **mini**: 48px bar + `8/11` for list rows (chat list, Task center, Browser cards).
- The step count can grow. Animate the denominator change with a 120ms fade. Never animate backwards.
- Delegated subagents count as their own steps (one per child, state from the child's lifecycle); the `delegate_task` wrapper call itself is not counted separately. Completed children stay in the count as done.

### 5.2 Buttons
- Per view: one `filled` primary at most, which is usually the context action. `light` for secondary, `subtle` for tertiary, `default` only inside forms.
- Destructive buttons use `color="red" variant="light"`. Filled red only appears in the confirm modal.
- Text links (`Anchor`) only inside sentences. Use a button or a row for navigation targets.

---

## 6. Chat

### 6.1 Bubbles
- The user message is a **solid raised surface** (`--astra-surface-raised`, no border, radius `14 14 4 14`, text `--astra-text`). No transparent tints.
- Settings → Chat → "Your messages": `Neutral` (default) | `Bot colour` | `Edge rule`. Bot colour uses `--astra-chrome-bg` / `--astra-chrome-text`. Edge rule has no fill: the text is right-aligned with a 2px `--astra-chrome-bg` right border and 12px right padding.
- The assistant has no bubble. It's text on the recess with the avatar gutter.

### 6.2 Activity: the step card
Tool activity renders as **one step card per activity group**:
- The card is `--astra-surface`, radius 10, with no border.
- Header row (10px 14px): status dot or check · group title 13/600 · `8 of 11` (mono 11) · StepProgress bar (110px) · collapse chevron.
- Tool rows below the header: a grid of `14px auto minmax(0,1fr) auto` with 10px gaps, padded 8px 14px, separated by a 1px `--astra-divider` top border. Each row is status icon · tool name (13/500, `--astra-text`) · target (mono 11.5, dim, ellipsis) · duration (mono 11, dim).
- Status lives on the icon only: green check, red ×, teal dot for running. A running row gets a faint teal row fill (`--astra-running-row`), and its duration turns `--astra-primary-text`. A failed row shows the short error word (`forbidden`) in danger colour in place of the duration.
- The card shows the last 6 rows. Earlier rows collapse into a "+N earlier steps" row.
- **Repeated tools collapse into runs.** Consecutive calls to the same tool become one row: `read_file ×63 · 14s`, with `· 2 failed` in danger colour if any failed. Command tools (`toolCategory() === 'command'`: `terminal`, `execute_code`, `bash`, `exec_command`, `process`) are the exception: they never fold, so each command call keeps its own row with its command preview in Standard mode.
- When a finished saved turn is collapsed, its group is one line: check · `4 steps` · tool names (mono) · total duration · chevron.
- Activity display (Clean / Standard / Diagnostic) is a `SegmentedControl` in the chat header on desktop and in the Chat options sheet on phone. Settings → Chat sets the default; the header choice is a per-chat override.
  - **Clean**: a single summary line (`11 steps · 1 failed · 12.4s ›`) and the answer.
  - **Standard**: a collapsed step card that keeps failed rows visible.
  - **Diagnostic**: an expanded step card. Each row shows ARGS and RESULT blocks (mono 11.5 on `--astra-bg`).

### 6.3 Composer
- Solid `--astra-surface`, 1px `--astra-border`, radius `lg`. The focus ring is the only state border.
- **No animated glow, scan or pulse on the composer.** Running state is shown by the StepProgress dock and the Stop button.
- The send-mode menu (Steer / Queue / Interrupt) stays on the split button.
  - Each item has a title and a one-line description: "Fold it into what I'm doing now", "Send when this turn finishes", "Stop now. Completed steps stay done."
  - Interrupt is in danger text, below a divider. The current default shows a check.
  - The default is set in Settings → Chat → "While the agent is working, Enter will".
- Queued messages show as a chip above the dock: `QUEUED` label · text · ✕.
- While running, the placeholder names the mode: "Steer this turn…".

### 6.4 Waiting for the user
Question and approval prompts are `--astra-surface` cards with a sand dot and a sand mono label (`QUESTION` / `APPROVAL NEEDED`).
- **Question options** are `--astra-surface-raised` buttons. The selected one gets a 1px inset teal ring.
- **Approvals** show the exact command in a mono block on `--astra-bg`, with three buttons: `Approve once` (filled), `Allow for this chat` (light), `Deny` (subtle red).
- The live status line turns sand: "Waiting for your answer · 0:48".
- A reply shown from the live stream but not yet confirmed in saved history is a sand Notice with Retry. A failed turn is a card with "Resume from checkpoint", which prefills the composer.

### 6.5 Rich cards (workspace/cards.ts)
All card kinds share one frame:
- `--astra-surface`, radius 10, no border.
- **Header:** 28px kind icon tile (`--astra-surface-raised`, radius 6, Tabler icon 15) · title 13/600 · meta 12 dim (`source · tool · N rows`) · optional status pill on the right.
- **Body:** depends on the kind (below).
- **Footer:** `--astra-surface-footer` strip with a divider on top. It holds the selection count and Clear on the left, and CSV (subtle), Open as document (subtle) and the follow-up action (`light`, with the count, e.g. `Investigate 2`) on the right.

Body per kind. Anything not listed falls back to the table.

| Kind | Body |
|---|---|
| `deployment` (homelab apps) | Filter input, then rows of checkbox · name + mono namespace · health dot + word · sync word · restarts (mono, danger when > 0). Paginated `1–8 of 41`. Degraded count pill in the header. |
| `plan` / `tracker` | Checklist. Done items: green check, dimmed text. Current item: teal ring, `in progress`. Open items: checkbox. The header shows StepProgress (`6 of 9`). Footer primary: `Draft implementation · N`. |
| `decision` | One block per question: question text, then option buttons (raised; the chosen one is filled teal) and `Other…`. The header shows a sand `needs you` pill. Footer: `N of M answered` · `Send answers`, disabled until all are answered. |
| `tests` | Three 22/600 metrics (passed green / failed / skipped) and a 6px proportional bar. |
| `incident` / alerts | Severity pill (critical red / warning sand) · alert name · mono detail line. Danger icon tile. |
| `chart` | Horizontal bars: mono label · 8px bar on `--astra-bg` · value. Teal by default, status colour over threshold. Metric switcher as a SegmentedControl in the header. |
| `comparison` | With at least one numeric criterion column, charts one criterion at a time exactly like `chart`: horizontal bars (mono label · 8px bar · value), Metric switcher as a SegmentedControl in the header, Reference selection. Without a numeric column, falls back to the table. |
| `opentodo` | Round checkboxes · title · due/overdue pill. Footer: `Plan selected tasks`. |
| `home_assistant` | 4-column tiles (`--astra-surface-raised`, radius 8): name 11 dim, state 15/600 (sand = on, green = locked/ok, dim = off), detail 11. |
| subagents (`SubagentList`) | Rows: status icon · goal + live activity (mono, teal) or summary · mini StepProgress · `Open`. The header shows `1 of 3` and "child reports aren't independently verified". |
| `review` | PR tile · title · mono `head → base` · diffstat · decision bullets · `Review changes` (filled) · `N files`. Opens Review prefilled. |
| `sources` | See §6.6. |
| fallback table | Mono uppercase 10px header on `--astra-surface-footer` · hairline rows · status words in the status colour · checkboxes only on hover/selection. |

Artifacts saved during a turn show as chips under the reply: file icon · name · mono `v3`.

### 6.6 Research
- Research progress is shown **once per turn**, in the Sources card below. Step cards never repeat Search / Extract / Synthesize counts; they carry only a blocked-research or not-enough-evidence `Notice` when a research tool reports one.
- Turn-level cards (Sources and other projected cards) sit in the assistant content column, past the avatar gutter, so their edges and width match the step cards exactly.
- **Sources card:** one fixed-footprint §6.5 frame per turn. Update Search (unique pages), Extract (read / failed) and Synthesize (cited) in place. Use StatusIcon, StepBar for extraction coverage, and up to four overlapping local site marks with an overflow count. Never fetch favicons from external hosts. View sources opens a right drawer (full width on phones), not an inline table. Keep search, status filter, pagination, selection, compare, document and export inside it. Show cited entries first; a citation opens its evidence first with the excerpt expanded without scrolling chat.
- **Drawer:** rows of citation number (mono teal; `–` if not cited) · title + domain · provider tag (`degoog`/`exa`/`firecrawl`, mono 10 on `--astra-border`) · stage (`Read 4.8k` in green, `Wall`/`Short` in danger). The cited row that's hovered or active gets a teal row tint.
- **Inline citations** are 18px mono chips (`--astra-surface-raised`, teal text). Hovering highlights the source row. The active citation is filled teal.
- **States:** blocked as private → sand Notice. Insufficient evidence → red Notice. Compare mode → 2-column excerpt card with character counts.
- Excerpts are always treated as untrusted quoted data. Follow-up actions draft a message; they never act directly.

### 6.7 Many steps
- ≤ 24 steps: one segment per step.
- More than 24: proportional `Progress.Section`s (done, failed, running, pending). Failed and running sections have a 3px minimum width.
- The list collapses repeats (§6.2) and shows the last 6 rows. Diagnostic expands everything.

---

## 7. Motion
- 120ms `cubic-bezier(.2,.6,.3,1)` for state, 240ms for entry. Only `opacity` and `transform`.
- Allowed loops: the running dot pulse and the "thinking" shimmer. Nothing else loops.
- **Exception — session-list live dot** (requested so live chats stand out): a running row's dot grows to 9px with a teal ring that ripples outward to 2.3× (transform + opacity, 1.6s); a needs-you row's dot has a steady sand halo and breathes slowly (opacity, 2.4s). Both rows get a faint left-edge wash of the state colour. Reduced motion keeps a static outer ring (running) / halo (needs you). Row height never changes.
- Everything respects `prefers-reduced-motion`.

---

## 8. Layout & responsive
- The page content column is `maw={1000} mx="auto"`, padding `lg` (desktop) / `md` (phone). Chat keeps `--astra-chat-content-w`.
- Breakpoint `sm` (48em). On phone: tables become `ListRow`s, button groups stack full width, and hit targets are ≥ 44px.
- Never `Group grow` more than two form fields on one line. Forms are a single column on phone.
- On phone the app header names the page, so `PageHeader` hides its title row and keeps only its controls.
- Tabs under a page title sit in `PageHeader below`: underline style, 13px, the active tab 600 with a teal underline, no background. Log file names use mono.
- Detail panes (a task, a skill) open with an 18/600 name, then a row of `StatusBadge`s plus mono meta (`ShortId`, category), with secondary actions on the right (`light` or `subtle` buttons, never filled; the filled primary is the header context action).
- Grouped fields are a `Section` eyebrow over one borderless surface (`--astra-surface`, radius 6, 16px padding). No bordered `Card`/`Paper` and no `Title` inside a card.
- Problems the user must know about go at the top of the detail as a `Notice` (e.g. "Failed 2 times in a row" with the last error), not as a row of red badges.
- Tool views that need the full height (Logs, Files) keep a `PageHeader` at the top, then content on a surface inset from the edges. Log lines get a bar only for warnings (sand) and errors (red); INFO is unmarked and DEBUG is dim.
- Empty detail panes use `EmptyState` ("No task selected" plus one sentence), never bare "Select a …" text.

---

## 9. Checklist for any new UI (PR template)
- [ ] Uses the components in §5. No new bordered `Paper` used as a wrapper.
- [ ] The route declares its context action (or accepts New chat).
- [ ] Status colours come from `lib/status`, type hues from `lib/sources`. No `orange`/`yellow`; `blue` only as the cli type hue.
- [ ] Anything long-running shows `StepProgress`.
- [ ] The empty, loading (`Skeleton`, not bare `Loader`) and error states are designed.
- [ ] Raw IDs are mono, truncated and copyable. They are never the headline.
- [ ] Checked at 375px and 1440px, dark first.
- [ ] No hex literals. No new keyframes without a §7 justification.

---

## 10. Standing conventions
- Machine-produced text (timestamps, ids, counts, costs, model names, schedules) is mono, small and dimmed.
- Categorical charts (Insights multi-series) may use a broader hue set than the status map; single-series bars are teal.
- `Card`/`Paper` never get an explicit `radius="md"`; the theme default applies. Rich cards and step cards use radius 10 via their CSS Module.
- The bot is chosen from the profile menu (§2.4), not from the composer. The composer holds attach, model, effort, compact, context ring and send.
- Approvals show the three spec buttons. "Always allow this command" sits behind a `⋯` overflow on the card so the capability isn't lost.
- A chat's Activity display override is stored per chat (`astra.chat.displayMode.<sessionId>`, profile-scoped); Settings holds the default. Older `transparent_stream` / `compact_worklog` values migrate to Diagnostic / Standard.
- The session list filters All / Running / Needs you client-side over loaded rows; Running and Needs you show their live counts.
