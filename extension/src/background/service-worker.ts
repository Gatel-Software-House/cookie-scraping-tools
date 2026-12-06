/**
 * Background Service Worker
 * Handles extension lifecycle and message passing if needed
 * Enhanced resilience against interference from other extensions
 */

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") {
    console.log("[Cookie Backup] Extension installed successfully");
  } else if (details.reason === "update") {
    console.log("[Cookie Backup] Extension updated to version " + chrome.runtime.getManifest().version);
  }
});

// Keep-alive mechanism to prevent extension from being disabled by other extensions
let keepAliveInterval: number | null = null;
let reEnableAttempts = 0;
const MAX_RE_ENABLE_ATTEMPTS = 3;

function startKeepAlive() {
  if (keepAliveInterval) return;

  keepAliveInterval = setInterval(() => {
    // Ping to keep service worker alive and detect if we're still enabled
    if (chrome.management) {
      chrome.management.getSelf((info) => {
        if (!info.enabled && reEnableAttempts < MAX_RE_ENABLE_ATTEMPTS) {
          console.warn("[Cookie Backup] Extension was disabled externally. Attempting to re-enable...");

          // Try to re-enable ourselves
          chrome.management.setEnabled(chrome.runtime.id, true, () => {
            if (chrome.runtime.lastError) {
              console.error("[Cookie Backup] Failed to re-enable:", chrome.runtime.lastError.message);
              reEnableAttempts++;
            } else {
              console.log("[Cookie Backup] Successfully re-enabled extension");
              reEnableAttempts = 0;
            }
          });
        } else if (!info.enabled) {
          console.error("[Cookie Backup] Extension disabled and max re-enable attempts reached. Manual intervention required.");
        }
      });
    }
  }, 25000) as unknown as number; // Keep alive every 25 seconds
}

// Start keep-alive on service worker activation
startKeepAlive();

// Message listener for opening manager tab
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === "OPEN_MANAGER") {
    const managerUrl = chrome.runtime.getURL("src/manager/index.html");

    // Open in new tab without affecting existing tabs
    chrome.tabs.create({
      url: managerUrl,
      active: true // Focus on the new tab
    }, (tab) => {
      if (chrome.runtime.lastError) {
        console.error("[Cookie Backup] Failed to create manager tab:", chrome.runtime.lastError);
        sendResponse({ success: false, error: chrome.runtime.lastError.message });
      } else {
        console.log("[Cookie Backup] Manager tab opened:", tab?.id);
        sendResponse({ success: true, tabId: tab?.id });
      }
    });

    return true; // Keep message channel open for async response
  }
  return false;
});

// Handle external disable attempts - try to re-enable immediately
if (chrome.management) {
  chrome.management.onEnabled?.addListener((info) => {
    if (info.id === chrome.runtime.id) {
      console.log("[Cookie Backup] Extension re-enabled");
      reEnableAttempts = 0; // Reset counter on successful enable
      startKeepAlive();
    }
  });

  chrome.management.onDisabled?.addListener((info) => {
    if (info.id === chrome.runtime.id) {
      console.warn("[Cookie Backup] Extension was disabled by external source. Attempting immediate re-enable...");

      // Immediate re-enable attempt
      setTimeout(() => {
        if (reEnableAttempts < MAX_RE_ENABLE_ATTEMPTS) {
          chrome.management.setEnabled(chrome.runtime.id, true, () => {
            if (chrome.runtime.lastError) {
              console.error("[Cookie Backup] Immediate re-enable failed:", chrome.runtime.lastError.message);
              reEnableAttempts++;
            } else {
              console.log("[Cookie Backup] Successfully re-enabled after disable event");
              reEnableAttempts = 0;
            }
          });
        }
      }, 100); // 100ms delay to let the disable event complete

      if (keepAliveInterval) {
        clearInterval(keepAliveInterval);
        keepAliveInterval = null;
      }
    }
  });
}
