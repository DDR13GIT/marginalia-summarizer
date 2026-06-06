/**
 * Background Service Worker - Handles storage and messaging
 */

// Initialize extension on install
chrome.runtime.onInstalled.addListener(() => {
  console.log('Marginalia Summarizer installed');
});

// Handle messages from content scripts
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  (async () => {
    try {
      switch (request.action) {
        case 'savePage':
          const pageId = await savePage(request.data);
          sendResponse({ success: true, page_id: pageId });
          break;
          
        case 'saveParagraph':
          const paragraphId = await saveParagraph(request.data);
          sendResponse({ success: true, paragraph_id: paragraphId });
          break;
          
        case 'saveSummary':
          const summaryId = await saveSummary(request.data);
          sendResponse({ success: true, summary_id: summaryId });
          break;
          
        case 'getPageByUrl':
          const page = await getPageByUrl(request.url);
          sendResponse({ success: true, page: page });
          break;
          
        case 'getParagraphsByPage':
          const paragraphs = await getParagraphsByPage(request.page_id);
          sendResponse({ success: true, paragraphs: paragraphs });
          break;
          
        case 'getSummariesByParagraph':
          const summaries = await getSummariesByParagraph(request.paragraph_id);
          sendResponse({ success: true, summaries: summaries });
          break;
          
        case 'getAllDataForPage':
          const data = await getAllDataForPage(request.url);
          sendResponse({ success: true, data: data });
          break;
          
        case 'exportData':
          const exportData = await exportAllData();
          sendResponse({ success: true, data: exportData });
          break;
          
        case 'importData':
          const importResult = await importAllData(request.data);
          sendResponse({ success: true, result: importResult });
          break;
          
        case 'deletePage':
          await deletePage(request.page_id);
          sendResponse({ success: true });
          break;
          
        default:
          sendResponse({ success: false, error: 'Unknown action' });
      }
    } catch (error) {
      console.error('Background script error:', error);
      sendResponse({ success: false, error: error.message });
    }
  })();
  
  return true; // Keep message channel open for async
});

/**
 * Normalize URL for consistent storage
 */
function normalizeUrl(url) {
  try {
    const urlObj = new URL(url);
    // Remove hash and query parameters for consistency
    return `${urlObj.protocol}//${urlObj.host}${urlObj.pathname}`;
  } catch {
    return url;
  }
}

/**
 * Generate UUID
 */
function generateUUID() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

/**
 * Open IndexedDB
 */
function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('marginalia_db', 1);
    
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
    
    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      
      // Pages store
      if (!db.objectStoreNames.contains('pages')) {
        const pagesStore = db.createObjectStore('pages', { keyPath: 'page_id' });
        pagesStore.createIndex('url', 'url', { unique: false });
      }
      
      // Paragraphs store
      if (!db.objectStoreNames.contains('paragraphs')) {
        const paragraphsStore = db.createObjectStore('paragraphs', { keyPath: 'paragraph_id' });
        paragraphsStore.createIndex('page_id', 'page_id', { unique: false });
        paragraphsStore.createIndex('content_hash', 'content_hash', { unique: false });
      }
      
      // Summaries store
      if (!db.objectStoreNames.contains('summaries')) {
        const summariesStore = db.createObjectStore('summaries', { keyPath: 'summary_id' });
        summariesStore.createIndex('paragraph_id', 'paragraph_id', { unique: false });
      }
    };
  });
}

/**
 * Save page to database
 */
