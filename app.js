// app.js — ManholeGuard Orchestration Controller
import { DataStore } from "./data.js";
import {
  initMap,
  locateUserGPS,
  flyToCoordinates,
  renderIncidentMarkers,
  findNearbyDuplicateReport,
  verifyContractorProximity
} from "./map.js";
import {
  updateKpiMetrics,
  renderAnalyticsCharts,
  exportReportsToCsv
} from "./analytics.js";

let currentState = { reports: [], manholes: [], adminLogs: [], isLive: false };
let compressedPhotoBlob = null;
let compressedPhotoDataUrl = "";
let pendingDuplicateMatch = null;
let pendingFormPayload = null;
let lastGeneratedReceiptText = "";

document.addEventListener("DOMContentLoaded", async () => {
  setupNavigationTabs();
  setupMapControls();
  setupPhotoUploadCompression();
  setupReportSubmissionForm();
  setupAdminConsole();
  setupModals();

  initMap(handleCoordinateUpdate);

  DataStore.subscribe((state) => {
    currentState = state;
    updateSyncStatusBadge(state.isLive);
    updateKpiMetrics(state.reports);
    applyMapFilters();
    renderAdminTables(state.reports, state.adminLogs);
    renderRegistryTable(state.manholes);
    const wardVal = document.getElementById("analyticsWardFilter")?.value || "ALL";
    renderAnalyticsCharts(state.reports, wardVal);
  });

  await DataStore.init();
});

function updateSyncStatusBadge(isLive) {
  const badge = document.getElementById("syncBadge");
  if (!badge) return;
  if (isLive) {
    badge.textContent = "LIVE FIREBASE CLOUD SYNC";
    badge.className = "sync-badge live";
  } else {
    badge.textContent = "LOCAL DEMO MODE";
    badge.className = "sync-badge offline";
  }
}

function setupNavigationTabs() {
  const buttons = document.querySelectorAll(".tab-btn");
  const views = document.querySelectorAll(".view-section");

  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      buttons.forEach((b) => b.classList.remove("active"));
      views.forEach((v) => v.classList.remove("active"));
      btn.classList.add("active");

      const targetId = btn.getAttribute("data-tab");
      document.getElementById(targetId)?.classList.add("active");

      if (targetId === "adminView") {
        const wardVal = document.getElementById("analyticsWardFilter")?.value || "ALL";
        renderAnalyticsCharts(currentState.reports, wardVal);
      }
    });
  });
}

function handleCoordinateUpdate({ lat, lng, addressText, wardName }) {
  document.getElementById("inputLat").value = lat.toFixed(6);
  document.getElementById("inputLng").value = lng.toFixed(6);
  document.getElementById("inputWard").value = wardName;
  document.getElementById("coordDisplay").textContent = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  document.getElementById("addressDisplay").textContent = `${addressText} (${wardName})`;
}

function setupMapControls() {
  document.getElementById("btnLocateMe")?.addEventListener("click", () => {
    locateUserGPS(handleCoordinateUpdate);
  });

  // Simulates an ESP32 Deep-Sleep Hardware Lid-Tilt Interrupt at current map pin
  document.getElementById("btnSimulateIoT")?.addEventListener("click", async () => {
    const lat = parseFloat(document.getElementById("inputLat").value);
    const lng = parseFloat(document.getElementById("inputLng").value);
    const ward = document.getElementById("inputWard").value || "Kondhwa Budruk";

    const duplicate = findNearbyDuplicateReport(lat, lng, currentState.reports, 20);
    if (duplicate) {
      await DataStore.mergeDuplicateReport(duplicate.report.ticket_id, "", true);
      alert(`ESP32 Hardware Interrupt correlated with ${duplicate.report.ticket_id} (within ${duplicate.distance}m). Ticket elevated to Hardware-Verified Critical!`);
      return;
    }

    await finalizeNewReport({
      lat,
      lng,
      ward,
      source: "ESP32 IoT Interrupt",
      category: "Missing Cover",
      severity: "Critical",
      description: "[AUTO-TELEMETRY] ESP32 reed-switch & tilt sensor triggered (>15 deg lid displacement). Battery: 94%."
    });
    alert("Simulated ESP32 Hardware Interrupt logged and synced in real time!");
  });

  document.getElementById("statusFilter")?.addEventListener("change", applyMapFilters);
  document.getElementById("categoryFilter")?.addEventListener("change", applyMapFilters);
}

function applyMapFilters() {
  const statusVal = document.getElementById("statusFilter")?.value || "ALL";
  const categoryVal = document.getElementById("categoryFilter")?.value || "ALL";

  const filtered = currentState.reports.filter((r) => {
    const matchStatus = statusVal === "ALL" || r.status === statusVal;
    const matchCat = categoryVal === "ALL" || r.category === categoryVal;
    return matchStatus && matchCat;
  });

  renderIncidentMarkers(filtered, async (ticketId) => {
    await DataStore.confirmExistingReport(ticketId);
    alert(`Verification logged for ticket ${ticketId}.`);
  });
}

