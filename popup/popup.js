/**
 * Popup script - Handles popup UI interactions
 */

document.addEventListener('DOMContentLoaded', async () => {
  // Get UI elements
  const btnToggle = document.getElementById('btn-toggle');
  const btnExport = document.getElementById('btn-export');
  const btnImportFile = document.getElementById('btn-import-file');
  const importResult = document.getElementById('import-result');
  const btnClear = document.getElementById('btn-clear');
  const statusSection = document.getElementById('status-section');
  const statusText = statusSection.querySelector('.status-text');
  const statPages = document.getElementById('stat-pages');
  const statSummaries = document.getElementById('stat-summaries');
  
  // Check current tab status
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  
  // Check if sidebar is active on current page
  let isActive = false;
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        return !!document.getElementById('marginalia-layer');
      }
    });
    isActive = result;
  } catch (e) {
    // Content script not loaded yet
    isActive = false;
  }
  
  updateStatus(isActive);

  // Load statistics
  await loadStats();

  // Load + wire reading settings
  await loadSettings();
  
  // Toggle button click
  btnToggle.addEventListener('click', async () => {
    try {
      if (isActive) {
        // Stop reading mode - send message to content script
        await chrome.tabs.sendMessage(tab.id, { action: 'toggle' });
        updateStatus(false);
      } else {
        // Start reading mode - send message to content script
        await chrome.tabs.sendMessage(tab.id, { action: 'toggle' });
        updateStatus(true);
      }
      
      // Reload popup to update state
      setTimeout(() => {
        window.location.reload();
      }, 300);
    } catch (error) {
      showNotification('Please refresh the page first', 'error');
    }
  });
  
  // Export button click
  btnExport.addEventListener('click', async () => {
    try {
      const response = await chrome.runtime.sendMessage({ action: 'exportData' });
      
      if (response.success) {
        // Create and download JSON file
        const blob = new Blob([JSON.stringify(response.data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const timestamp = new Date().toISOString().split('T')[0];
        
        await chrome.downloads.download({
          url: url,
          filename: `marginalia-export-${timestamp}.json`,
          saveAs: true
        });
        
        showNotification('✅ Data exported successfully!');
      } else {
        showNotification('❌ Failed to export data', 'error');
      }
    } catch (error) {
      console.error('Export error:', error);
      showNotification('❌ Error exporting data', 'error');
    }
  });
  
  // Import file change
  btnImportFile.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    
    try {
      const reader = new FileReader();
      reader.onload = async (event) => {
        try {
          const importData = JSON.parse(event.target.result);
          
          // Validate import data structure
          if (!importData.pages || !Array.isArray(importData.pages)) {
            showNotification('❌ Invalid import file format', 'error');
            return;
          }
          
          // Send to background script for import
          const response = await chrome.runtime.sendMessage({
            action: 'importData',
            data: importData
          });
          
          if (response.success) {
            const result = response.result;
            importResult.innerHTML = `
              ✅ Import successful!<br>
              <strong>${result.pages}</strong> new pages, 
              <strong>${result.paragraphs}</strong> paragraphs, 
              <strong>${result.summaries}</strong> summaries imported
            `;
            importResult.classList.remove('hidden');
            showNotification('✅ Data imported successfully!');
            await loadStats();
          } else {
            showNotification('❌ Failed to import data', 'error');
          }
        } catch (error) {
          console.error('Import parse error:', error);
          showNotification('❌ Invalid JSON file', 'error');
        }
      };
      reader.readAsText(file);
    } catch (error) {
      console.error('Import error:', error);
      showNotification('❌ Error reading file', 'error');
    }
    
    // Reset file input
    e.target.value = '';
  });
  
  // Clear data button click
  btnClear.addEventListener('click', async () => {
    if (confirm('⚠️ Are you sure you want to delete all saved data? This cannot be undone.')) {
      try {
        // Clear IndexedDB
        await new Promise((resolve, reject) => {
          const request = indexedDB.deleteDatabase('marginalia_db');
          request.onsuccess = resolve;
          request.onerror = reject;
        });
        
        showNotification('🗑️ All data cleared!');
        await loadStats();
      } catch (error) {
        console.error('Clear error:', error);
        showNotification('❌ Error clearing data', 'error');
      }
    }
  });
  
  // Update status UI
  function updateStatus(active) {
    if (active) {
      statusSection.classList.remove('inactive');
      statusText.textContent = 'Reading mode active on this page';
      btnToggle.textContent = '⏹️ Stop Reading Mode';
      btnToggle.classList.remove('btn-primary');
      btnToggle.classList.add('btn-secondary');
    } else {
      statusSection.classList.add('inactive');
      statusText.textContent = 'Reading mode not active';
      btnToggle.textContent = '▶️ Start Reading Mode';
      btnToggle.classList.remove('btn-secondary');
      btnToggle.classList.add('btn-primary');
    }
  }
  
  // Load reading settings and wire change handlers
  async function loadSettings() {
    const granularityEl = document.getElementById('granularity');
    const focusEl = document.getElementById('focus-mode');
    if (!granularityEl || !focusEl) return;

    const stored = await chrome.storage.sync.get(['granularity', 'focusMode']);
    granularityEl.value = stored.granularity || 'medium';
    focusEl.checked = stored.focusMode !== false; // default on

    granularityEl.addEventListener('change', async () => {
      await chrome.storage.sync.set({ granularity: granularityEl.value });
      showNotification('✅ Summary size updated');
    });

    focusEl.addEventListener('change', async () => {
      await chrome.storage.sync.set({ focusMode: focusEl.checked });
      showNotification(focusEl.checked ? '🔒 Focus mode on' : '👁️ Focus mode off');
    });
  }

  // Load statistics from storage
  async function loadStats() {
    try {
      const response = await chrome.runtime.sendMessage({ action: 'exportData' });
      
      if (response.success && response.data) {
        const pages = response.data.pages || [];
        let summaryCount = 0;
        
        pages.forEach(page => {
          summaryCount += (page.paragraphs || []).reduce((acc, para) => {
            return acc + (para.summaries || []).length;
          }, 0);
        });
        
        statPages.textContent = pages.length;
        statSummaries.textContent = summaryCount;
      }
    } catch (error) {
      console.error('Stats error:', error);
      statPages.textContent = '0';
      statSummaries.textContent = '0';
    }
  }
  
  // Show notification
  function showNotification(message, type = 'success') {
    const notification = document.createElement('div');
    notification.className = `notification ${type}`;
    notification.textContent = message;
    
    document.body.appendChild(notification);
    
    // Trigger animation
    setTimeout(() => {
      notification.classList.add('show');
    }, 10);
    
    setTimeout(() => {
      notification.classList.remove('show');
      setTimeout(() => {
        notification.remove();
      }, 400);
    }, 3000);
  }
});
