# Plugins

A plugin is a folder in this directory:

```
plugins/hello/
├── manifest.json   # { "id": "hello", "name": "Hello", "version": "1.0.0", "entry": "index.js" }
└── index.js        # export default { activate(aldine) { ... } }
```

The `aldine` API exposes `ui.registerSidebarPanel` (with an optional
`onShow`, called each time the panel comes into view; the app draws the
panel's head with its title, and `render(el, { actions })` gets the body and
the head's actions element), `ui.showPanel` (select
one of the plugin's own panels), `ui.registerCommand` (a palette command),
`ui.confirm` (a question in the app's own dialog),
`editor.insertAtCursor`, `editor.insertCitation`, `project` context,
`compile()`, `toast()`, and `fetch()`. See
`plugins/zotero` for a complete example.

After a change to a plugin that ships with Aldine, run `npm run plugins:digests`:
the server tells the bundled plugins from an operator's own by what is in them.
