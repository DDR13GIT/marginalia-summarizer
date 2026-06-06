# Marginalia Summarizer

A Chrome extension that turns any article into an active-reading exercise. It is
built around Jeffrey Kaplan's marginalia technique: you cannot move through a
text until you have summarized it, passage by passage, in your own words, in the
margin.

Your notes render in a real handwriting face right beside the text, the way you
would pencil them in the margin of a book. No floating sidebar, no telemetry,
and nothing leaves your machine.

---

## The technique

The method (from Jeffrey Kaplan's video on reading) is simple and demanding:

1. **First passage:** read it, write a one-sentence summary in the margin.
2. **Second passage:** read it, write a one-sentence summary for it.
3. **Third passage onward:** write two sentences. First, recall *everything that
   came before, from memory*, in one sentence. Then summarize the new passage.
4. **Repeat** to the end. Every new passage is preceded by a from-memory recall
   of the whole thread.

The recall is the point. Re-compressing the story so far, from memory, on every
passage is what forces the ideas to connect and stick. This extension keeps that
rule intact, on purpose.

## What this extension adds

The raw technique assumes textbook-style paragraphs. The web does not cooperate:
articles have one-line paragraphs, headings, pull quotes, and captions, so a
rigid "one summary per `<p>`" rule breaks immediately ("nothing to summarize
here"). The extension fixes that without diluting the method:

- **Smart passages (chunking).** Text is grouped into idea-sized *passages* by a
  word budget. Tiny one-line paragraphs merge into the next passage, so there is
  always something worth summarizing.
- **Read-forward blocks.** Headings and short, uncompressible bits become a
  one-click "read and continue" step instead of demanding a fake summary.
- **True cumulative recall.** From the third passage on, prior notes are hidden
  and earlier passages are blurred while you write, so the recall genuinely comes
  from memory. Reveal them afterward to check yourself.
- **Focus mode.** Every passage except the current one is blurred, removing the
  temptation to re-read instead of remember.
- **Handwritten margin notes.** Notes render in the bundled Caveat handwriting
  font beside each passage. The only UI chrome is a quiet control rail at the
  bottom of the screen.
- **Adjustable granularity.** Short / Medium / Long passage size, switchable from
  the popup; the page re-splits live.
- **Skip.** A bad-detection or unwanted passage can be skipped without a note, so
  you are never trapped.
- **Keyboard flow.** Press Enter to submit and advance.
- **Local and private.** All notes are stored in IndexedDB on your machine. No
  external API calls, no analytics. Export and import as JSON.

---

## Installation

This is an unpacked Chrome extension. There is no build step.

1. Download the code:
   ```bash
   git clone https://github.com/DDR13GIT/marginalia-summarizer.git
   ```
   (or download the ZIP from GitHub and unzip it.)
2. Open Chrome and go to `chrome://extensions/`.
3. Turn on **Developer mode** (top-right toggle).
4. Click **Load unpacked**.
5. Select the `marginalia-summarizer` folder (the one containing
   `manifest.json`).
6. The Marginalia icon appears in your toolbar. Pin it for easy access.

Works in any Chromium browser that supports Manifest V3 (Chrome, Edge, Brave,
Arc, etc.).

### Updating

Pull the latest code, then click the refresh icon on the extension's card in
`chrome://extensions/`.

---

## Usage

1. Open any article or readable page.
2. Click the Marginalia icon, then **Start Reading Mode**.
3. The current passage is highlighted; the rest of the page is blurred.
4. Write your note in the margin slip beside the passage:
   - Passages 1 and 2: one sentence each.
   - Passage 3 onward: recall everything so far from memory, then note the new
     passage.
   - Headings and very short bits: just click **Continue**.
5. Press **Enter** or click **Continue** to advance. Use **Skip** if a passage
   was detected badly.
6. Click **Review** on the bottom rail to see all your notes so far.
7. Export your notes as a JSON study guide from the popup.

### Settings (popup)

- **Passage size** — Short / Medium / Long. Controls how much text is grouped
  before a note is required. Changing it re-splits the current page.
- **Focus mode** — blur the other passages so recall comes from memory.

### A note validity rules

Each note must be a real sentence: 50 to 300 characters, contain a period, no
bullet points, no line breaks. The control rail's Continue button stays disabled
until the note qualifies.

---

## How it works (internals)

- `content_scripts/parser.js` — finds the main content, strips nav/ads/footer,
  and groups blocks into word-budget **chunks** (passages). Classifies each as
  `substantive` (needs a note), `structural` (a heading, read-forward), or
  `trivial` (too short, read-forward).
- `content_scripts/sidebar.js` — the annotator. Renders handwritten ink notes in
  the page margin and the bottom control rail; owns the recall-protection logic.
- `content_scripts/content.js` — orchestration: settings, navigation between
  passages, the focus mask, save/restore, and the bundled-font injection.
- `content_scripts/storage.js` — thin messaging wrapper to the background worker.
- `background/background.js` — IndexedDB store and all read/write/export/import.
- `popup/` — toolbar popup: start/stop, settings, stats, export/import, clear.

### Project structure

```
marginalia-summarizer/
├── manifest.json              # Extension manifest (MV3)
├── background/
│   └── background.js          # Service worker, IndexedDB storage
├── content_scripts/
│   ├── content.js             # Orchestration
│   ├── parser.js              # Chunking + classification
│   ├── sidebar.js             # Annotator (margin notes + control rail)
│   ├── sidebar.css            # Ink-on-paper styling
│   └── storage.js             # Storage messaging wrapper
├── popup/
│   ├── popup.html             # Popup UI
│   └── popup.js               # Popup logic
├── icons/                     # Toolbar icons
└── fonts/
    ├── Caveat.ttf             # Bundled handwriting font (loaded locally)
    └── OFL.txt                # SIL Open Font License for Caveat
```

### Data model (IndexedDB)

**Pages** — `page_id` (UUID), `url` (normalized), `title`, `created_at`.

**Paragraphs** — `paragraph_id` (UUID), `page_id`, `index` (the **chunk** index,
not a raw `<p>` index), `content_hash` (SHA-256 of cleaned text), `dom_path`
(XPath).

**Summaries** — `summary_id` (UUID), `paragraph_id`, `type` (`single`,
`cumulative`, or `local`), `text`, `created_at`, `version`.

### Export format

```json
{
  "export_date": "...",
  "version": "1.0",
  "pages": [
    {
      "url": "...",
      "title": "...",
      "paragraphs": [
        { "index": 0, "summaries": [ { "type": "single", "text": "..." } ] }
      ]
    }
  ]
}
```

---

## Contributing

Contributions are welcome. The project is deliberately small and dependency-free.

### Setup

1. Fork and clone the repo.
2. Load it unpacked (see [Installation](#installation)).
3. Make changes, then click refresh on the extension card to reload.
4. There is no build, bundler, or package manager. Edit the files directly.

### Ground rules

- **Privacy is non-negotiable.** No external network calls, no analytics, no
  third-party scripts. Everything runs and stays local. Fonts and assets must be
  bundled, not fetched from a CDN.
- **Keep the method honest.** The from-memory cumulative recall is the core
  benefit. Do not replace it with a pre-filled or rolling summary that removes
  the mental work.
- **No dependencies / no build step** unless there is a strong reason and it is
  discussed in an issue first. Plain ES, plain CSS.
- **Match the existing style.** Vanilla JS classes, JSDoc comments on methods,
  the existing naming. Two-space indentation.
- **Design taste.** The UI is ink-on-paper, restrained, no neon, no gradient
  text, no glow. Keep new UI in that register.
- **Accessibility.** Keyboard paths should keep working; do not trap focus.

### Workflow

1. Open an issue describing the change (bug or feature) before large work.
2. Create a branch: `git checkout -b feat/short-description`.
3. Keep commits small and focused. Use clear messages; Conventional Commits
   (`feat:`, `fix:`, `docs:`, `chore:`, `refactor:`) are appreciated.
4. Test manually on a few real, varied pages (a long-form article, a news piece
   with one-line paragraphs, a docs page with headings).
5. Open a pull request describing what changed and how you tested it. Include a
   before/after screenshot for any UI change.

### Good first issues

- A "previous note" edit flow from the Review panel.
- Better main-content detection on stubborn sites.
- A per-section cumulative-reset option (opt-in, default off).
- An inline "edit this note" affordance on a finished margin note.

---

## Privacy

All data lives in your browser's IndexedDB. Nothing is transmitted anywhere.
The `<all_urls>` host permission exists only so the reading overlay can run on
the page you choose; the extension does not act until you click Start Reading
Mode.

## License

Code is released under the [MIT License](LICENSE).

The bundled **Caveat** font is licensed under the SIL Open Font License 1.1; see
[`fonts/OFL.txt`](fonts/OFL.txt).

## Credits

- Reading method: Jeffrey Kaplan's marginalia technique.
- Handwriting font: [Caveat](https://fonts.google.com/specimen/Caveat) by the
  Caveat Project Authors.
