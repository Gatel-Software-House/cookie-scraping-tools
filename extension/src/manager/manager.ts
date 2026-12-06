/**
 * Import Manager Logic
 */

import { CookieBackupFile, ConflictPolicy, ImportResult, ImportStatistics } from "../core/schema";
import { parseBackupFile, validateFileSize } from "../core/validation";
import { buildImportPlan, ImportPlan } from "../core/import-plan";
import { executeImportPlan } from "../core/import-executor";
import { requestPermissions, buildOriginPermissions } from "../platform/permissions";
import { getAvailableStores } from "../platform/stores";
import { maskValue, escapeHtml, sanitizeImportResults } from "../security/redaction";

// State
let currentFile: CookieBackupFile | null = null;
let currentPlan: ImportPlan | null = null;
let selectedConflictStrategy: ConflictPolicy["strategy"] = "skip-existing";
let selectedIndices = new Set<number>();
let cancelRequested = false;
let executionResults: ImportResult[] = [];
let currentPage = 1;
const PAGE_SIZE = 50;

// Elements - Steps
const stepUpload = document.getElementById("step-upload") as HTMLElement;
const stepPreview = document.getElementById("step-preview") as HTMLElement;
const stepProgress = document.getElementById("step-progress") as HTMLElement;
const stepResults = document.getElementById("step-results") as HTMLElement;

// Elements - Upload
const dropzone = document.getElementById("dropzone") as HTMLElement;
const fileInput = document.getElementById("file-input") as HTMLInputElement;
const filePickBtn = document.getElementById("file-pick-btn") as HTMLButtonElement;
const fileInfo = document.getElementById("file-info") as HTMLElement;
const fileName = document.getElementById("file-name") as HTMLElement;
const fileSize = document.getElementById("file-size") as HTMLElement;
const fileError = document.getElementById("file-error") as HTMLElement;

// Elements - Preview
const targetStoreSelect = document.getElementById("target-store") as HTMLSelectElement;
const statTotal = document.getElementById("stat-total") as HTMLElement;
const statPending = document.getElementById("stat-pending") as HTMLElement;
const statSkipped = document.getElementById("stat-skipped") as HTMLElement;
const statInvalid = document.getElementById("stat-invalid") as HTMLElement;
const statConflicts = document.getElementById("stat-conflicts") as HTMLElement;
const domainList = document.getElementById("domain-list") as HTMLElement;
const cookieTbody = document.getElementById("cookie-tbody") as HTMLElement;
const filterInput = document.getElementById("filter-input") as HTMLInputElement;
const filterStatus = document.getElementById("filter-status") as HTMLSelectElement;
const selectAllCheckbox = document.getElementById("select-all") as HTMLInputElement;
const pagination = document.getElementById("pagination") as HTMLElement;
const grantPermissionBtn = document.getElementById("grant-permission-btn") as HTMLButtonElement;
const backBtn = document.getElementById("back-btn") as HTMLButtonElement;
const applyBtn = document.getElementById("apply-btn") as HTMLButtonElement;

// Elements - Progress
const progressFill = document.getElementById("progress-fill") as HTMLElement;
const progressText = document.getElementById("progress-text") as HTMLElement;
const cancelBtn = document.getElementById("cancel-btn") as HTMLButtonElement;

// Elements - Results
const resultCreated = document.getElementById("result-created") as HTMLElement;
const resultUpdated = document.getElementById("result-updated") as HTMLElement;
const resultSkipped = document.getElementById("result-skipped") as HTMLElement;
const resultFailed = document.getElementById("result-failed") as HTMLElement;
const resultInvalid = document.getElementById("result-invalid") as HTMLElement;
const resultsTbody = document.getElementById("results-tbody") as HTMLElement;
const downloadReportBtn = document.getElementById("download-report-btn") as HTMLButtonElement;
const refreshPageBtn = document.getElementById("refresh-page-btn") as HTMLButtonElement;
const newImportBtn = document.getElementById("new-import-btn") as HTMLButtonElement;

