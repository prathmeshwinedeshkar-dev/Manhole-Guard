// map.js — ManholeGuard OpenStreetMap GIS, Haversine 20m Deduplication & 15m Geo-Fence Check
const DEFAULT_CENTER = [18.4636, 73.8682];

let map = null;
let selectionMarker = null;
let markersLayer = null;

export function initMap(onCoordinateSelected) {
  map = L.map("map", { zoomControl: true }).setView(DEFAULT_CENTER, 15);

  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);

  markersLayer = L.layerGroup().addTo(map);

  const pinIcon = L.divIcon({
    className: "mg-selector-pin",
    html: `<div style="
      width: 24px; height: 24px; border-radius: 50%;
      background: #06b6d4; border: 3px solid #ffffff;
      box-shadow: 0 0 0 7px rgba(6,182,212,0.35);
    "></div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12]
  });

  selectionMarker = L.marker(DEFAULT_CENTER, {
    draggable: true,
    icon: pinIcon
  }).addTo(map);

  selectionMarker.bindPopup("<strong>Target Manhole Pin</strong><br>Click map or drag pin to set exact GPS.").openPopup();

  map.on("click", (e) => {
    setSelectedCoordinates(e.latlng.lat, e.latlng.lng, onCoordinateSelected);
  });

  selectionMarker.on("dragend", () => {
    const pos = selectionMarker.getLatLng();
    setSelectedCoordinates(pos.lat, pos.lng, onCoordinateSelected);
  });

  return map;
}

export async function setSelectedCoordinates(lat, lng, callback) {
  if (!map || !selectionMarker) return;
  selectionMarker.setLatLng([lat, lng]);

  let addressText = "Kondhwa Budruk, Pune";
  let wardName = detectWard(lat, lng);

  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`,
      { headers: { "Accept-Language": "en" } }
    );
    if (res.ok) {
      const data = await res.json();
      if (data.display_name) {
        addressText = data.display_name.split(",").slice(0, 3).join(", ");
      }
      if (data.address && (data.address.suburb || data.address.neighbourhood)) {
        wardName = data.address.suburb || data.address.neighbourhood;
      }
    }
  } catch {
    // Keep offline fallback address silently
  }

  if (callback) {
    callback({ lat, lng, addressText, wardName });
  }
}

export function locateUserGPS(onCoordinateSelected) {
  if (!navigator.geolocation) {
    alert("Geolocation is not supported by your browser.");
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const { latitude, longitude } = pos.coords;
      map.setView([latitude, longitude], 17);
      setSelectedCoordinates(latitude, longitude, onCoordinateSelected);
    },
    () => {
      alert("Unable to access GPS. Please allow location access or tap the map directly.");
    },
    { enableHighAccuracy: true, timeout: 8000 }
  );
}

export function flyToCoordinates(lat, lng) {
  if (map) map.setView([lat, lng], 18);
}

export function renderIncidentMarkers(reports, onConfirmClick) {
  if (!markersLayer) return;
  markersLayer.clearLayers();

  reports.forEach((report) => {
    const color = getMarkerColor(report);
    const icon = L.divIcon({
      className: "mg-hazard-pin",
      html: `<div style="
        width: 18px; height: 18px; border-radius: 50%;
        background: ${color}; border: 2.5px solid #060a12;
        box-shadow: 0 0 12px ${color};
      "></div>`,
      iconSize: [18, 18],
      iconAnchor: [9, 9]
    });

    const marker = L.marker([report.lat, report.lng], { icon }).addTo(markersLayer);

    const photoHtml = report.photo_url
      ? `<img src="${report.photo_url}" alt="Evidence" style="width:100%;max-height:110px;object-fit:cover;border-radius:6px;margin-top:6px;" />`
      : "";

    const popupHtml = `
      <div style="min-width:220px;font-family:Inter,sans-serif;color:#0f172a;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
          <strong style="font-size:12px;">${report.ticket_id}</strong>
          <span style="font-size:10px;padding:2px 6px;border-radius:4px;background:${color};color:#fff;font-weight:700;">
            ${report.status}
          </span>
        </div>
        <div style="font-weight:700;font-size:13px;">${report.category} &bull; ${report.severity}</div>
        <div style="font-size:11px;color:#0284c7;font-weight:600;">Source: ${report.source || "Citizen GIS"}</div>
        <p style="font-size:12px;margin:4px 0;color:#334155;">${report.description}</p>
        <div style="font-size:11px;color:#475569;">
          Ward: <strong>${report.ward}</strong> &bull; Confirmations: <strong>${report.confirmations || 1}</strong>
        </div>
        ${photoHtml}
        <button
          data-confirm-id="${report.ticket_id}"
          style="margin-top:8px;width:100%;padding:6px;border:none;border-radius:5px;background:#0284c7;color:#fff;font-weight:600;font-size:11px;cursor:pointer;"
        >
          Verify Hazard Still Open (+1)
        </button>
      </div>
    `;

    marker.bindPopup(popupHtml);
    marker.on("popupopen", () => {
      const btn = document.querySelector(`button[data-confirm-id="${report.ticket_id}"]`);
      if (btn && onConfirmClick) {
        btn.onclick = () => onConfirmClick(report.ticket_id);
      }
    });
  });
}

function getMarkerColor(report) {
  if (report.status === "Resolved") return "#10b981";
  if (report.category === "Missing Cover" || report.severity === "Critical") return "#ef4444";
  if (report.category === "Broken Lid") return "#f97316";
  return "#eab308";
}

/**
 * Haversine Formula: Surface distance in meters between two GPS coordinates.
 */
export function calculateDistanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function findNearbyDuplicateReport(lat, lng, reports, radiusMeters = 20) {
  for (const r of reports) {
    if (r.status === "Resolved") continue;
    const dist = calculateDistanceMeters(lat, lng, Number(r.lat), Number(r.lng));
    if (dist <= radiusMeters) {
      return { report: r, distance: Math.round(dist) };
    }
  }
  return null;
}

/**
 * 15-Meter Geo-Fenced Contractor Proof-of-Repair Verification
 */
export function verifyContractorProximity(targetLat, targetLng, maxMeters = 15) {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      resolve({ allowed: false, distance: null, reason: "Browser GPS unavailable." });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const dist = calculateDistanceMeters(
          pos.coords.latitude,
          pos.coords.longitude,
          Number(targetLat),
          Number(targetLng)
        );
        resolve({
          allowed: dist <= maxMeters,
          distance: Math.round(dist),
          reason: dist <= maxMeters ? "Within 15m Geo-Fence" : `Contractor is ${Math.round(dist)}m away (Max 15m allowed).`
        });
      },
      () => {
        resolve({ allowed: false, distance: null, reason: "GPS permission denied on field device." });
      },
      { enableHighAccuracy: true, timeout: 7000 }
    );
  });
}

function detectWard(lat, lng) {
  if (lat > 18.465 && lng < 73.866) return "Bibwewadi";
  if (lat < 18.458) return "Katraj";
  return "Kondhwa Budruk";
}




