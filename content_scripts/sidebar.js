/**
 * Annotator - Renders marginalia as handwritten INK NOTES in the page margin,
 * beside each passage, like notes penciled in the margin of a book. No sidebar.
 *
 * Layout:
 *   - An absolutely-positioned layer holds one ink note per passage, placed in
 *     document coordinates beside its passage (right margin, or left if there's
 *     no room on the right), so notes stay pinned to the text as you scroll.
 *   - Completed passages show their note as static handwriting.
 *   - The active passage shows an editable note in the same margin slot.
 *   - A slim control bar (progress / prev / skip / continue / review) sits at
 *     the bottom center. It is the only chrome; everything else is ink on paper.
 *
 * The method is unchanged: 1st & 2nd passages get one note; 3rd+ asks you to
 * recall everything so far FROM MEMORY (prior notes are hidden while you write,
 * earlier passages blurred by the focus mask) then note the new passage.
 */

class Sidebar {
  constructor() {
    this.layer = null;
    this.bar = null;
    this.chunks = [];
    this.currentIndex = 0;
    this.totalChunks = 0;
    this.currentChunk = null;
    this.summaries = {};
    this.skipped = {};
    this.revealed = false;
    this.debounceTimer = null;
    this.onNextCallback = null;
    this.onSummaryChangeCallback = null;
    this.onCloseCallback = null;
    this.onSkipCallback = null;
    this._reposition = this._reposition.bind(this);
    this._onKeydown = this._onKeydown.bind(this);
  }

  static NOTE_WIDTH = 250;

  create() {
    if (document.getElementById('marginalia-layer')) return;

    this.layer = document.createElement('div');
    this.layer.id = 'marginalia-layer';
    this.layer.className = 'marginalia-layer';
    document.body.appendChild(this.layer);

    this.bar = document.createElement('div');
    this.bar.id = 'marginalia-bar';
    this.bar.className = 'marginalia-bar';
    this.bar.innerHTML = `
      <div class="mg-bar-progress">
        <span id="mg-step" class="mg-step">—</span>
        <div class="mg-track"><div id="mg-track-fill" class="mg-track-fill"></div></div>
      </div>
      <div class="mg-bar-actions">
        <button id="mg-prev" class="mg-ghost" title="Previous passage" disabled>Prev</button>
        <button id="mg-skip" class="mg-ghost" title="Skip without a note">Skip</button>
        <button id="mg-next" class="mg-go" disabled>Continue</button>
      </div>
      <div class="mg-bar-meta">
        <button id="mg-review" class="mg-link">Review</button>
        <button id="mg-exit" class="mg-link">Exit</button>
      </div>
      <div id="mg-review-panel" class="mg-review-panel hidden"><div id="mg-review-content"></div></div>
    `;
    document.body.appendChild(this.bar);

    this.bar.querySelector('#mg-prev').addEventListener('click', () => this.goToPrevious());
    this.bar.querySelector('#mg-skip').addEventListener('click', () => this.skip());
    this.bar.querySelector('#mg-next').addEventListener('click', () => this.goToNext());
    this.bar.querySelector('#mg-review').addEventListener('click', () => this.toggleReview());
    this.bar.querySelector('#mg-exit').addEventListener('click', () => this.destroy(true));

    document.addEventListener('keydown', this._onKeydown, true);
    window.addEventListener('resize', this._reposition, true);
  }

  /** Provide the full chunk list so notes can be positioned and rendered. */
  bind(chunks) {
    this.chunks = chunks || [];
  }

