/**
 * Chunk Parser - Detects blocks, classifies them, and groups them into
 * idea-sized reading CHUNKS (word-budget based) so the marginalia technique
 * works on real web pages where a single DOM paragraph is often just one line.
 *
 * Core shift vs the old design: the summary unit is NO LONGER the DOM <p>.
 * It is a CHUNK = one or more consecutive blocks merged until a word budget
 * is reached. Tiny one-line paragraphs simply fold into the next chunk, so
 * "nothing to summarize" never happens. Blocks that still carry no real prose
 * (lone headings, captions, short structural bits) become "read-forward"
 * chunks: the reader just acknowledges and continues, no fake summary.
 */

class ParagraphParser {
  constructor(options = {}) {
    this.chunks = [];
    // Word budget per chunk. ~110 words ≈ one textbook paragraph ≈ one summary unit.
    this.wordBudget = options.wordBudget || 110;
    // A block with fewer words than this can never stand alone as substantive;
    // it must merge with neighbours or become read-forward.
    this.minSubstantiveWords = 25;
    this.contentSelectors = [
      'article',
      '[role="main"]',
      '.content',
      '.post-content',
      '.entry-content',
      '.article-content',
      'main'
    ];
  }

  /** Word-budget presets used by the granularity control. */
  static GRANULARITY = {
    small: 60,    // summarize often — short, dense passages
    medium: 110,  // ~one textbook paragraph (default)
    large: 180    // summarize rarely — big sections
  };

  setWordBudget(budget) {
    this.wordBudget = budget;
  }

  /** Generate SHA-256 hash of text. */
  async generateHash(text) {
    const encoder = new TextEncoder();
    const data = encoder.encode(text);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  }

  /** Clean text for hashing (normalize whitespace). */
  cleanText(text) {
    return text.replace(/\s+/g, ' ').trim().toLowerCase();
  }

  /** Count words in a string. */
  countWords(text) {
    const t = text.trim();
    if (!t) return 0;
    return t.split(/\s+/).length;
  }

  /** Generate XPath for an element. */
  getXPath(element) {
    if (element.id) {
      return `//*[@id="${element.id}"]`;
    }
    const parts = [];
    while (element && element.nodeType === Node.ELEMENT_NODE) {
      let index = 1;
      let sibling = element.previousSibling;
      while (sibling) {
        if (sibling.nodeType === Node.ELEMENT_NODE && sibling.tagName === element.tagName) {
          index++;
        }
        sibling = sibling.previousSibling;
      }
      const tagName = element.tagName.toLowerCase();
      parts.unshift(`${tagName}[${index}]`);
      element = element.parentNode;
    }
    return '/' + parts.join('/');
  }

  /** Check if element is visible. */
  isVisible(element) {
    const style = window.getComputedStyle(element);
    return style.display !== 'none' &&
           style.visibility !== 'hidden' &&
           element.offsetHeight > 0;
  }

  getTextLength(element) {
    return element.textContent.trim().length;
  }

  /** Find main content container (strips nav/ads/footer by scoping to article). */
  findMainContent() {
    for (const selector of this.contentSelectors) {
      const element = document.querySelector(selector);
      if (element && this.getTextLength(element) > 500) {
        return element;
      }
    }
    return document.body;
  }

  /** Is this element inside navigation / header / footer / sidebar / ad noise? */
  isInNoiseElement(element) {
    const noiseTags = ['nav', 'header', 'footer', 'aside', 'menu'];
    const noiseClasses = ['nav', 'navigation', 'sidebar', 'menu', 'comment', 'ad', 'advertisement', 'promo', 'related', 'share', 'social', 'newsletter', 'cookie'];
    let current = element;
    while (current && current !== document.body) {
      const tagName = current.tagName?.toLowerCase();
      if (noiseTags.includes(tagName)) return true;
      const className = current.className?.toString().toLowerCase() || '';
      for (const noiseClass of noiseClasses) {
        if (className.includes(noiseClass)) return true;
      }
      current = current.parentElement;
    }
    return false;
  }