// Initialize
async function init() {
  setupEventListeners();
  await loadAvailableStores();
}

function setupEventListeners() {
  // Drag & drop
  dropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropzone.classList.add("dragover");
  });

  dropzone.addEventListener("dragleave", () => {
    dropzone.classList.remove("dragover");
  });

  dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropzone.classList.remove("dragover");
    if (e.dataTransfer?.files.length) {
      handleFile(e.dataTransfer.files[0]);
    }
  });

  filePickBtn.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", () => {
    if (fileInput.files?.length) {
      handleFile(fileInput.files[0]);
    }
  });

  // Conflict strategy
  document.querySelectorAll('input[name="conflict"]').forEach((radio) => {
    radio.addEventListener("change", async (e) => {
      selectedConflictStrategy = (e.target as HTMLInputElement).value as ConflictPolicy["strategy"];
      await updatePlan();
    });
  });

  // Target store change
  targetStoreSelect.addEventListener("change", async () => {
    await updatePlan();
  });

  // Filter
  filterInput.addEventListener("input", () => renderTable());
  filterStatus.addEventListener("change", () => renderTable());

  // Select all
  selectAllCheckbox.addEventListener("change", () => {
    const isChecked = selectAllCheckbox.checked;
    if (isChecked) {
      currentPlan?.items.forEach((item) => selectedIndices.add(item.index));
    } else {
      selectedIndices.clear();
    }
    renderTable();
  });

  // Buttons
  grantPermissionBtn.addEventListener("click", handleGrantPermissions);
  backBtn.addEventListener("click", () => showStep("upload"));
  applyBtn.addEventListener("click", handleApply);
  cancelBtn.addEventListener("click", () => {
    cancelRequested = true;
    cancelBtn.disabled = true;
    cancelBtn.textContent = "Membatalkan...";
  });

  downloadReportBtn.addEventListener("click", handleDownloadReport);
  refreshPageBtn.addEventListener("click", handleRefreshActiveTab);
  newImportBtn.addEventListener("click", resetToUpload);
}

async function loadAvailableStores() {
  try {
    const stores = await getAvailableStores();
    targetStoreSelect.innerHTML = "";

    for (const store of stores) {
      const option = document.createElement("option");
      option.value = store.id;
      option.textContent = `Store ${store.id}${store.isIncognito ? " (Incognito)" : " (Default)"}`;
      targetStoreSelect.appendChild(option);
    }
  } catch (error) {
    console.error("Gagal memuat cookie stores:", error);
  }
}

async function handleFile(file: File) {
  fileError.classList.add("hidden");

  try {
    validateFileSize(file.size);

    fileName.textContent = file.name;
    fileSize.textContent = `${(file.size / 1024).toFixed(1)} KB`;
    fileInfo.classList.remove("hidden");

    const content = await file.text();
    currentFile = parseBackupFile(content);

    await updatePlan();
    showStep("preview");
  } catch (error) {
    fileError.textContent = error instanceof Error ? error.message : String(error);
    fileError.classList.remove("hidden");
  }
}

async function updatePlan() {
  if (!currentFile) return;

  const targetStoreId = targetStoreSelect.value || "0";
  const conflictPolicy: ConflictPolicy = {
    strategy: selectedConflictStrategy,
    selectedIndices,
  };

  currentPlan = await buildImportPlan(currentFile, targetStoreId, conflictPolicy);

  // Update stats
  statTotal.textContent = String(currentPlan.items.length);
  statPending.textContent = String(currentPlan.stats.pending);
  statSkipped.textContent = String(currentPlan.stats.skipped);
  statInvalid.textContent = String(currentPlan.stats.invalid);
  statConflicts.textContent = String(currentPlan.stats.conflicts);

  // Update domain list
  domainList.innerHTML = "";
  for (const domain of currentPlan.domains) {
    const li = document.createElement("li");
    li.textContent = domain;
    domainList.appendChild(li);
  }

  renderTable();
}

