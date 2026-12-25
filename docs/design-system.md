# Design system

Use light theme by default and store a dark preference on the device. The CSS variables in `src/styles.css` define surface, text, border, focus and status tokens. Use semantic red for failure, green for verified success, orange for action needed and indigo for navigation and selection. Include text labels on all statuses.

- **Buttons** use a single primary action per working context. Icon-only buttons include a visible native tooltip and an accessible name. Preserve focus rings and mobile hit areas.
- **Panels and KPIs** use brief headings and visible context. Drill-down controls are keyboard-focusable buttons or links.
- **Work tables** display labeled cards on narrow layouts. Persist filters in the URL and return focus to the originating row after closing details.
- **Badges** pair color with text. Show Unavailable when data could not be observed, and explain why at the workspace or detail level.
- **Drawers and dialogs** use the native dialog element and support Escape. Details fill small screens. Navigation stays separate from main content.
- **Charts** show a readable legend, an exact data table and the time window. Timelines show the source timestamp and links for real observations.