function setupPhotoUploadCompression() {
  const fileInput = document.getElementById("inputPhoto");
  const previewWrap = document.getElementById("photoPreviewWrap");
  const previewImg = document.getElementById("photoPreviewImg");
  const clearBtn = document.getElementById("btnClearPhoto");

  fileInput?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const maxWidth = 800;
        const scale = Math.min(1, maxWidth / img.width);
        canvas.width = img.width * scale;
        canvas.height = img.height * scale;

        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        compressedPhotoDataUrl = canvas.toDataURL("image/jpeg", 0.72);
        canvas.toBlob(
          (blob) => {
            compressedPhotoBlob = blob;
          },
          "image/jpeg",
          0.72
        );

        previewImg.src = compressedPhotoDataUrl;
        previewWrap.classList.remove("hidden");
      };
      img.src = event.target.result;
    };
    reader.readAsDataURL(file);
  });

  clearBtn?.addEventListener("click", () => {
    fileInput.value = "";
    compressedPhotoBlob = null;
    compressedPhotoDataUrl = "";
    previewWrap.classList.add("hidden");
  });
}

function setupReportSubmissionForm() {
  const form = document.getElementById("hazardForm");

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById("btnSubmitReport");
    submitBtn.disabled = true;
    submitBtn.textContent = "Checking 20m Spatial Radius...";

    const lat = parseFloat(document.getElementById("inputLat").value);
    const lng = parseFloat(document.getElementById("inputLng").value);
    const ward = document.getElementById("inputWard").value || "Kondhwa Budruk";
    const category = document.getElementById("inputCategory").value;
    const severity = document.getElementById("inputSeverity").value;
    const description = document.getElementById("inputDescription").value.trim();

    pendingFormPayload = { lat, lng, ward, source: "Citizen GIS", category, severity, description };

    const duplicate = findNearbyDuplicateReport(lat, lng, currentState.reports, 20);
    if (duplicate) {
      pendingDuplicateMatch = duplicate.report;
      document.getElementById("duplicateModalText").textContent =
        `Active ticket ${duplicate.report.ticket_id} (${duplicate.report.category} - ${duplicate.report.status}) is already logged ${duplicate.distance}m away. Merge your verification into this ticket?`;
      document.getElementById("duplicateModal").classList.remove("hidden");
      submitBtn.disabled = false;
      submitBtn.textContent = "Dispatch Report & Generate SLA Ticket";
      return;
    }

    await finalizeNewReport(pendingFormPayload);
    submitBtn.disabled = false;
    submitBtn.textContent = "Dispatch Report & Generate SLA Ticket";
  });

  document.getElementById("btnCopyComplaint")?.addEventListener("click", () => {
    if (!lastGeneratedReceiptText) return;
    navigator.clipboard.writeText(lastGeneratedReceiptText);
    alert("Official Municipal Grievance Brief copied to clipboard!");
  });

  document.getElementById("btnNewReport")?.addEventListener("click", () => {
    document.getElementById("ticketReceipt").classList.add("hidden");
    document.getElementById("hazardForm").reset();
  });
}

async function finalizeNewReport(payload) {
  const randomDigits = Math.floor(1000 + Math.random() * 9000);
  const ticketId = `MG-2026-${randomDigits}`;
  const manholeId = `MG-${payload.ward.slice(0, 3).toUpperCase()}-${Math.floor(100 + Math.random() * 899)}`;

  const photoUrl = await DataStore.uploadEvidencePhoto(
    ticketId,
    compressedPhotoBlob,
    compressedPhotoDataUrl
  );

  const reportObj = {
    ticket_id: ticketId,
    manhole_id: manholeId,
    source: payload.source || "Citizen GIS",
    category: payload.category,
    severity: payload.severity,
    description: payload.description,
    lat: payload.lat,
    lng: payload.lng,
    ward: payload.ward,
    status: "Pending",
    confirmations: 1,
    assigned_officer: "Unassigned",
    photo_url: photoUrl,
    created_at: new Date().toISOString(),
    resolved_at: null
  };

  const manholeObj = {
    manhole_id: manholeId,
    ward: payload.ward,
    landmark: payload.description.slice(0, 48),
    lat: payload.lat,
    lng: payload.lng,
    source_type: payload.source || "Citizen GIS",
    status: payload.category
  };

  await DataStore.createReport(reportObj, manholeObj);

  if (payload.severity === "Critical") {
    await triggerTelegramAlert(reportObj);
  }

  document.getElementById("receiptTicketId").textContent = ticketId;
  document.getElementById("receiptMessage").textContent =
    `Synced to ${payload.ward} command queue (${payload.lat.toFixed(5)}, ${payload.lng.toFixed(5)}).`;
  document.getElementById("ticketReceipt").classList.remove("hidden");

  lastGeneratedReceiptText =
    `MANHOLEGUARD MUNICIPAL SLA NOTICE (${ticketId})\n` +
    `Classification: ${payload.category} | Priority: ${payload.severity}\n` +
    `Ward: ${payload.ward}\n` +
    `GIS Pin: https://www.openstreetmap.org/?mlat=${payload.lat}&mlon=${payload.lng}#map=18/${payload.lat}/${payload.lng}\n` +
    `Field Report: ${payload.description}`;

  document.getElementById("inputPhoto").value = "";
  compressedPhotoBlob = null;
  compressedPhotoDataUrl = "";
  document.getElementById("photoPreviewWrap").classList.add("hidden");
  document.getElementById("inputDescription").value = "";
}

