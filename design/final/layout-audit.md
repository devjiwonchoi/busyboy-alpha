# Layout audit: current app on origin/main (143081f) vs the shared layout

Target convention (see primitives.css):
- **AppShell** (.app-shell): safe-area top/bottom, one content column (.column) with a fixed max-width (720px, 1120px for the Tasks two-pane) and a gutter per breakpoint (16 / 24 / 32px). Bottom icon nav on mobile/tablet; at >=1024px it becomes a 72px left rail.
- **PageHeader** (.page-header): one 56px bar = [optional back chevron + parent label] | [optional small centered label] | [at most one right icon action]. Below it, on pages that have a large title, a .page-title-row with the Title (28/32, 600). Same height, padding and gutter on every screen (check.cjs verifies this).
- **Subpage**: every pushed page = AppShell + PageHeader(back + parent label, Title) + body sections + optional sticky action + nav. Detail, evidence, session and settings all use it.

## Pages and deviations

| # | Page / route | File:line | What differs today |
|---|---|---|---|
| 1 | Global header, all app routes | src/components/app-header.tsx:21-24 | Shared 56px bar exists, but it is the only shared piece. Title is a centered 17px label, not the page Title. Back is text "‹ Label" on some views and an icon-only chevron on others (iconOnly). |
| 2 | Global header icons | src/components/app-header.tsx:31-45, 68-86 | Back chevron and gear are custom stroke SVGs (stroke 1.8, 24px / 22px), not Phosphor. Back glyph on text variant is the character "‹" at 22px (line 51-53). Gear is 22px, outside 16/20/24. |
| 3 | Header back logic | src/components/chat-app.tsx:1439 | `showHeaderBack = pushed && !topLevelPage && view !== "detail"`: task detail is excluded from the shared back, so it draws its own. |
| 4 | Header title logic | src/components/chat-app.tsx:1440-1453 | Title is "" for tasks, detail, project, check and session, so those pages have no header title and put their own heading in the body. Settings, password, memory, usage, capabilities show the title in the bar and again as a large h1 in the body (duplicate titles). |
| 5 | Header back style switch | src/components/chat-app.tsx:1525 | `iconOnly={view === "check" || view === "session"}`: evidence/session get an icon-only back, other pushed pages get "‹ Label". |
| 6 | Shell width | src/components/chat-app.tsx:1518 | Outer shell column is max-w 960px, while inner pages use 540 / 720 / 760px. No single content column. |
| 7 | Chat (/) | src/components/chat-app.tsx:1519-1526, 1549 | Uses AppHeader with "BusyBoy". Message column max-w 720px. Composer and strip use their own widths (below). |
| 8 | Tasks (/tasks) | src/components/tasks-page-list.tsx:257-259 | No PageHeader title. Own h1 "Tasks" 28px in the body, column max-w 540px, px-5 pt-4 pb-8. Toggle sits beside the h1. |
| 9 | Task detail (/tasks/[id]) | src/components/task-detail.tsx:202-204 | Own back row: PageBackLink "Tasks" in a px-5 pt-4 wrapper, in addition to the global header. |
| 10 | Task detail title | src/components/task-detail.tsx:209, 222-223 | Column max-w 760px, px-6 on mobile. h1 28px weight 750 (not 600), md:36px. |
| 11 | Task detail sticky action | src/components/task-detail.tsx:561-562, 582-583 | Sticky area px-6 py-2, inner max-w 760px, two-column grid gap-2.5 (10px, off the spacing scale). |
| 12 | Task missing state | src/components/chat-app.tsx:1802 | Bare PageBackLink, no wrapper spacing, no title. |
| 13 | Evidence (/tasks/[id]/checks/[checkId]) | src/components/check-evidence.tsx:251, 406 | Uses SubpageShell, but the back is the global header's icon-only chevron. Fullscreen screenshot viewer has its own header: h-12, px-3, "×" and "↓" text glyphs (406-420). |
| 14 | Session (/tasks/[id]/steps/[stepId]) | src/components/step-session-view.tsx:205, 384 | Same as evidence: SubpageShell plus a separate fullscreen viewer header h-12 px-3 with text glyphs. |
| 15 | Subpage template | src/components/subpage.tsx:31-41 | Body px-5 pt-2 md:px-10 md:pt-4, max-w 720px. Title 28px bold. Back props exist in the type but the back is rendered by the global header, so back placement is split across two components. Sticky action px-5 py-3. |
| 16 | Project detail (/projects/[id]) | src/components/project-detail.tsx:107-108, 138-139 | PageBackLink only on md+ (hidden on mobile, where the global header shows back). Column max-w 720px, h1 32px md:40px. |
| 17 | Projects (/projects) | src/app/(app)/projects/page.tsx | Rendered through ChatApp view; no own header, relies on global header. |
| 18 | Settings (/settings) | src/components/settings-view.tsx:505-506 | No back. Column max-w 720px, px-5 pt-2 md:px-10 md:pt-12 (top padding jumps from 8 to 48px on desktop). h1 34px md:40px. |
| 19 | Password (/settings/password) | src/components/change-password-view.tsx:67-75 | PageBackLink "Settings" only on md+ (hidden px-5 pt-6 md:block). Column max-w 720px, h1 34px md:40px. Mobile relies on global header back. |
| 20 | Memory (/memory) | src/components/memory-view.tsx:66-69 | PageBackLink only on md+. Search input is a pill with a border (line 73), px-4 py-2 toolbar. No large title in body. |
| 21 | Memories (/memories) | src/components/memories-view.tsx:37 | No back link of its own, px-4 py-3, no large title. |
| 22 | Usage (/usage) | src/components/usage-panel.tsx:69-72 | PageBackLink only on md+. Body px-4, no max-width column, no large title. |
| 23 | Capabilities (/settings/capabilities) | src/components/capabilities-view.tsx:153-160 | PageBackLink only on md+. Body px-3, no max-width column, no large title. |
| 24 | Bottom nav | src/components/bottom-nav.tsx:66-68 | max-w 760px, px-4 md:px-10. Pill container with border and rounded-full. Shown on desktop too, where the mockup uses a left rail. |
| 25 | Needs-you strip | src/components/pinned-needs-you-strip.tsx:50, 90 | max-w 760px px-4 md:px-10. Expanded sheet uses rounded-t-3xl and a border. |
| 26 | Chat bubbles | src/components/chat-bubble.tsx:80-83 | User bubble rounded 22px; assistant bubble rounded-2xl with rounded-bl-sm and a border. Radii outside the 2-value set; assistant bubble has a border. |
| 27 | Composer | src/app/globals.css (composer-pill) | Pill radius 999px, 1px border, gap 2px, field padding 0 6px, 15px font. |
| 28 | Sign-in (/sign-in) | src/app/sign-in/page.tsx:5-6 | Outside the app shell: centered max-w-md, p-4, h1 "BusyBoy" text-xl. No AppShell, no PageHeader. Acceptable as a pre-auth screen, but it should still use the tokens and column. |

