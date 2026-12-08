// Background Service Worker for Solid Solar Services — Pylon Form Filler

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === 'DOWNLOAD_PDF') {
    const { dataUrl, filename } = message;
    chrome.downloads.download(
      {
        url: dataUrl,
        filename: filename || 'Solar-Services-Form.pdf',
        saveAs: Boolean(message.saveAs),
      },
      (downloadId) => {
        if (chrome.runtime.lastError) {
          sendResponse({ ok: false, error: chrome.runtime.lastError.message });
        } else {
          sendResponse({ ok: true, downloadId });
        }
      }
    );
    return true; // keep channel open for async response
  }

  if (message.type === 'OPEN_PDF_TAB') {
    const { blobUrl } = message;
    chrome.tabs.create({ url: blobUrl }, (tab) => {
      if (chrome.runtime.lastError) {
        sendResponse({ ok: false, error: chrome.runtime.lastError.message });
      } else {
        sendResponse({ ok: true, tabId: tab?.id });
      }
    });
    return true;
  }

  return false;
});