async function savePage(data) {
  const db = await openDB();
  const pageId = data.page_id || generateUUID();
  
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(['pages'], 'readwrite');
    const store = transaction.objectStore('pages');
    
    const pageData = {
      page_id: pageId,
      url: normalizeUrl(data.url),
      title: data.title || '',
      created_at: data.created_at || new Date().toISOString()
    };
    
    const request = store.put(pageData);
    request.onsuccess = () => resolve(pageId);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Save paragraph to database
 */
async function saveParagraph(data) {
  const db = await openDB();
  const paragraphId = data.paragraph_id || generateUUID();
  
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(['paragraphs'], 'readwrite');
    const store = transaction.objectStore('paragraphs');
    
    const paragraphData = {
      paragraph_id: paragraphId,
      page_id: data.page_id,
      index: data.index,
      content_hash: data.content_hash,
      dom_path: data.dom_path
    };
    
    const request = store.put(paragraphData);
    request.onsuccess = () => resolve(paragraphId);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Save summary to database
 */
async function saveSummary(data) {
  const db = await openDB();
  const summaryId = data.summary_id || generateUUID();
  
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(['summaries'], 'readwrite');
    const store = transaction.objectStore('summaries');
    
    const summaryData = {
      summary_id: summaryId,
      paragraph_id: data.paragraph_id,
      type: data.type, // 'single', 'cumulative', 'local'
      text: data.text,
      created_at: data.created_at || new Date().toISOString(),
      version: data.version || 1
    };
    
    const request = store.put(summaryData);
    request.onsuccess = () => resolve(summaryId);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Get page by URL
 */
async function getPageByUrl(url) {
  const db = await openDB();
  const normalizedUrl = normalizeUrl(url);
  
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(['pages'], 'readonly');
    const store = transaction.objectStore('pages');
    const index = store.index('url');
    
    const request = index.get(normalizedUrl);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Get paragraphs by page ID
 */
async function getParagraphsByPage(pageId) {
  const db = await openDB();
  
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(['paragraphs'], 'readonly');
    const store = transaction.objectStore('paragraphs');
    const index = store.index('page_id');
    
    const request = index.getAll(pageId);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Get summaries by paragraph ID
 */
async function getSummariesByParagraph(paragraphId) {
  const db = await openDB();
  
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(['summaries'], 'readonly');
    const store = transaction.objectStore('summaries');
    const index = store.index('paragraph_id');
    
    const request = index.getAll(paragraphId);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Get all data for a page (for restore on reload)
 */
async function getAllDataForPage(url) {
  const page = await getPageByUrl(url);
  
  if (!page) {
    return null;
  }
  
  const paragraphs = await getParagraphsByPage(page.page_id);
  const result = {
    page: page,
    paragraphs: [],
    summaries: {}
  };
  
  for (const paragraph of paragraphs) {
    const summaries = await getSummariesByParagraph(paragraph.paragraph_id);
    result.paragraphs.push(paragraph);
    
    // Organize summaries by paragraph index
    const paragraphSummaries = {};
    for (const summary of summaries) {
      if (summary.type === 'cumulative') {
        paragraphSummaries.cumulative = summary.text;
      } else {
        paragraphSummaries.local = summary.text;
        paragraphSummaries.type = summary.type;
      }
    }
    result.summaries[paragraph.index] = paragraphSummaries;
  }
  
  return result;
}

/**
 * Export all data
 */
async function exportAllData() {
  const db = await openDB();
  
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(['pages', 'paragraphs', 'summaries'], 'readonly');
    const pagesStore = transaction.objectStore('pages');
    const paragraphsStore = transaction.objectStore('paragraphs');
    const summariesStore = transaction.objectStore('summaries');
    
    const data = {
      export_date: new Date().toISOString(),
      version: '1.0',
      pages: []
    };
    
    const pagesRequest = pagesStore.getAll();
    pagesRequest.onsuccess = async () => {
      const pages = pagesRequest.result;
      
      for (const page of pages) {
        const pageData = {
          page_id: page.page_id,
          url: page.url,
          title: page.title,
          created_at: page.created_at,
          paragraphs: []
        };
        
        // Get paragraphs for this page
        const paragraphs = await new Promise((res, rej) => {
          const idx = paragraphsStore.index('page_id');
          const req = idx.getAll(page.page_id);
          req.onsuccess = () => res(req.result);
          req.onerror = () => rej(req.error);
        });
        
        for (const paragraph of paragraphs) {
          const paraData = {
            paragraph_id: paragraph.paragraph_id,
            index: paragraph.index,
            content_hash: paragraph.content_hash,
            dom_path: paragraph.dom_path,
            summaries: []
          };
          
          // Get summaries for this paragraph
          const summaries = await new Promise((res, rej) => {
            const idx = summariesStore.index('paragraph_id');
            const req = idx.getAll(paragraph.paragraph_id);
            req.onsuccess = () => res(req.result);
            req.onerror = () => rej(req.error);
          });
          
          for (const summary of summaries) {
            paraData.summaries.push({
              summary_id: summary.summary_id,
              type: summary.type,
              text: summary.text,
              created_at: summary.created_at,
              version: summary.version
            });
          }
          
          pageData.paragraphs.push(paraData);
        }
        
        data.pages.push(pageData);
      }
      
      resolve(data);
    };
    
    pagesRequest.onerror = () => reject(pagesRequest.error);
  });
}

/**
 * Import all data from exported JSON
 */
async function importAllData(importData) {
  const db = await openDB();
  let importedPages = 0;
  let importedParagraphs = 0;
  let importedSummaries = 0;
  
  return new Promise(async (resolve, reject) => {
    try {
      // Process each page
      for (const page of importData.pages || []) {
        // Check if page already exists (by URL)
        const existingPage = await getPageByUrl(page.url);
        
        if (existingPage) {
          // Update existing page
          await savePage({
            page_id: existingPage.page_id,
            url: page.url,
            title: page.title,
            created_at: page.created_at
          });
          var currentPageId = existingPage.page_id;
        } else {
          // Create new page
          currentPageId = await savePage({
            url: page.url,
            title: page.title,
            created_at: page.created_at
          });
          importedPages++;
        }
        
        // Process paragraphs
        for (const paragraph of page.paragraphs || []) {
          // Check if paragraph exists
          const paragraphs = await getParagraphsByPage(currentPageId);
          const existingPara = paragraphs.find(p => p.index === paragraph.index);
          
          if (existingPara) {
            // Update existing paragraph
            await saveParagraph({
              paragraph_id: existingPara.paragraph_id,
              page_id: currentPageId,
              index: paragraph.index,
              content_hash: paragraph.content_hash,
              dom_path: paragraph.dom_path
            });
            var currentParaId = existingPara.paragraph_id;
          } else {
            // Create new paragraph
            currentParaId = await saveParagraph({
              page_id: currentPageId,
              index: paragraph.index,
              content_hash: paragraph.content_hash,
              dom_path: paragraph.dom_path
            });
            importedParagraphs++;
          }
          
          // Process summaries
          for (const summary of paragraph.summaries || []) {
            // Check if summary exists
            const existingSummaries = await getSummariesByParagraph(currentParaId);
            const existingSummary = existingSummaries.find(s => s.type === summary.type);
            
            if (existingSummary) {
              // Update if newer version
              if ((summary.version || 1) > (existingSummary.version || 1)) {
                await saveSummary({
                  summary_id: existingSummary.summary_id,
                  paragraph_id: currentParaId,
                  type: summary.type,
                  text: summary.text,
                  created_at: summary.created_at,
                  version: summary.version || 1
                });
              }
            } else {
              // Create new summary
              await saveSummary({
                paragraph_id: currentParaId,
                type: summary.type,
                text: summary.text,
                created_at: summary.created_at,
                version: summary.version || 1
              });
              importedSummaries++;
            }
          }
        }
      }
      
      resolve({
        pages: importedPages,
        paragraphs: importedParagraphs,
        summaries: importedSummaries
      });
    } catch (error) {
      reject(error);
    }
  });
}

/**
 * Delete page and all associated data
 */
async function deletePage(pageId) {
  const db = await openDB();
  
  return new Promise(async (resolve, reject) => {
    const transaction = db.transaction(['pages', 'paragraphs', 'summaries'], 'readwrite');
    const pagesStore = transaction.objectStore('pages');
    const paragraphsStore = transaction.objectStore('paragraphs');
    const summariesStore = transaction.objectStore('summaries');
    
    // Delete page
    pagesStore.delete(pageId);
    
    // Get and delete paragraphs
    const paragraphsIndex = paragraphsStore.index('page_id');
    const paragraphsRequest = paragraphsIndex.getAllKeys(pageId);
    
    paragraphsRequest.onsuccess = () => {
      const paragraphIds = paragraphsRequest.result;
      
      for (const paragraphId of paragraphIds) {
        paragraphsStore.delete(paragraphId);
        
        // Delete summaries for this paragraph
        const summariesIndex = summariesStore.index('paragraph_id');
        const summariesRequest = summariesIndex.getAllKeys(paragraphId);
        
        summariesRequest.onsuccess = () => {
          for (const summaryId of summariesRequest.result) {
            summariesStore.delete(summaryId);
          }
        };
      }
      
      resolve();
    };
    
    paragraphsRequest.onerror = () => reject(paragraphsRequest.error);
  });
}