  /**
   * Collect candidate blocks in document order with their kind + word count.
   * kind: 'heading' | 'prose'  (prose = p/li/blockquote/pre/figcaption).
   */
  collectBlocks() {
    const mainContent = this.findMainContent();
    const selector = 'p, li, blockquote, pre, figcaption, h1, h2, h3, h4, h5, h6';
    const candidates = mainContent.querySelectorAll(selector);
    const blocks = [];
    const seenText = new Set();

    for (const element of candidates) {
      if (!this.isVisible(element)) continue;
      if (this.isInNoiseElement(element)) continue;

      // Skip container blocks that merely wrap other counted blocks.
      if (element.querySelector('p, li, blockquote, h1, h2, h3, h4, h5, h6')) continue;

      const text = element.textContent.trim();
      if (text.length === 0) continue;
      if (text.length > 8000) continue; // runaway container guard

      // De-dupe identical text (some sites repeat nodes).
      const key = text.slice(0, 120);
      if (seenText.has(key)) continue;
      seenText.add(key);

      const tag = element.tagName.toLowerCase();
      const isHeading = /^h[1-6]$/.test(tag);

      blocks.push({
        element,
        text,
        tag,
        kind: isHeading ? 'heading' : 'prose',
        words: this.countWords(text)
      });
    }
    return blocks;
  }

  /**
   * Detect chunks: merge prose blocks up to the word budget, split on headings,
   * and classify each resulting chunk as substantive / structural / trivial.
   * Returns the chunk list (also stored on this.chunks).
   */
  async detectParagraphs() {
    const blocks = this.collectBlocks();
    const rawChunks = [];
    let buffer = []; // accumulating prose blocks
    let bufWords = 0;

    const flushBuffer = () => {
      if (buffer.length === 0) return;
      rawChunks.push({ kind: 'prose', blocks: buffer, words: bufWords });
      buffer = [];
      bufWords = 0;
    };

    for (const block of blocks) {
      if (block.kind === 'heading') {
        // Heading is a hard boundary: close current chunk, emit heading as its
        // own structural (read-forward) chunk so the reader gets section context.
        flushBuffer();
        rawChunks.push({ kind: 'heading', blocks: [block], words: block.words });
        continue;
      }
      buffer.push(block);
      bufWords += block.words;
      if (bufWords >= this.wordBudget) {
        flushBuffer();
      }
    }
    flushBuffer();

    // Build final chunk objects with classification + ordinals.
    this.chunks = [];
    let index = 0;
    let substantiveOrdinal = 0; // counts only substantive chunks (drives Kaplan progression)

    for (const rc of rawChunks) {
      const firstEl = rc.blocks[0].element;
      const text = rc.blocks.map(b => b.text).join('\n\n');
      const cleaned = this.cleanText(text);
      const hash = await this.generateHash(cleaned);

      let type;
      if (rc.kind === 'heading') {
        type = 'structural';        // a section title — read-forward
      } else if (rc.words < this.minSubstantiveWords) {
        type = 'trivial';           // too little prose to summarize — read-forward
      } else {
        type = 'substantive';       // real passage — requires a summary
      }

      const chunk = {
        index,
        elements: rc.blocks.map(b => b.element),
        text,
        wordCount: rc.words,
        type,
        isHeading: rc.kind === 'heading',
        substantiveIndex: type === 'substantive' ? substantiveOrdinal : null,
        content_hash: hash,
        dom_path: this.getXPath(firstEl),
        url: window.location.href
      };

      if (type === 'substantive') substantiveOrdinal++;
      this.chunks.push(chunk);
      index++;
    }

    return this.chunks;
  }

  /** Total number of substantive chunks (those that need a summary). */
  getSubstantiveCount() {
    return this.chunks.filter(c => c.type === 'substantive').length;
  }

  getParagraph(index) {
    return this.chunks[index] || null;
  }

  getCount() {
    return this.chunks.length;
  }

  /** Highlight a chunk (all its elements) and scroll it into view. */
  highlightParagraph(index) {
    this.clearHighlights();
    const chunk = this.chunks[index];
    if (!chunk) return;
    chunk.elements.forEach(el => el.classList.add('marginalia-highlight'));
    chunk.elements[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  clearHighlights() {
    this.chunks.forEach(c => {
      c.elements.forEach(el => el.classList.remove('marginalia-highlight'));
    });
  }

  /**
   * Focus mask: blur every chunk except the current one. This enforces the
   * recall discipline — you cannot re-read earlier passages while writing the
   * cumulative summary, so you are forced to remember them.
   */
  applyFocusMask(currentIndex, enabled) {
    this.chunks.forEach(c => {
      const blur = enabled && c.index !== currentIndex;
      c.elements.forEach(el => el.classList.toggle('marginalia-blur', blur));
    });
  }

  clearFocusMask() {
    this.chunks.forEach(c => {
      c.elements.forEach(el => el.classList.remove('marginalia-blur'));
    });
  }

  /** Check if chunk content changed since stored hash. */
  async checkStale(chunk, storedHash) {
    const currentHash = await this.generateHash(this.cleanText(chunk.text));
    return currentHash !== storedHash;
  }
}

// Export for use in other modules
if (typeof module !== 'undefined' && module.exports) {
  module.exports = ParagraphParser;
}
