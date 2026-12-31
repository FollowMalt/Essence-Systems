# Essence Systems website

The site is built with [Jekyll](https://jekyllrb.com), which GitHub Pages runs automatically on every push. You don't need to install anything to publish.

## Add a development update

Create a file in `_updates/` named `YYYY-MM-DD-short-name.md`:

```markdown
---
title: Astra library view
project: astra            # essence, astra or allura (see _data/projects.yml)
also: allura              # optional: show it under these filters too (space between names)
release: astra-v1.2.4     # optional: releases this post covers, so they don't get an automatic card
date: 2026-11-10
image: /assets/img/updates/library.png   # optional
---
One or two sentences about what changed.
```

It appears on the Updates page and the three newest show on the home page.

## Add a page

Create `my-page.html` (or `.md`) in the root:

```markdown
---
title: Press
eyebrow: Essence
heading: Press and media
lede: A short intro line.
---
<section class="section"><div class="container prose">
  Your content here.
</div></section>
```

The header, footer, fonts and styles come from `_layouts/`. To add it to the menu, add a line to `_data/navigation.yml`.

## Add screenshots

Put images in `assets/img/astra/` or `assets/img/allura/`, then point a placeholder at them:

```liquid
{% include screen.html device="desktop" label="Music library" src="/assets/img/astra/library.png" %}
```

`device` is `desktop` or `phone`. Without `src` a labelled placeholder is shown.

## Structure

| Path | What it is |
| --- | --- |
| `_config.yml` | Site title, base URL, optional logo image |
| `_layouts/` | Page shells (`default`, `page`) |
| `_includes/` | Nav, footer, device frame, update card |
| `_data/` | Navigation and project labels |
| `_updates/` | One file per update |
| `assets/css/essence.css` | Core design system (colors, type, motion, components) |
| `assets/css/astra.css`, `allura.css` | Product-specific styling |
| `assets/js/essence.js` | Scroll reveals, scroll stories, nav, update filters |

## Preview locally (optional)

```sh
bundle install
bundle exec jekyll serve
```

Then open http://localhost:4000/Essence-Systems/.

## The Astra demo

`try.html` runs Astra in frames, with demo songs made for this site:

| Folder | What it is |
| --- | --- |
| `astra/app` | Astra's real phone and TV pages. Never edit them here: new releases go in by themselves (see below) |
| `astra/computer` | A rebuild of the Windows app at 1440 x 900 (`scenes.js` is Astra's own, also installed by the tool above) |
| `astra/preview` | The stand-in for the computer (`demo.js`), the songs and the covers |
| `_data/astra_library.json` | The demo's albums, playlists, players and lyrics |

After an update, retake the pictures with `node tools/astra-screens.js` (phone, TV, themes and a few computer screens) and `python3 tools/astra-screens.py package.zip` (real computer screenshots). `tools/astra-demo-songs.py` makes the songs again: made-up albums are synthesized, and albums with `sources` are real songs under open licenses (their credits show on the Try it page and must stay).

## The demos update themselves

`.github/workflows/update-demos.yml` runs twice an hour. When the signed note the Essence Launcher reads (`astra-latest/astra.json`) has a newer version than `_data/demos.json`, it downloads that release, checks it against its signature, puts its phone and TV pages and moving backgrounds in, tries them in a real browser (`tools/check-demos.js`), and publishes. If a check fails, the site keeps the last version that worked and an issue is opened. To run it right away: Actions, "Update the Try it demos", Run workflow.

It can't update the computer window's layout (a rebuild, because the real one can't run in a browser) or the pictures on the other pages.

Allura is ready to join: when her signed `allura-latest/allura.json` is out, put her public key in `_data/demos.json`. Her release needs her phone app folder, best with its `preview/` folder of sample chats.
