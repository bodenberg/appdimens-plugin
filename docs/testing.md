# How each tool is checked

| Tool | Checked with |
|---|---|
| Penpot 2.18 | the tool itself, self-hosted (2026-12-26), and its typings |
| Figma, Pixso | typings and a simulated document |
| MasterGo | typings and a simulated document |
| Sketch | typings and a simulated document |
| Framer | typings and a simulated plugin API |

"Simulated" means `tests/fake`: a small document that follows the rules of the tool's published typings and
documentation, including the ones that bite (fonts must be loaded before a text changes, sizes a layout controls
cannot be set). The bundles in `dist/` run against it as shipped.
Before publishing to a store, go through the list below in that tool.

- **Math**: `npm run conformance` runs the 15,347 shared cases. 238 are about features the plugin does not have
  (physical units, fitting text to a box, window percentages) and are reported as unsupported; the script fails if that number changes.
- **Interface**: `tests/ui.test.ts` opens each built page in Chromium inside a sandboxed frame, as the tools do.
- **Packages**: `scripts/verify-dist.mjs` checks that manifests name files that exist and that no bundle uses the network.

## List for trying it in a tool

1. Open the plugin with nothing selected, then select a layer inside a screen: its name appears.
2. Create previews for a small phone and a tablet. They appear beside the screen, and the screen and the selection stay as they were.
3. Undo once: the previews go away.
4. Use a screen with a component copy, a text with two sizes, a layer pinned to the right and a layout that wraps.
5. Copy a value from the Code tab and paste it elsewhere.
6. Read the tokens, write one mode per screen, and write them again: nothing is duplicated.
7. Switch the tool between light and dark.
8. Close the file and open it again: the settings are still there.
9. In Figma, open Dev Mode and choose AppDimens as the language of the code panel.
