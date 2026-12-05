# Colors

`palette.css` is the single source for UI colors: 11 base colors and 6 shared roles.

- Change the brand color through `--accent`.
- Use `--text`, `--muted`, `--border`, `--surface`, `--surface-deep` and `--page-background` for the interface. The light theme overrides the roles in the same file. `--surface-deep` stays dark for the sidebar.
- Use the base status colors for success, errors, warnings and information. Derive tints, hover colors and transparent shadows with `color-mix()` instead of adding variables for each component or shade.
- `transparent`, `currentColor` and `inherit` are intentional CSS behavior, not additional palette entries.
- Standalone brand image files and browser `theme-color` metadata cannot inherit CSS variables. They are outside the UI stylesheet palette.

Run `npm run check:colors` to prevent literal CSS colors, undefined variables and circular self references from returning.