async function triggerTelegramAlert(report) {
  const token = localStorage.getItem("mg_tg_token");
  const chatId = localStorage.getItem("mg_tg_chat");
  if (!token || !chatId) return;

  const message =
    `MANHOLEGUARD P1 CRITICAL ALERT\n` +
    `Ticket: ${report.ticket_id} (${report.source})\n` +
    `Issue: ${report.category}\n` +
    `Ward: ${report.ward}\n` +
    `Map: https://maps.google.com/?q=${report.lat},${report.lng}\n` +
    `Notes: ${report.description}`;

  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: message })
    });
  } catch {
    // Ignore network errors silently
  }
}

function setupModals() {
  document.getElementById("btnMergeTicket")?.addEventListener("click", async () => {
    if (!pendingDuplicateMatch) return;
    const photoUrl = await DataStore.uploadEvidencePhoto(
      pendingDuplicateMatch.ticket_id,
      compressedPhotoBlob,
      compressedPhotoDataUrl
    );
    await DataStore.mergeDuplicateReport(pendingDuplicateMatch.ticket_id, photoUrl, false);

    document.getElementById("duplicateModal").classList.add("hidden");
    document.getElementById("receiptTicketId").textContent = pendingDuplicateMatch.ticket_id;
    document.getElementById("receiptMessage").textContent =
      `Merged into existing active ticket ${pendingDuplicateMatch.ticket_id} (+1 verification).`;
    document.getElementById("ticketReceipt").classList.remove("hidden");
    pendingDuplicateMatch = null;
  });

  document.getElementById("btnForceNewTicket")?.addEventListener("click", async () => {
    document.getElementById("duplicateModal").classList.add("hidden");
    if (pendingFormPayload) {
      await finalizeNewReport(pendingFormPayload);
    }
    pendingDuplicateMatch = null;
  });

  document.getElementById("btnCloseImageModal")?.addEventListener("click", () => {
    document.getElementById("imageModal").classList.add("hidden");
  });
}

function setupAdminConsole() {
  document.getElementById("adminUnlockForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const pin = document.getElementById("adminPinInput").value.trim();
    if (pin === "1234") {
      document.getElementById("adminLockBox").classList.add("hidden");
      document.getElementById("adminDashboardContent").classList.remove("hidden");
      renderAnalyticsCharts(currentState.reports, "ALL");
    } else {
      alert("Invalid Passcode. Use 1234 for Evaluation.");
    }
  });

  document.getElementById("analyticsWardFilter")?.addEventListener("change", (e) => {
    renderAnalyticsCharts(currentState.reports, e.target.value);
  });

  document.getElementById("btnExportCsv")?.addEventListener("click", () => {
    exportReportsToCsv(currentState.reports);
  });

  const savedToken = localStorage.getItem("mg_tg_token") || "";
  const savedChat = localStorage.getItem("mg_tg_chat") || "";
  if (savedToken) document.getElementById("tgBotToken").value = savedToken;
  if (savedChat) document.getElementById("tgChatId").value = savedChat;

  document.getElementById("btnSaveTelegram")?.addEventListener("click", () => {
    const token = document.getElementById("tgBotToken").value.trim();
    const chat = document.getElementById("tgChatId").value.trim();
    localStorage.setItem("mg_tg_token", token);
    localStorage.setItem("mg_tg_chat", chat);
    document.getElementById("tgStatusText").textContent =
      token && chat ? "Webhook Status: Active" : "Webhook Status: Cleared";
  });

  document.getElementById("registrySearch")?.addEventListener("input", (e) => {
    const q = e.target.value.toLowerCase();
    const filtered = currentState.manholes.filter(
      (m) =>
        m.manhole_id.toLowerCase().includes(q) ||
        m.ward.toLowerCase().includes(q) ||
        m.landmark.toLowerCase().includes(q)
    );
    renderRegistryTable(filtered);
  });
}

