# Design tokens — usage guide

> Source: `tokens.css` · Components: `../styles.css`

The dashboard uses Khiimori's "field guide" identity: sea-salt page (`--bg`), paper
cards (`--surface`), ink text, one indigo accent. Colour carries meaning only: the
status of a session, and in charts which project a bar belongs to. Light and dark
follow the OS unless the user picks one in Settings (`data-theme` on `<html>`).

## Status colours

| Status                                 | Token      | Light     | Dark      |
| -------------------------------------- | ---------- | --------- | --------- |
| Needs you, failed                      | `--warn`   | `#9A3B1A` | `#F0A584` |
| Working                                | `--accent` | `#2A3A8F` | `#9AA9F0` |
| Shipped                                | `--ok`     | `#1E7A55` | `#4CC193` |
| Scheduled, recurring, paused, proposed | `--muted`  | `#5B6670` | `#9AA6B1` |

Each has a `-tint` background for chips and cards (`--warn-tint`, `--accent-tint`, `--ok-tint`).

## Project colours

`--project-1` … `--project-6`, assigned by the project's position in `config/projects.json`.
Use them for chart bars, dots and budget bars only, never for text.

## Type

| Token                          | Use                                           |
| ------------------------------ | --------------------------------------------- |
| `--font-display` (Newsreader)  | screen titles, big numbers                    |
| `--font` (Public Sans)         | body and UI                                   |
| `--font-label` (IBM Plex Mono) | small uppercase section labels, counts, times |

## Rules

- Spacing on the 4 px scale (`--s1` … `--s8`); radius `--r-sm` … `--r-xl`, `--r-pill`.
- Every tap target is at least `--tap` (44 px).
- No emoji as icons: use `<Icon>` (inline stroke SVG).
- Motion is off under `prefers-reduced-motion: reduce`.
