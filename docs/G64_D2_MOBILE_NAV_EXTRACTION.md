# G64-D2 — Mobile navigation extraction

- Extracts the existing nine-entry mobile navigation into `src/components/MobileNav.jsx`.
- Keeps tab state controlled by `App.jsx` through `tab` and `setTab` props.
- Preserves the existing CSS class `mobileNav` and active-tab styling contract.
- Adds a navigation label and `aria-current` indication for the active page.
- No module behavior, API routes, provider integrations, runtime features, merge or deployment are changed.
- CI and real-device visual validation remain pending.