function renderAdminTables(reports, logs) {
  const tbody = document.getElementById("adminReportsBody");
  if (tbody) {
    tbody.innerHTML = reports
      .map((r) => {
        const pillClass =
          r.status === "Resolved"
            ? "pill-resolved"
            : r.status === "In Progress"
            ? "pill-progress"
            : "pill-pending";

        const isIoT = (r.source || "").includes("ESP32") || (r.source || "").includes("IoT");

        const photoCell = r.photo_url
          ? `<button class="btn btn-ghost btn-sm" onclick="window.inspectPhoto('${r.ticket_id}', '${r.photo_url}')">Inspect</button>`
          : `<span class="muted-text">None</span>`;

        return `
          <tr>
            <td class="mono-text">${r.ticket_id}</td>
            <td>
              <span class="source-tag ${isIoT ? "iot" : ""}">${r.source || "Citizen GIS"}</span>
              <div style="margin-top:3px;"><strong>${r.category}</strong> (${r.severity})</div>
            </td>
            <td>${r.ward}<br><span class="mono-text">${Number(r.lat).toFixed(4)}, ${Number(r.lng).toFixed(4)}</span></td>
            <td>${photoCell}</td>
            <td class="mono-text">${r.confirmations || 1}</td>
            <td>
              <input type="text" id="off-${r.ticket_id}" value="${r.assigned_officer || "JE Ward Unit"}" style="min-width:135px;" />
            </td>
            <td>
              <select id="stat-${r.ticket_id}">
                <option value="Pending" ${r.status === "Pending" ? "selected" : ""}>Pending</option>
                <option value="In Progress" ${r.status === "In Progress" ? "selected" : ""}>In Progress</option>
                <option value="Resolved" ${r.status === "Resolved" ? "selected" : ""}>Resolved</option>
              </select>
              <div style="margin-top:4px;"><span class="status-pill ${pillClass}">${r.status}</span></div>
            </td>
            <td>
              <button class="btn btn-primary btn-sm" onclick="window.saveAdminRow('${r.ticket_id}', ${r.lat}, ${r.lng})">Update</button>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  const logsBody = document.getElementById("adminLogsBody");
  if (logsBody) {
    logsBody.innerHTML = logs
      .map(
        (l) => `
        <tr>
          <td class="mono-text">${l.log_id}</td>
          <td class="mono-text">${l.ticket_id}</td>
          <td>${l.action}</td>
          <td>${l.officer}</td>
          <td class="muted-text">${new Date(l.timestamp).toLocaleString()}</td>
        </tr>
      `
      )
      .join("");
  }
}

function renderRegistryTable(manholes) {
  const tbody = document.getElementById("registryTableBody");
  if (!tbody) return;
  tbody.innerHTML = manholes
    .map(
      (m) => `
      <tr>
        <td class="mono-text">${m.manhole_id}</td>
        <td>${m.ward}</td>
        <td>${m.landmark}</td>
        <td class="mono-text">${Number(m.lat).toFixed(5)}, ${Number(m.lng).toFixed(5)}</td>
        <td><span class="source-tag">${m.source_type || "Citizen GIS"}</span></td>
        <td><strong>${m.status}</strong></td>
        <td>
          <button class="btn btn-secondary btn-sm" onclick="window.jumpToManhole(${m.lat}, ${m.lng})">Locate</button>
        </td>
      </tr>
    `
    )
    .join("");
}

window.saveAdminRow = async (ticketId, lat, lng) => {
  const newStatus = document.getElementById(`stat-${ticketId}`)?.value || "Pending";
  const officer = document.getElementById(`off-${ticketId}`)?.value || "Ward Engineer";
  const demoBypass = document.getElementById("chkDemoBypass")?.checked;

  let geoNote = "";
  if (newStatus === "Resolved") {
    if (demoBypass) {
      geoNote = "[Evaluator Demo Override]";
    } else {
      const check = await verifyContractorProximity(lat, lng, 15);
      if (!check.allowed) {
        alert(`GEO-FENCE LOCK BLOCKED CLOSURE: ${check.reason}`);
        return;
      }
      geoNote = `[15m GPS Verified: ${check.distance}m]`;
    }
  }

  await DataStore.updateTicketStatus(ticketId, newStatus, officer, geoNote);
  alert(`Ticket ${ticketId} updated to "${newStatus}" and recorded in admin_logs.`);
};

window.inspectPhoto = (ticketId, url) => {
  document.getElementById("imageModalTitle").textContent = `Geotagged Evidence — ${ticketId}`;
  document.getElementById("imageModalFull").src = url;
  document.getElementById("imageModal").classList.remove("hidden");
};

window.jumpToManhole = (lat, lng) => {
  document.querySelector('.tab-btn[data-tab="citizenView"]')?.click();
  flyToCoordinates(lat, lng);
};












