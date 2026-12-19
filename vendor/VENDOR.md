# Vendored third-party assets

Recorded 2026-08-30, cycle 06 / C06-T3, closing pressure-test finding **F27**.

## Why these are here and not on a CDN

The original task brief (`docs/archive/2026-09-26/TASK.md`) opens: *"a local, single-user study tool. One user, one machine … never exposed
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
| `katex/katex.min.css` | KaTeX 0.16.47 | MIT | `c9eac1c75c95f7d…` | 21,693 B |
| `katex/katex.min.js` | KaTeX 0.16.47 | MIT | `a29d2961d3146de…` | 272,537 B |
| `katex/auto-render.min.js` | KaTeX 0.16.47 | MIT | `e5372d199bcdae8…` | 3,486 B |
| `pdfjs/pdf.mjs` | PDF.js 6.5.438 | Apache-2.0 | `f1ee2b86d34109a9…` | 891,540 B |
| `pdfjs/pdf.worker.mjs` | PDF.js 6.5.438 | Apache-2.0 | `43710009ea26bfbc…` | 2,248,830 B |
| `pdfjs/wasm/*` | PDF.js 6.5.438 image decoders (JBIG2, OpenJPEG, QCMS; 5 files + 6 licences) | BSD-3 (PDFium JBIG2), BSD-2 (OpenJPEG), MIT (qcms), Apache-2.0 | see `SHA256SUMS` | 910,945 B |
| `atkinson-hyperlegible/atkinson.css` | Atkinson Hyperlegible v12 | OFL-1.1 | `3d50df929660393f…` | 3,410 B |
| `katex/fonts/*.woff2` | KaTeX 0.16.47 (20 files) | MIT (fonts: OFL-1.1) | see `SHA256SUMS` | 259,792 B |
| `atkinson-hyperlegible/fonts/*.woff2` | Atkinson Hyperlegible v12 (8 files) | OFL-1.1 | see `SHA256SUMS` | 70,800 B |
| `charis/charis.css` | written for Studium (three `@font-face` rules) | OFL-1.1 (fonts) | see `SHA256SUMS` | small |
| `charis/fonts/Charis-Regular.woff2` | Charis 7.000 | OFL-1.1 | `3c8db45ec0290a8b…` | 312,490 B |
| `charis/fonts/Charis-Italic.woff2` | Charis 7.000 | OFL-1.1 | `81bcb8a8e54413e2…` | 331,898 B |
| `charis/fonts/Charis-Bold.woff2` | Charis 7.000 | OFL-1.1 | `8a7151f0308d399f…` | 316,850 B |

**Total vendored, Charis aside: 4,706,072 bytes as of cycle 22 (2,056,704 before the PDF.js upgrade); Charis adds 961,238 bytes of fonts.**
PDF.js 6.5.438 replaced 1,407,216 bytes of 3.11 code with 4,061,489 bytes (`vendor/pdfjs/`, licences included).

## KaTeX 0.16.47 (upgraded 2026-12-19, cycle 22 / C22-T1)

