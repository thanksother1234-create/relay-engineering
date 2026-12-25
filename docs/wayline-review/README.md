# Wayline pilot for Relay

The pilot covers the signed-in overview and backlog and their public demo equivalents. The application uses its saved light or dark preference to set `data-mode` alongside `data-product="relay"` on these workspaces. The portfolio, product landing page and other workspace routes retain their existing design.

The byte-for-byte stylesheet is vendored at [`src/vendor/wayline.css`](../../src/vendor/wayline.css) from [Wayline v1.0.0](https://github.com/thanksother1234-create/wayline-design-system/tree/v1.0.0), commit `ee58a18cf8495031c3564672a8fd941142025019`. Its SHA-256 is `0575852a59f83233df446bf4d9e7d4fd411f381f103250406c2e86911b1`. Vite bundles the stylesheet locally.

[`src/wayline-pilot.css`](../../src/wayline-pilot.css) maps Relay’s existing canvas, panel, text and control colors to the token roles. The accent uses Wayline’s Relay indigo in both themes. Backlog table rows use the 10px Relay spacing token and the existing Compact toggle tightens it. Narrow screens show a labeled card layout for the same queue. Statuses retain their text and use separate info, warning, danger and success colors. Relay’s font, logo, navigation and metrics remain the same.

## Before and after

Each comparison shows both themes. Baseline commit `376e704` was captured before the pilot. All screenshots use the built-in fictional demo.

| Surface | Desktop, 1440px | Mobile, 390px |
| --- | --- | --- |
| Overview | [Desktop comparison](overview-1440.jpg) | [Mobile comparison](overview-390.jpg) |
| Backlog | [Desktop comparison](backlog-1440.jpg) | [Mobile comparison](backlog-390.jpg) |

## Verification

The regression suite covers URL-based repository, date, status and priority filters, compact density, navigation, keyboard opening and Escape focus restoration, Markdown, and signed-out workspace isolation. On the fictional demo, axe-core 4.14.1 reported zero violations in 24 scans across the two pages, both themes, and six widths from 320px through 1920px. All 24 combinations kept the page within the viewport and resolved Wayline’s transition duration to zero with reduced motion enabled.

Browser checks use Chromium on Windows. Signed-in provider behavior, Safari, Firefox and screen readers are outside this local check. Backlog #1 and GitHub acceptance #5 remain separate work.

## Rollback

Close the draft to discard the pilot. Following a future merge, revert the pilot commit to restore the prior presentation. The review branch is excluded from Git-based Vercel deployments by name in `vercel.json`.
