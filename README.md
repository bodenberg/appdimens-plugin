# AppDimens for design tools

A plugin for **Figma, Pixso, MasterGo, Penpot, Sketch and Framer** that uses the same math as the
[AppDimens](https://github.com/bodenberg/appdimens) libraries.

> **Languages:** English · [Português (BR)](README.pt-BR.md)

![The preview tab and the code tab of the plugin](docs/images/interface.png)

- **Preview.** Select a screen and pick devices: the plugin draws a copy for each one, scaled as AppDimens will scale it in the app. Your screen is not changed, and anything that no longer fits its parent is listed.
- **Code.** Select any layer to see its sizes as calls of the library you use, such as `9.23.asdp`. The number is not the drawn one: on the screen you drew for, the call gives back exactly the size you drew.
- **Tokens.** Read variables or a token file (DTCG JSON, Tokens Studio, CSS, SCSS), get a theme file for your platform, and write the values back with one mode per screen.

The plugin works offline and sends nothing anywhere.

## What each tool gets

| Tool | Preview | Code | Read tokens | Write tokens |
|---|---|---|---|---|
| Figma | yes | yes, also in Dev Mode's code panel | yes | variables, one mode per screen |
| Pixso | yes | yes | yes | variables, one mode per screen |
| MasterGo | yes | yes | yes | variables, one mode per screen |
| Penpot | yes | yes | yes | token sets and themes |
| Sketch | yes | yes | text styles, or a file | no |
| Framer | no | yes | text styles, or a file | no |

Code is written for Android (Compose, Views, XML), Kotlin Multiplatform, Swift, Flutter, React Native, web CSS, .NET, Qt, GTK, LVGL, Roku and Python.

Adobe XD is not covered: Adobe no longer takes new plugins for it.

## Install

The plugin is not in the tools' stores yet. Build it, or take the `appdimens-plugins` artifact of the latest
[CI run](https://github.com/bodenberg/appdimens-plugin/actions/workflows/ci.yml):

```bash
npm ci
npm run package     # dist/ has a folder for each tool, release/ the same as zip files
```

| Tool | How |
|---|---|
| Figma | Desktop app: **Plugins → Development → Import plugin from manifest…** and choose `dist/figma/manifest.json` |
| Pixso, MasterGo | In the plugin development menu, import `dist/pixso/manifest.json` or `dist/mastergo/manifest.json` |
| Penpot | `npm run serve -- penpot`, then open the plugin manager (Ctrl+Alt+P) and install `http://localhost:4400/manifest.json` |
| Sketch | Double-click `dist/sketch/AppDimens.sketchplugin` |
| Framer | Turn on **Plugins → Developer Tools**, run `npm run serve -- framer`, then **Open Development Plugin** |

Penpot and Framer load a plugin from an address. To share it with a team, put the folder on any static host that
sends `Access-Control-Allow-Origin: *`. If your browser refuses plain `http` for Framer, pass `--cert` and `--key`.

## Use

1. **Drawn for** is the screen your design was made for. It starts as the selected one.
2. Choose a strategy for layout and one for text. `auto` is a good start; the
   [strategy guide](https://github.com/bodenberg/appdimens-dynamic) explains the others. Your own strategies can be pasted as JSON under **More settings**.
3. If the design is in physical pixels, such as 1170 × 2532, the plugin offers to divide it.

Settings are saved in the file, except in MasterGo, where they are saved for each person.

**Copy appdimens.config.json**, at the end of the Code tab, gives the settings file that the
[AppDimens skills](https://github.com/bodenberg/appdimens-skills) read, so an agent writes code with the same choices.

## Limits

- Strokes keep their width. Automatic and percentage line heights follow the font.
- Text whose font is not available to the tool is left as it was, and listed.
- Component copies are detached in the preview so their inside can be scaled. **Keep component copies linked** scales them as one piece instead; Sketch always detaches.
- In Sketch, a text with several sizes takes the size of its first letter.
- Android XML and LVGL take whole numbers only, so their values are rounded.
- A custom strategy whose factor depends on each value (value limits, or a formula that is not proportional) cannot be converted back from a drawn size. The plugin says so instead of guessing.
- Fractional calls such as `9.23` in .NET need a version of AppDimens.Net newer than 3.6.1.

What was tried in the real tools and what only against their APIs is in [docs/testing.md](docs/testing.md).

## Development

```bash
npm run check          # types, tests (they build dist/ first) and the contents of dist/
npm run conformance    # the shared AppDimens cases
npm run sync           # copy the math again from the pinned commits
```

`src/core` knows nothing about any tool: it turns a tree of layers into a plan. `src/hosts` has one file for each tool,
`src/ui` the interface they share, and `src/vendor` the AppDimens math, copied from
[appdimens-web](https://github.com/bodenberg/appdimens-web) and
[appdimens-skills](https://github.com/bodenberg/appdimens-skills) and never edited here.

## License

[Apache 2.0](LICENSE)