## Summary of the deviation pattern
- Three back-link mechanisms: global AppHeader back (text or icon-only), PageBackLink rendered by each page (detail always; settings subpages only on md+), and nothing (memories).
- Five content max-widths: 540, 720, 760, 960, max-w-md.
- Six horizontal paddings: px-3, px-4, px-5, px-6, md:px-10, p-4.
- Five large-title styles: 28/600, 28/750, 32, 34, 36/40, plus text-xl on sign-in.
- Top padding differs per page: pt-2, pt-4, md:pt-6, md:pt-12.

## Mockup mapping
| Mock file | PageHeader props |
|---|---|
| chat.html | bar label "BusyBoy", right action Settings |
| tasks.html | Title "Tasks" + Projects/All toggle, right action Settings (desktop detail pane: label "Task", right action overflow) |
| detail.html | back "Tasks", Title, right action overflow (Cancel / Delete) |
| evidence.html, session.html | back "Task", Title (subpage template) |
| settings.html | back to originating page ("Chat" or "Tasks", otherwise "Back"), Title "Settings" (subpage template) |

## Current mockup conventions
- PageHeader uses three slots: left back link or nothing, optional centered text label, and at most one icon in the right slot. Chat and Tasks show Settings on the right.
- Icons are inline SVGs with viewBox 0 0 24 24, stored in icons/. They come from the app's custom components on main; missing equivalents are drawn in the same style.
- Desktop hover state: shots/chat-hover-1280-light.png. Contact sheets: python3 sheets.py.
