/**
 * Storage wrapper - Client-side interface to IndexedDB via background script
 */

const Storage = {
  /**
   * Save page data
   */
  async savePage(data) {
    return chrome.runtime.sendMessage({
      action: 'savePage',
      data: data
    });
  },

  /**
   * Save paragraph data
   */
  async saveParagraph(data) {
    return chrome.runtime.sendMessage({
      action: 'saveParagraph',
      data: data
    });
  },

  /**
   * Save summary
   */
  async saveSummary(data) {
    return chrome.runtime.sendMessage({
      action: 'saveSummary',
      data: data
    });
  },

  /**
   * Get page by URL
   */
  async getPageByUrl(url) {
    return chrome.runtime.sendMessage({
      action: 'getPageByUrl',
      url: url
    });
  },

  /**
   * Get paragraphs by page ID
   */
  async getParagraphsByPage(pageId) {
    return chrome.runtime.sendMessage({
      action: 'getParagraphsByPage',
      page_id: pageId
    });
  },

  /**
   * Get summaries by paragraph ID
   */
  async getSummariesByParagraph(paragraphId) {
    return chrome.runtime.sendMessage({
      action: 'getSummariesByParagraph',
      paragraph_id: paragraphId
    });
  },

  /**
   * Get all data for a page
   */
  async getAllDataForPage(url) {
    return chrome.runtime.sendMessage({
      action: 'getAllDataForPage',
      url: url
    });
  },

  /**
   * Export all data
   */
  async exportAllData() {
    return chrome.runtime.sendMessage({
      action: 'exportData'
    });
  },

  /**
   * Delete page and all associated data
   */
  async deletePage(pageId) {
    return chrome.runtime.sendMessage({
      action: 'deletePage',
      page_id: pageId
    });
  }
};

// Export for use in other modules
if (typeof module !== 'undefined' && module.exports) {
  module.exports = Storage;
}