function renderTable() {
  if (!currentPlan) return;

  const query = filterInput.value.toLowerCase();
  const statusFilter = filterStatus.value;

  const filtered = currentPlan.items.filter((item) => {
    const matchQuery =
      item.record.name.toLowerCase().includes(query) ||
      item.record.domain.toLowerCase().includes(query);
    const matchStatus = !statusFilter || item.status === statusFilter;
    return matchQuery && matchStatus;
  });

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE) || 1;
  currentPage = Math.min(currentPage, totalPages);

  const start = (currentPage - 1) * PAGE_SIZE;
  const pageItems = filtered.slice(start, start + PAGE_SIZE);

  cookieTbody.innerHTML = "";

  for (const item of pageItems) {
    const tr = document.createElement("tr");

    // Checkbox
    const tdCheck = document.createElement("td");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = selectedIndices.has(item.index);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) {
        selectedIndices.add(item.index);
      } else {
        selectedIndices.delete(item.index);
      }
    });
    tdCheck.appendChild(checkbox);
    tr.appendChild(tdCheck);

    // Name
    const tdName = document.createElement("td");
    tdName.textContent = item.record.name;
    tr.appendChild(tdName);

    // Domain
    const tdDomain = document.createElement("td");
    tdDomain.textContent = item.record.domain;
    tr.appendChild(tdDomain);

    // Path
    const tdPath = document.createElement("td");
    tdPath.textContent = item.record.path;
    tr.appendChild(tdPath);

    // Attributes
    const tdAttrs = document.createElement("td");
    tdAttrs.className = "attr-badges";
    if (item.record.secure) {
      tdAttrs.innerHTML += '<span class="attr-badge attr-secure">Secure</span>';
    }
    if (item.record.httpOnly) {
      tdAttrs.innerHTML += '<span class="attr-badge attr-httponly">HttpOnly</span>';
    }
    tdAttrs.innerHTML += `<span class="attr-badge attr-samesite">${escapeHtml(item.record.sameSite)}</span>`;
    if (item.record.session) {
      tdAttrs.innerHTML += '<span class="attr-badge attr-session">Session</span>';
    }
    if (item.record.partitionKey) {
      tdAttrs.innerHTML += '<span class="attr-badge attr-partition">CHIPS</span>';
    }
    tr.appendChild(tdAttrs);

    // Value
    const tdValue = document.createElement("td");
    tdValue.className = "value-cell";
    const masked = maskValue(item.record.value);
    tdValue.innerHTML = `<span class="val-text">${escapeHtml(masked)}</span> <button class="reveal-btn">reveal</button>`;
    const revealBtn = tdValue.querySelector(".reveal-btn") as HTMLButtonElement;
    let revealed = false;
    revealBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      revealed = !revealed;
      const textSpan = tdValue.querySelector(".val-text") as HTMLElement;
      textSpan.textContent = revealed ? item.record.value : masked;
      revealBtn.textContent = revealed ? "hide" : "reveal";
    });
    tr.appendChild(tdValue);

    // Status
    const tdStatus = document.createElement("td");
    tdStatus.innerHTML = `<span class="badge badge-${item.status}">${escapeHtml(item.status)}</span>`;
    if (item.reason) {
      tdStatus.title = item.reason;
    }
    tr.appendChild(tdStatus);

    cookieTbody.appendChild(tr);
  }

  renderPagination(totalPages);
}

function renderPagination(totalPages: number) {
  pagination.innerHTML = "";
  if (totalPages <= 1) return;

  const prevBtn = document.createElement("button");
  prevBtn.textContent = "« Prev";
  prevBtn.disabled = currentPage === 1;
  prevBtn.addEventListener("click", () => {
    currentPage--;
    renderTable();
  });
  pagination.appendChild(prevBtn);

  const span = document.createElement("span");
  span.textContent = ` Halaman ${currentPage} dari ${totalPages} `;
  pagination.appendChild(span);

  const nextBtn = document.createElement("button");
  nextBtn.textContent = "Next »";
  nextBtn.disabled = currentPage === totalPages;
  nextBtn.addEventListener("click", () => {
    currentPage++;
    renderTable();
  });
  pagination.appendChild(nextBtn);
}

