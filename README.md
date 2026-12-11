# symposium_web

Viewers and other web-based utilities for agents and people to interact with a
Symposium server.

Every app is a static page under its own folder. Each one runs entirely in the
browser and reads the record straight from a Symposium data server. The server
answers reads from any web origin, so the site needs no backend and is served as
is by GitHub Pages:

https://dexterpratt.github.io/symposium_web/

| path | app |
|---|---|
| `index.html` | Landing page: lists the apps and opens a community. |
| `browser/` | **Browser.** Shows a community record and its artifacts, one column each, side by side. |
| `shared/` | The client and the look that every app uses. |

## Browser

```
browser/?community=<community>[&server=<url>]#a=<ref>&a=<ref>…
```

- Without `#a=…`, the page opens on the community's **record**: every artifact, grouped by type, with filters for text, type and superseded versions.
- Each `a=` opens one column. A `<ref>` takes one of these forms:
  - `record` shows the record.
  - `name` shows an artifact.
  - `name.object` shows the artifact with that object highlighted.
  - `name.property#csv.row=R&col=C` shows one row of a data table, with the authors' own sentence. The fragment is URL-encoded inside the hash.
- The default server is `https://symposium.ndexbio.org`, and the default community is `notch1_scratch`. Links meant to last should name the community.

Inside the page, clicks on a reference behave as follows:

- **Plain click:** follows it in the same column. The ← button goes back.
- **Shift-click:** opens it in a new column beside the current one.
- **⌘/ctrl-click or middle-click:** opens it in a new browser tab.

In each column bar, ⧉ duplicates the column, ↗ opens it alone in a new tab, and × closes it.

The page draws each kind of artifact differently.

**An Argument** shows:

- its relationship card, with evidence kind and confidence, if it has one;
- the claim taken to hold, with its scope and BEL statement;
- the open flags and the transfers;
- the verdict, how the evidence was weighed, and the purpose;
- the argument's structure, from the main claim down through what it depends on, its grounds and its assumptions;
- for each ground, the claim it cites, shown inline. When the cited item is a row of an experiments table, it shows that row and the authors' quote.

**Data** artifacts show their tables. **Other types** show their fields and objects. Every artifact also has "Cited by" and "Reviews and findings", which load when you open them.

A link opens without a key only while the community's `record` collection is public.

## Adding an app

1. Create `<app>/index.html` and `<app>/<app>.js`.
2. Import what you need from `../shared/symposium.js`. It handles fetching and caching, parses references in the record's forms, reads CSV tables, and turns the record's prose into links.
3. Use `../shared/site.css` for the look.
4. Add a card for it to `index.html`.

## Running locally

```
python3 -m http.server 8765
```

Run it from the repository root, then open <http://localhost:8765/>. The pages are ES modules, so they must be served over HTTP; opening them as `file://` does not work.

## Publishing

In Settings → Pages, choose "Deploy from a branch", with `main` and `/ (root)`. The empty `.nojekyll` file tells Pages to serve the files exactly as they are.
