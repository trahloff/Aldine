# Editor colour themes

The editor's colours can be changed per browser in **Settings → Editor →
Appearance → Editor colours**, next to **Text size** and **Line spacing**.
The choices are stored in the browser (`aldine.editor.theme`,
`aldine.editor.fontSize`, `aldine.editor.lineSpacing` in localStorage), not
in the account.

**Aldine (follows the theme)** is the default: the editor uses Aldine's own
colours and switches with the app's light or dark appearance. Any other
editor theme repaints the text area only (the text, the gutter, the cursor,
the selection, the current line, find matches and Visual mode's widgets);
the toolbar, panels, the find bar, tooltips and menus keep the app's
appearance.

Aldine ships Solarized Light, Solarized Dark, Monokai, One Dark, Dracula and
GitHub Light. Each is one YAML file in [`library/themes/`](../library/themes).

## Adding a theme

A theme is one file, `<id>.yaml` (or `.yml`), in the server's themes folder:
`themes/` in the install, `/srv/themes` in the image, or wherever
`THEMES_DIR` points. The file name is the theme's id: lowercase letters,
digits and dashes, at most 48 characters, and not `default`. The server reads
the folder once at start, so restart the app after adding a file. To keep the
built-in themes when you set `THEMES_DIR`, copy their files into your folder.

```yaml
# Paper. Palette: my own. License: CC0.
name: Paper
kind: light
editor:
  background: "#fbf8f0"
  foreground: "#2b2b2b"
  cursor: "#2b2b2b"
  selection: "rgba(43, 98, 233, 0.2)"
  active-line: "rgba(0, 0, 0, 0.04)"
tokens:
  command: "#3b4a8c"
  comment: "#8a8a80"
  string: "#7d5b34"
  label: "#2f7d4f"
```

Quote colours that start with `#`: YAML reads an unquoted `#` as the start of
a comment. Please note the palette's source and license in a comment at the
top of the file, as the built-in themes do.

### Keys

| Key | Required | Meaning |
|---|---|---|
| `name` | yes | What the settings list shows, 1 to 48 characters |
| `kind` | yes | `light` or `dark`: groups the list, and sets the scroll bars and form controls inside the editor to match |
| `editor` | yes | The editor's colours, below |
| `tokens` | no | The syntax colours, below |

`editor`:

| Key | Required | Paints | When left out |
|---|---|---|---|
| `background` | yes | The text area | |
| `foreground` | yes | Plain text | |
| `cursor` | no | The caret | `foreground` |
| `selection` | no | Selected text | `foreground` at 20% |
| `gutter-background` | no | Behind the line numbers | `background` |
| `gutter-foreground` | no | Line numbers, and Visual's quiet labels | `foreground` mixed 55% into `background` |
| `active-line` | no | The line the caret is on. Use a translucent colour: it is drawn over the selection | `foreground` at 6% |
| `matching-bracket` | no | The bracket that matches the one at the caret | `foreground` at 18% |
| `search-match` | no | Every find match; the current match stays Aldine's yellow | Aldine's find colour |

`tokens`, each the colour of a group of LaTeX syntax:

| Key | Colours | When left out |
|---|---|---|
| `command` | Commands: `\item`, `\usepackage`, `\begin` | `foreground` |
| `comment` | `% comments` | `gutter-foreground` |
| `string` | Literal arguments, such as a `\url`'s or an `\input`'s path | `foreground` |
| `number` | Numbers and lengths | `foreground` |
| `label` | `\label`, `\ref` and `\cite` keys, environment names | `foreground` |
| `heading` | `\section`, `\title` and the like | `foreground` |
| `link` | URLs; also the accent inside the editor (Visual's links and controls) | `cursor`, else `foreground` |
| `punctuation` | Braces, brackets, `$` and `\(` `\)` math delimiters | `foreground`, slightly faded |

### What is refused

The values become CSS, so they are checked strictly. A colour is a hex
colour (`#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`), `rgb()`/`rgba()` or
`hsl()`/`hsla()`, with commas or spaces. Names (`red`), `var()`, `url()`,
`color-mix()` and anything else are refused, as are unknown keys, YAML
aliases, repeated keys and files larger than 16 KB. At most 100 themes load.

A file that fails these checks is skipped and the server logs one line
naming it and the problem, for example:

```
[themes] skipped paper.yaml: editor.foreground is not a hex, rgb() or hsl() colour
```

The other themes load as usual. `GET /api/themes` returns the themes that
loaded.