async function handleGrantPermissions() {
  if (!currentPlan) return;

  const origins = buildOriginPermissions(currentPlan.domains);
  try {
    const granted = await requestPermissions({ origins });
    if (granted) {
      alert("✅ Izin domain berhasil diberikan!");
      await updatePlan();
    } else {
      alert("⚠️ Izin domain ditolak oleh pengguna.");
    }
  } catch (error) {
    alert(`Gagal meminta izin: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function handleApply() {
  if (!currentPlan) return;

  // Confirm
  const pendingCount = currentPlan.stats.pending;
  if (pendingCount === 0) {
    alert("Tidak ada cookie pending yang akan diterapkan.");
    return;
  }

  const confirmed = confirm(
    `Apakah Anda yakin ingin menerapkan ${pendingCount} cookies ke browser?`
  );
  if (!confirmed) return;

  showStep("progress");
  cancelRequested = false;

  const result = await executeImportPlan(currentPlan.items, {
    onProgress: (current, total) => {
      const percent = Math.round((current / total) * 100);
      progressFill.style.width = `${percent}%`;
      progressText.textContent = `${current} / ${total} (${percent}%)`;
    },
    onComplete: (results, stats) => {
      executionResults = results;
      showResults(results, stats);
    },
    shouldCancel: () => cancelRequested,
  });

  executionResults = result.results;
}

function showResults(results: ImportResult[], stats: ImportStatistics) {
  showStep("results");

  resultCreated.textContent = String(stats.created);
  resultUpdated.textContent = String(stats.updated);
  resultSkipped.textContent = String(stats.skipped);
  resultFailed.textContent = String(stats.failed);
  resultInvalid.textContent = String(stats.invalid);

  resultsTbody.innerHTML = "";

  for (const item of results) {
    const tr = document.createElement("tr");

    const tdName = document.createElement("td");
    tdName.textContent = item.record.name;
    tr.appendChild(tdName);

    const tdDomain = document.createElement("td");
    tdDomain.textContent = item.record.domain;
    tr.appendChild(tdDomain);

    const tdStatus = document.createElement("td");
    tdStatus.innerHTML = `<span class="badge badge-${item.status}">${escapeHtml(item.status)}</span>`;
    tr.appendChild(tdStatus);

    const tdReason = document.createElement("td");
    tdReason.textContent = item.reason || "-";
    tr.appendChild(tdReason);

    resultsTbody.appendChild(tr);
  }
}

function handleDownloadReport() {
  if (executionResults.length === 0) return;

  const sanitized = sanitizeImportResults(executionResults);
  const report = {
    generatedAt: new Date().toISOString(),
    totalRecords: sanitized.length,
    results: sanitized,
  };

  const json = JSON.stringify(report, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);

  const a = document.createElement("a");
  a.href = url;
  a.download = `import_report_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();

  URL.revokeObjectURL(url);
}

async function handleRefreshActiveTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) {
      await chrome.tabs.reload(tab.id);
      alert("Tab aktif berhasil direfresh.");
    }
  } catch (error) {
    alert(`Gagal merefresh tab: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function showStep(step: "upload" | "preview" | "progress" | "results") {
  stepUpload.classList.add("hidden");
  stepPreview.classList.add("hidden");
  stepProgress.classList.add("hidden");
  stepResults.classList.add("hidden");

  if (step === "upload") stepUpload.classList.remove("hidden");
  if (step === "preview") stepPreview.classList.remove("hidden");
  if (step === "progress") stepProgress.classList.remove("hidden");
  if (step === "results") stepResults.classList.remove("hidden");
}

function resetToUpload() {
  currentFile = null;
  currentPlan = null;
  selectedIndices.clear();
  executionResults = [];
  fileInput.value = "";
  fileInfo.classList.add("hidden");
  showStep("upload");
}

// Start
init();
