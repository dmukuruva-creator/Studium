# Vendored third-party assets

Recorded 2026-08-30, cycle 06 / C06-T3, closing pressure-test finding **F27**.

## Why these are here and not on a CDN

`TASK.md` opens: *"a local, single-user study tool. One user, one machine … never exposed
to the internet."* Until 2026-08-30 the app contradicted that in five places — it fetched
KaTeX, PDF.js and Atkinson Hyperlegible from three external CDNs at load time. Offline,
behind a captive portal, or during a CDN outage there was **no math rendering and no PDF
import**, which is the entire notes-in pipeline, and it failed silently.

This is the same argument, and the same fix, that `studium.html` already applies to the
FSRS scheduler. That comment (search `NO network dependency`) states the reason
explicitly: a CDN import that fails in a "local, double-click" app breaks a core feature
with no warning. It was correct there and it is applied here unchanged.

**No build step, no package manager, no bundler.** These files are checked in and
referenced by relative path, exactly as `TASK.md`'s hard constraint requires. Nothing
resolves them at build or install time; `install_studium.sh` copies the directory into
the app bundle and fingerprints it.

## Inventory

| File | Version | Licence | SHA-256 | Size |
|---|---|---|---|---|
| `katex/katex.min.css` | KaTeX 0.16.10 | MIT | `06b732aebcc12ea4…` | 21,063 B |
| `katex/katex.min.js` | KaTeX 0.16.10 | MIT | `9f45307c5794ed24…` | 275,309 B |
| `katex/auto-render.min.js` | KaTeX 0.16.10 | MIT | `7b57d427ac627067…` | 3,481 B |
| `pdfjs/pdf.min.js` | PDF.js 3.11.174 | Apache-2.0 | `5b5799e6f8c68066…` | 320,004 B |
| `pdfjs/pdf.worker.min.js` | PDF.js 3.11.174 | Apache-2.0 | `feabdf309770ed24…` | 1,087,212 B |
| `atkinson-hyperlegible/atkinson.css` | Atkinson Hyperlegible v12 | OFL-1.1 | `3d50df929660393f…` | 3,410 B |
| `katex/fonts/*.woff2` | KaTeX 0.16.10 (20 files) | MIT (fonts: OFL-1.1) | see `SHA256SUMS` | 259,792 B |
| `atkinson-hyperlegible/fonts/*.woff2` | Atkinson Hyperlegible v12 (8 files) | OFL-1.1 | see `SHA256SUMS` | 70,800 B |

**Total vendored: 2,056,704 bytes (2.0 MiB).**

Full licence texts are alongside each asset: `katex/LICENSE` (MIT, Khan Academy),
`pdfjs/LICENSE` (Apache-2.0, Mozilla Foundation), `atkinson-hyperlegible/LICENSE`
(OFL-1.1, Braille Institute of America). All three permit redistribution, which matters
because this repository is public as of 2026-08-30. `SHA256SUMS` records every file;
verify with `shasum -a 256 -c SHA256SUMS` from this directory.

## Two deliberate modifications

1. **`katex/katex.min.css` is edited.** Upstream lists three formats per face
   (`woff2`, `woff`, `ttf`). Only the `woff2` sources are kept and only `woff2` files are
   vendored — every browser this app launches into (Edge, Chrome, Chromium, Safari) has
   supported woff2 since 2016, and carrying the other two formats would have added roughly
   1.4 MiB of fonts that would never be requested. No rule, selector, or metric was
   changed; `diff` against upstream shows only removed `url(...) format(...)` fallbacks.
2. **`atkinson-hyperlegible/atkinson.css` is the Google Fonts stylesheet with its
   `fonts.gstatic.com` URLs rewritten to local relative paths.** The `@font-face` blocks,
   weights, styles and `unicode-range` values are upstream's, unmodified.

## Updating

There is no lockfile and no automation on purpose. To update, re-download from the URLs
above, reapply the two modifications, regenerate `SHA256SUMS`
(`find . -type f ! -name SHA256SUMS -exec shasum -a 256 {} + | sort -k2 > SHA256SUMS`),
bump the versions in this table, and run `node tests/offline.test.js`, which asserts that
no CDN hostname has reappeared in `studium.html`.
