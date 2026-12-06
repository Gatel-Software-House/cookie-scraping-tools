/**
 * Popup UI Logic
 */

import { exportCookies, createBackupFilename } from "../core/export";
import { checkPermissions, requestPermissions } from "../platform/permissions";

// DOM Elements
const siteUrl = document.getElementById("site-url") as HTMLSpanElement;
const permissionStatus = document.getElementById("permission-status") as HTMLSpanElement;
const exportBtn = document.getElementById("export-btn") as HTMLButtonElement;
const importBtn = document.getElementById("import-btn") as HTMLButtonElement;
const exportProgress = document.getElementById("export-progress") as HTMLDivElement;
const resultMessage = document.getElementById("result-message") as HTMLDivElement;

let currentTab: chrome.tabs.Tab | null = null;
let currentHostname: string | null = null;

// Initialize
async function init() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    currentTab = tab;

    if (!tab.url) {
      showError("Tidak dapat membaca URL tab aktif");
      return;
    }

    const url = new URL(tab.url);
    currentHostname = url.hostname;

    // Check if supported protocol
    if (!url.protocol.startsWith("http")) {
      siteUrl.textContent = url.href;
      showError(`Protocol ${url.protocol} tidak didukung. Hanya HTTP/HTTPS.`);
      return;
    }

    siteUrl.textContent = url.hostname;

    // Check permissions
    await updatePermissionStatus();

    // Enable buttons
    exportBtn.disabled = false;

  } catch (error) {
    showError(`Inisialisasi gagal: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function updatePermissionStatus() {
  if (!currentTab?.url) return;

  try {
    const url = new URL(currentTab.url);
    const origins = [`${url.protocol}//${url.hostname}/*`];
    const hasPermission = await checkPermissions({ origins });

    if (hasPermission) {
      permissionStatus.textContent = "✅ Izin sudah diberikan";
      permissionStatus.style.color = "#28a745";
    } else {
      permissionStatus.textContent = "⚠️ Izin belum diberikan";
      permissionStatus.style.color = "#ffc107";
    }
  } catch {
    permissionStatus.textContent = "❌ Gagal memeriksa izin";
    permissionStatus.style.color = "#dc3545";
  }
}

// Export button handler
exportBtn.addEventListener("click", async () => {
  if (!currentTab?.url || !currentHostname) return;

  exportBtn.disabled = true;
  exportProgress.classList.remove("hidden");
  resultMessage.classList.add("hidden");

  try {
    const url = new URL(currentTab.url);
    const scopeRadio = document.querySelector('input[name="scope"]:checked') as HTMLInputElement;
    const scope = scopeRadio?.value || "url";

    // Request permission if needed
    const origins = [`${url.protocol}//${url.hostname}/*`];
    const hasPermission = await checkPermissions({ origins });

    if (!hasPermission) {
      const granted = await requestPermissions({ origins });
      if (!granted) {
        showError("Izin akses ditolak. Ekspor dibatalkan.");
        return;
      }
    }

    // Perform export
    let result;
    if (scope === "url") {
      result = await exportCookies({ url: currentTab.url });
    } else if (scope === "hostname") {
      result = await exportCookies({ hostname: currentHostname });
    } else {
      // domain scope - use hostname as domain
      result = await exportCookies({ domains: [currentHostname] });
    }

    // Download file
    const json = JSON.stringify(result.backup, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const downloadUrl = URL.createObjectURL(blob);
    const filename = createBackupFilename(result.stats.domains);

    const a = document.createElement("a");
    a.href = downloadUrl;
    a.download = filename;
    a.click();

    URL.revokeObjectURL(downloadUrl);

    showSuccess(
      `✅ Berhasil ekspor ${result.stats.totalCookies} cookies dari ${result.stats.domains.length} domain.`
    );

    if (result.stats.partialFailures.length > 0) {
      showWarning(`⚠️ Beberapa operasi gagal: ${result.stats.partialFailures.join(", ")}`);
    }

  } catch (error) {
    showError(`Ekspor gagal: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    exportBtn.disabled = false;
    exportProgress.classList.add("hidden");
  }
});

// Import button handler — open manager in a new tab without closing existing tabs
importBtn.addEventListener("click", async () => {
  try {
    // Directly open manager in new tab from popup context
    // This avoids window.close() race conditions that may interact
    // with other extensions (e.g. Premium Portal) that monitor tab events
    const managerUrl = chrome.runtime.getURL("src/manager/index.html");
    await chrome.tabs.create({ url: managerUrl, active: true });
    // Popup closes naturally when user clicks away or when new tab opens
  } catch {
    // Fallback to service worker messaging if direct tab creation fails
    chrome.runtime.sendMessage({ type: "OPEN_MANAGER" });
  }
});

function showSuccess(message: string) {
  resultMessage.textContent = message;
  resultMessage.className = "message success";
  resultMessage.classList.remove("hidden");
}

function showError(message: string) {
  resultMessage.textContent = message;
  resultMessage.className = "message error";
  resultMessage.classList.remove("hidden");
}

function showWarning(message: string) {
  resultMessage.textContent = message;
  resultMessage.className = "message warning";
  resultMessage.classList.remove("hidden");
}

// Start
init();
