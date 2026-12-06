// analytics.js — ManholeGuard SLA Metrics, Chart.js Visualizations & Audit CSV Exporter
let categoryChartInstance = null;
let statusChartInstance = null;

export function updateKpiMetrics(reports) {
  const total = reports.length;
  const pending = reports.filter((r) => r.status === "Pending").length;
  const inProgress = reports.filter((r) => r.status === "In Progress").length;
  const resolvedList = reports.filter((r) => r.status === "Resolved");
  const resolved = resolvedList.length;

  let avgHoursText = "-- hrs";
  if (resolvedList.length > 0) {
    const totalHours = resolvedList.reduce((acc, r) => {
      if (!r.created_at || !r.resolved_at) return acc;
      const diffMs = new Date(r.resolved_at) - new Date(r.created_at);
      return acc + Math.max(0.5, diffMs / (1000 * 60 * 60));
    }, 0);
    avgHoursText = `${(totalHours / resolvedList.length).toFixed(1)} hrs`;
  }

  document.getElementById("kpiTotal").textContent = total;
  document.getElementById("kpiPending").textContent = pending;
  document.getElementById("kpiInProgress").textContent = inProgress;
  document.getElementById("kpiResolved").textContent = resolved;
  document.getElementById("kpiAvgTime").textContent = avgHoursText;
}

export function renderAnalyticsCharts(reports, wardFilter = "ALL") {
  const filtered =
    wardFilter === "ALL" ? reports : reports.filter((r) => r.ward === wardFilter);

  const missingCount = filtered.filter((r) => r.category === "Missing Cover").length;
  const brokenCount = filtered.filter((r) => r.category === "Broken Lid").length;
  const overflowCount = filtered.filter((r) => r.category === "Overflow").length;

  const pendingCount = filtered.filter((r) => r.status === "Pending").length;
  const progressCount = filtered.filter((r) => r.status === "In Progress").length;
  const resolvedCount = filtered.filter((r) => r.status === "Resolved").length;

  const catCanvas = document.getElementById("categoryChart");
  const statusCanvas = document.getElementById("statusChart");
  if (!catCanvas || !statusCanvas) return;

  if (categoryChartInstance) categoryChartInstance.destroy();
  if (statusChartInstance) statusChartInstance.destroy();

  categoryChartInstance = new Chart(catCanvas, {
    type: "bar",
    data: {
      labels: ["Missing Cover", "Broken Lid", "Overflow"],
      datasets: [
        {
          label: "Logged Hazards",
          data: [missingCount, brokenCount, overflowCount],
          backgroundColor: ["#ef4444", "#f97316", "#eab308"],
          borderRadius: 6
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: "#cbd5e1" }, grid: { display: false } },
        y: { beginAtZero: true, ticks: { color: "#94a3b8", stepSize: 1 }, grid: { color: "rgba(148,163,184,0.12)" } }
      }
    }
  });

  statusChartInstance = new Chart(statusCanvas, {
    type: "doughnut",
    data: {
      labels: ["Pending", "In Progress", "Resolved"],
      datasets: [
        {
          data: [pendingCount, progressCount, resolvedCount],
          backgroundColor: ["#ef4444", "#f97316", "#10b981"],
          borderWidth: 0
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: "bottom", labels: { color: "#cbd5e1", padding: 14 } }
      }
    }
  });
}

export function exportReportsToCsv(reports) {
  const headers = [
    "Ticket ID",
    "Asset ID",
    "Telemetry Source",
    "Category",
    "Severity",
    "Ward",
    "Latitude",
    "Longitude",
    "Status",
    "Confirmations",
    "Assigned Contractor",
    "Created At",
    "Resolved At",
    "Description"
  ];

  const rows = reports.map((r) => [
    r.ticket_id,
    r.manhole_id || "",
    r.source || "Citizen GIS",
    r.category,
    r.severity,
    r.ward,
    r.lat,
    r.lng,
    r.status,
    r.confirmations || 1,
    r.assigned_officer || "Unassigned",
    r.created_at,
    r.resolved_at || "",
    `"${(r.description || "").replace(/"/g, '""')}"`
  ]);

  const csvContent =
    "data:text/csv;charset=utf-8," +
    [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");

  const encodedUri = encodeURI(csvContent);
  const link = document.createElement("a");
  link.setAttribute("href", encodedUri);
  link.setAttribute("download", `ManholeGuard_Audit_Report_${new Date().toISOString().slice(0, 10)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}