- The official advisory [GHSA-cg87-wmx4-v546](https://github.com/KaTeX/KaTeX/security/advisories/GHSA-cg87-wmx4-v546) is fixed starting at 0.16.21. This update stays within the approved 0.16 release line. [GHSA-238p-pmpm-9mq7](https://github.com/KaTeX/KaTeX/security/advisories/GHSA-238p-pmpm-9mq7), a low-severity issue contingent on existing prototype pollution, remains open until 0.18.2. Moving to another minor release line requires separate review.
- Source: `https://registry.npmjs.org/katex/-/katex-0.16.47.tgz`, 1,495,784 bytes. SHA-256 `ad2d1ab2f7fcc227019784320e8a2c5218ff6bb333b36df4136d10365ae29375`. SHA-512 matches npm registry integrity `sha512-Eeo8Ys1doU1z+x8AZsPpQu+p/QcZBI5PeOo7QGQdy2x2m0MU/hYagBbGOmXwr5KVbEfVuWv9LpnQWeehogurjg==`.
- Files: upstream `dist/katex.min.js`, `dist/contrib/auto-render.min.js`, `LICENSE`, and all 20 WOFF2 files. Upstream CSS has only its 40 WOFF/TTF fallback URLs removed, as before.

## PDF.js 6.5.438 (upgraded 2026-12-18, cycle 21 / C21-T1, decision D1)

- **Why:** 3.11.174 was affected by GHSA-wgrm-67xf-hhpq (CVE-2024-4367, script execution from a
  crafted PDF). 6.5.438 is at or above the patched version of every PDF.js advisory on GitHub as of
  2026-12-18, including GHSA-hq66-cqwq-w95j (CVE-2026-16633, patched 6.2.108). The 6.x build has no
  `new Function`/`eval` path at all, so the old `isEvalSupported` switch no longer exists.
- **Source:** `pdfjs-6.5.438-dist.zip` from `https://github.com/mozilla/pdf.js/releases/tag/v6.5.438`,
  6,540,268 B, SHA-256 `fcbe9ba21d9911843e3502adc178a7f549a524a4055f887bedc942e5490c6ba1` (matches the
  digest GitHub publishes for the asset).
- **Files, unmodified:** `build/pdf.mjs` and `build/pdf.worker.mjs` (the release has no minified
  build), `LICENSE` (identical to 3.11's), and from `web/wasm/` the JBIG2 and OpenJPEG decoders with
  their no-Wasm fallbacks, `qcms_bg.wasm`, and their six licence files. Since PDF.js 5 these decoders
  are WebAssembly loaded from `wasmUrl`; without them scanned (JBIG2/JPEG 2000) pages decode blank.
  Not vendored: the QuickJS scripting sandbox (Studium never runs PDF scripts), the viewer, cmaps
  and standard fonts (3.11 was used without them too).
- **Loading:** a module script in `studium.html` imports `pdf.mjs` and sets `window.pdfjsLib`; every
  open goes through `_pdfOpen`, which passes an absolute `wasmUrl` and `enableXfa: false`.

## Charis (added 2026-12-18, cycle 20 / C20-T3, decision D2)

- **Source:** the official SIL release `https://software.sil.org/downloads/r/charis/Charis-7.000.zip`
  (linked from `https://software.sil.org/charis/download/`; the same release is tagged `v7.000` at
  `https://github.com/silnrsi/font-charis/releases`). Archive SHA-256
  `e3237b1303c5d31af8f59b1d1914886c5e873b77c71390e4742fb3bc1c187666`.
- **Files:** `web/Charis-Regular.woff2`, `web/Charis-Italic.woff2` and `web/Charis-Bold.woff2`
  copied **unmodified** from that archive, with its `OFL.txt` as `charis/OFL.txt`. Bold Italic
  (336,250 B) was not vendored: the app sets no bold italic text, and the browser synthesises it.
- **Why unmodified:** the licence reserves the font names "Charis" and "SIL". Subsetting would
  make a Modified Version that could not keep those names, so the full release files are kept.
- **Why it is here:** the text face is Charter (`--serif: Charter, "Bitstream Charter", "Charis SIL",
  ui-serif, Georgia, serif`). Charter ships with macOS; Charis is SIL's OFL expansion of the same
  design, so any machine without Charter (or a PDF printed elsewhere) gets the same metrics. Because
  Charter is first in the stack, a Mac never requests these files. `charis/charis.css` declares them
  under the family name `Charis SIL` with `font-display: block`; weights 600–700 map to Bold.

Full licence texts are alongside each asset: `katex/LICENSE` (MIT, Khan Academy),
`pdfjs/LICENSE` (Apache-2.0, Mozilla Foundation) with the decoder licences in `pdfjs/wasm/`, `atkinson-hyperlegible/LICENSE`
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