  _onKeydown(e) {
    if (!this.layer) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      const ta = e.target;
      if (ta && ta.tagName === 'TEXTAREA' && this.layer.contains(ta)) {
        e.preventDefault();
        if (!this.bar.querySelector('#mg-next').disabled) this.goToNext();
      }
    }
  }

  updateForChunk(chunk, totalChunks) {
    this.currentIndex = chunk.index;
    this.currentChunk = chunk;
    this.totalChunks = totalChunks;
    this.revealed = false;

    const pct = ((chunk.index + 1) / totalChunks) * 100;
    this.bar.querySelector('#mg-track-fill').style.width = `${pct}%`;
    this.bar.querySelector('#mg-step').textContent = `Passage ${chunk.index + 1} of ${totalChunks}`;
    this.bar.querySelector('#mg-prev').disabled = chunk.index === 0;

    const skippable = chunk.type === 'substantive' && !this.skipped[chunk.index];
    this.bar.querySelector('#mg-skip').style.visibility = skippable ? 'visible' : 'hidden';

    this.renderNotes();
    this.validate();
    this.updateReview();
  }

  /** Rebuild the ink layer: static notes for done passages, editable for active. */
  renderNotes() {
    this.layer.innerHTML = '';
    const cumulativeActive = this.isCumulative(this.currentChunk) && !this.revealed;

    for (const chunk of this.chunks) {
      const isActive = chunk.index === this.currentIndex;
      if (isActive) {
        const note = this.buildActiveNote(chunk);
        if (note) { this.layer.appendChild(note); this.positionNote(note, chunk); }
        continue;
      }
      // Static note for any passage that already has a local summary.
      const s = this.summaries[chunk.index];
      if (!s || !s.local) continue;
      // Hide prior notes while writing a cumulative recall (no peeking).
      if (cumulativeActive && chunk.index < this.currentIndex) continue;

      const note = this.buildStaticNote(chunk, s.local);
      this.layer.appendChild(note);
      this.positionNote(note, chunk);
    }
  }

  isCumulative(chunk) {
    return chunk && chunk.type === 'substantive' && chunk.substantiveIndex >= 2;
  }

  buildStaticNote(chunk, text) {
    const note = document.createElement('div');
    note.className = 'mg-note mg-note-done';
    note.innerHTML = `<div class="mg-ink">${this.escape(text)}</div>`;
    return note;
  }

  /** The editable note for the current passage. */
  buildActiveNote(chunk) {
    const note = document.createElement('div');
    note.className = 'mg-note mg-note-active';

    if (chunk.type !== 'substantive') {
      note.classList.add('mg-note-quiet');
      note.innerHTML = chunk.isHeading
        ? `<div class="mg-aside">New section. Read on, then continue.</div>`
        : `<div class="mg-aside">A short line, nothing to note. Read on.</div>`;
      return note;
    }

    if (chunk.substantiveIndex <= 1) {
      note.appendChild(this.inkField(`s-${chunk.index}`, 'Note this passage in a sentence', this.summaries[chunk.index]?.local || ''));
    } else {
      const cue = document.createElement('div');
      cue.className = 'mg-cue';
      cue.textContent = 'From memory, the thread so far:';
      note.appendChild(cue);
      note.appendChild(this.inkField(`c-${chunk.index}`, 'everything up to here', this.summaries[chunk.index]?.cumulative || ''));
      const cue2 = document.createElement('div');
      cue2.className = 'mg-cue';
      cue2.textContent = 'And this passage:';
      note.appendChild(cue2);
      note.appendChild(this.inkField(`l-${chunk.index}`, 'this passage', this.summaries[chunk.index]?.local || ''));
      note.appendChild(this.buildGuard());
    }
    this.wireFields(note);
    return note;
  }

  inkField(id, placeholder, value) {
    const wrap = document.createElement('div');
    wrap.className = 'mg-field';
    wrap.innerHTML = `
      <textarea id="${id}" class="mg-write" rows="2" placeholder="${placeholder}"></textarea>
      <div class="mg-meta"><span id="${id}-hint" class="mg-hint"></span></div>
    `;
    wrap.querySelector('textarea').value = value || '';
    return wrap;
  }

  buildGuard() {
    const wrap = document.createElement('div');
    wrap.className = 'mg-guard';
    wrap.innerHTML = `
      <button id="mg-reveal" class="mg-link mg-reveal" disabled>Check against earlier notes</button>
      <div id="mg-guard-body" class="mg-guard-body hidden"></div>
    `;
    wrap.querySelector('#mg-reveal').addEventListener('click', (e) => {
      if (!e.currentTarget.disabled) this.reveal();
    });
    return wrap;
  }

  reveal() {
    this.revealed = true;
    this.renderNotes();          // bring back the prior margin notes
    this.validate();
    const body = document.getElementById('mg-guard-body');
    const btn = document.getElementById('mg-reveal');
    if (body) {
      body.innerHTML = this.priorHTML(this.currentIndex);
      body.classList.remove('hidden');
    }
    if (btn) { btn.textContent = 'Earlier notes shown. How close were you?'; btn.classList.add('done'); }
  }

  wireFields(scope) {
    const tas = scope.querySelectorAll('textarea');
    tas.forEach(ta => {
      this.autoGrow(ta);
      ta.addEventListener('input', (e) => this.onInput(e));
      ta.addEventListener('paste', (e) => {
        e.preventDefault();
        const text = (e.clipboardData.getData('text') || '').replace(/\s+/g, ' ');
        document.execCommand('insertText', false, text);
      });
    });
    const first = scope.querySelector('textarea');
    if (first) setTimeout(() => first.focus(), 80);
  }

  autoGrow(ta) {
    ta.style.height = 'auto';
    ta.style.height = Math.max(ta.scrollHeight, 30) + 'px';
  }

  onInput(e) {
    const ta = e.target;
    if (ta.value.includes('\n')) ta.value = ta.value.replace(/\n/g, ' ');
    this.autoGrow(ta);

    const len = ta.value.trim().length;
    const hint = document.getElementById(`${ta.id}-hint`);
    let msg = '', state = '';
    if (len === 0) { msg = ''; }
    else if (len < 50) { msg = `keep going (${len}/50)`; state = 'low'; }
    else if (len > 300) { msg = 'a touch long'; state = 'over'; }
    else if (!ta.value.includes('.')) { msg = 'end with a period'; state = 'low'; }
    else { msg = 'good'; state = 'ok'; }
    if (hint) { hint.textContent = msg; hint.className = `mg-hint ${state}`; }

    this.validate();
    clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => this.saveCurrent(), 700);
  }

  valid(text) {
    if (!text) return false;
    const t = text.trim();
    return t.length >= 50 && t.length <= 300 && t.includes('.') && !/^[•\-\*]/.test(t);
  }

  validate() {
    const chunk = this.currentChunk;
    let ok = false;
    if (!chunk || chunk.type !== 'substantive') {
      ok = true;
    } else if (chunk.substantiveIndex <= 1) {
      const ta = document.getElementById(`s-${chunk.index}`);
      ok = ta && this.valid(ta.value);
    } else {
      const c = document.getElementById(`c-${chunk.index}`);
      const l = document.getElementById(`l-${chunk.index}`);
      ok = c && l && this.valid(c.value) && this.valid(l.value);
      const reveal = document.getElementById('mg-reveal');
      if (reveal && !reveal.classList.contains('done')) reveal.disabled = !ok;
    }
    this.bar.querySelector('#mg-next').disabled = !ok;
    return ok;
  }

  saveCurrent() {
    const chunk = this.currentChunk;
    if (!chunk || chunk.type !== 'substantive') return;
    const i = chunk.index;
    if (!this.summaries[i]) this.summaries[i] = {};
    if (chunk.substantiveIndex <= 1) {
      const ta = document.getElementById(`s-${i}`);
      if (!ta) return;
      this.summaries[i].local = this.norm(ta.value);
      this.summaries[i].type = 'single';
    } else {
      const c = document.getElementById(`c-${i}`);
      const l = document.getElementById(`l-${i}`);
      if (!c || !l) return;
      this.summaries[i].cumulative = this.norm(c.value);
      this.summaries[i].local = this.norm(l.value);
      this.summaries[i].type = 'cumulative';
    }
    if (this.onSummaryChangeCallback) this.onSummaryChangeCallback(i, this.summaries[i]);
  }

  norm(t) {
    return t.trim().replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
  }

  goToNext() {
    if (!this.validate()) return;
    this.saveCurrent();
    if (this.onNextCallback) this.onNextCallback(this.currentIndex + 1);
  }

  goToPrevious() {
    if (this.currentIndex > 0 && this.onNextCallback) this.onNextCallback(this.currentIndex - 1);
  }

  /** Escape hatch: skip a passage without a note (bad detection, or by choice). */
  skip() {
    const chunk = this.currentChunk;
    if (!chunk) return;
    this.skipped[chunk.index] = true;
    if (this.onSkipCallback) this.onSkipCallback(chunk.index);
    if (this.onNextCallback) this.onNextCallback(this.currentIndex + 1);
  }

  /** Position a note in the margin beside its passage (right, else left). */
  positionNote(note, chunk) {
    const el = chunk.elements[0];
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const sx = window.scrollX, sy = window.scrollY;
    const docW = document.documentElement.scrollWidth;
    const w = Sidebar.NOTE_WIDTH, gap = 22, pad = 14;

    // Notes are absolute inside the layer; offset by the layer's own origin so
    // body margins/borders don't shift them off the passage.
    const layerRect = this.layer.getBoundingClientRect();
    const originX = layerRect.left + sx;
    const originY = layerRect.top + sy;

    const docLeft = rect.left + sx;
    const rightRoom = docW - (rect.right + sx);
    const leftRoom = docLeft;
    let left;
    if (rightRoom >= w + gap) {
      left = rect.right + sx + gap;                 // right margin
    } else if (leftRoom >= w + gap) {
      left = docLeft - gap - w;                      // left margin
      note.classList.add('mg-note-left');
    } else {
      left = Math.max(pad, docW - w - pad);         // pin to right gutter
    }
    note.style.left = `${Math.max(pad, left) - originX}px`;
    note.style.top = `${rect.top + sy - originY}px`;
    note.style.width = `${w}px`;
  }

  _reposition() {
    if (!this.layer) return;
    this.renderNotes();
  }

  toggleReview() {
    const panel = document.getElementById('mg-review-panel');
    const btn = document.getElementById('mg-review');
    if (panel.classList.contains('hidden')) {
      panel.classList.remove('hidden');
      btn.textContent = 'Hide';
      this.updateReview();
    } else {
      panel.classList.add('hidden');
      btn.textContent = 'Review';
    }
  }

  priorHTML(beforeIndex) {
    let html = '', n = 0;
    for (let i = 0; i < beforeIndex; i++) {
      const s = this.summaries[i];
      if (!s || !s.local) continue;
      n++;
      html += `<div class="mg-rev-item"><span class="mg-rev-n">${n}</span><div class="mg-rev-text">`;
      if (s.cumulative) html += `<div class="mg-rev-cum">${this.escape(s.cumulative)}</div>`;
      html += `<div class="mg-rev-loc">${this.escape(s.local)}</div></div></div>`;
    }
    return html || '<p class="mg-empty">Nothing noted yet.</p>';
  }

  updateReview() {
    const c = document.getElementById('mg-review-content');
    if (!c) return;
    c.innerHTML = this.priorHTML(this.currentIndex + 1);
  }

  escape(s) {
    const d = document.createElement('div');
    d.textContent = s;
    return d.innerHTML;
  }

  onNext(cb) { this.onNextCallback = cb; }
  onSummaryChange(cb) { this.onSummaryChangeCallback = cb; }
  onClose(cb) { this.onCloseCallback = cb; }
  onSkip(cb) { this.onSkipCallback = cb; }

  loadSummaries(summaries) { this.summaries = summaries || {}; }
  getSummaries() { return this.summaries; }

  destroy(userInitiated) {
    document.removeEventListener('keydown', this._onKeydown, true);
    window.removeEventListener('resize', this._reposition, true);
    if (this.layer) { this.layer.remove(); this.layer = null; }
    if (this.bar) { this.bar.remove(); this.bar = null; }
    document.body.classList.remove('marginalia-active');
    if (userInitiated && this.onCloseCallback) this.onCloseCallback();
  }

  exists() { return !!document.getElementById('marginalia-layer'); }
}

// Export for use in other modules
if (typeof module !== 'undefined' && module.exports) {
  module.exports = Sidebar;
}
