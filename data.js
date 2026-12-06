// data.js — ManholeGuard Real-Time Firebase Sync, Anonymous Auth & Cloud Storage
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js";
import {
  getAuth,
  signInAnonymously
} from "https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  updateDoc,
  onSnapshot,
  query,
  orderBy
} from "https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js";
import {
  getStorage,
  ref,
  uploadBytes,
  getDownloadURL
} from "https://www.gstatic.com/firebasejs/11.4.0/firebase-storage.js";

// =========================================================================
// PASTE YOUR FIREBASE WEB APP CONFIG KEYS BELOW
// =========================================================================
const firebaseConfig = {
    apiKey: "AIzaSyAt-j0lvhX4WX7Qe_j2-b1csISpiVIEDfE",
    authDomain: "manholeguard-b2g.firebaseapp.com",
    projectId: "manholeguard-b2g",
    storageBucket: "manholeguard-b2g.firebasestorage.app",
    messagingSenderId: "1044096356338",
    appId: "1:1044096356338:web:40668c223c5a3d874de56b",
    measurementId: "G-T9R97EMPDZ"
  };

const isFirebaseConfigured = firebaseConfig.apiKey !== "YOUR_API_KEY";
let db = null;
let storage = null;
let auth = null;
let currentSessionUid = "local-anon-session";

if (isFirebaseConfigured) {
  const app = initializeApp(firebaseConfig);
  db = getFirestore(app);
  storage = getStorage(app);
  auth = getAuth(app);
}

// Pre-seeded Pune Smart-City Telemetry Data
const SEED_MANHOLES = [
  {
    manhole_id: "MG-ASSET-101",
    ward: "Kondhwa Budruk",
    landmark: "VIT Pune Main Gate Corridor, Kondhwa",
    lat: 18.4636,
    lng: 73.8682,
    source_type: "Citizen + IoT Node",
    status: "Missing Cover"
  },
  {
    manhole_id: "MG-ASSET-102",
    ward: "Kondhwa Budruk",
    landmark: "Tilekar Nagar Junction, Kondhwa",
    lat: 18.4609,
    lng: 73.8715,
    source_type: "Citizen GIS",
    status: "Broken Lid"
  },
  {
    manhole_id: "MG-ASSET-103",
    ward: "Bibwewadi",
    landmark: "Upper Indira Nagar Bus Terminal",
    lat: 18.4668,
    lng: 73.8644,
    source_type: "Citizen GIS",
    status: "Operational"
  },
  {
    manhole_id: "MG-ASSET-104",
    ward: "Katraj",
    landmark: "Katraj-Kondhwa Bypass Signal",
    lat: 18.4545,
    lng: 73.8698,
    source_type: "ESP32 Telemetry",
    status: "Overflow"
  }
];

const SEED_REPORTS = [
  {
    ticket_id: "MG-2026-1001",
    manhole_id: "MG-ASSET-101",
    source: "Citizen GIS",
    category: "Missing Cover",
    severity: "Critical",
    description: "Uncovered storm-drain chamber near pedestrian crossing; immediate two-wheeler hazard.",
    lat: 18.4636,
    lng: 73.8682,
    ward: "Kondhwa Budruk",
    status: "Pending",
    confirmations: 5,
    assigned_officer: "Unassigned",
    photo_url: "",
    reporter_uid: "seed-uid-01",
    created_at: new Date(Date.now() - 3600 * 1000 * 4).toISOString(),
    resolved_at: null
  },
  {
    ticket_id: "MG-2026-1002",
    manhole_id: "MG-ASSET-102",
    source: "Citizen GIS",
    category: "Broken Lid",
    severity: "High",
    description: "Cast-iron cover cracked and tilted 20 degrees under heavy bus traffic.",
    lat: 18.4609,
    lng: 73.8715,
    ward: "Kondhwa Budruk",
    status: "In Progress",
    confirmations: 3,
    assigned_officer: "JE S. Kulkarni (Ward 41)",
    photo_url: "",
    reporter_uid: "seed-uid-02",
    created_at: new Date(Date.now() - 3600 * 1000 * 16).toISOString(),
    resolved_at: null
  },
  {
    ticket_id: "MG-2026-1003",
    manhole_id: "MG-ASSET-103",
    source: "Citizen GIS",
    category: "Overflow",
    severity: "Moderate",
    description: "Silt blockage cleared and heavy-duty RCC lid reseated with 15m geo-verification.",
    lat: 18.4668,
    lng: 73.8644,
    ward: "Bibwewadi",
    status: "Resolved",
    confirmations: 4,
    assigned_officer: "JE R. Deshmukh (Ward 40)",
    photo_url: "",
    reporter_uid: "seed-uid-03",
    created_at: new Date(Date.now() - 3600 * 1000 * 28).toISOString(),
    resolved_at: new Date(Date.now() - 3600 * 1000 * 12).toISOString()
  }
];

const SEED_LOGS = [
  {
    log_id: "LOG-9001",
    ticket_id: "MG-2026-1003",
    action: "Status changed to Resolved [15m GPS Proof Verified]",
    officer: "JE R. Deshmukh (Ward 40)",
    timestamp: new Date(Date.now() - 3600 * 1000 * 12).toISOString()
  }
];

export const DataStore = {
  reports: [],
  manholes: [],
  adminLogs: [],
  listeners: [],

  subscribe(callback) {
    this.listeners.push(callback);
  },

  notify() {
    const payload = {
      reports: this.reports,
      manholes: this.manholes,
      adminLogs: this.adminLogs,
      isLive: isFirebaseConfigured,
      sessionUid: currentSessionUid
    };
    this.listeners.forEach((cb) => cb(payload));
  },

  async init() {
    if (isFirebaseConfigured) {
      try {
        // Zero-login cryptographic session via Firebase Anonymous Auth (DPDP Act compliant)
        const cred = await signInAnonymously(auth);
        currentSessionUid = cred.user.uid;
      } catch (err) {
        console.warn("Anonymous auth notice:", err.message);
      }

      const qReports = query(collection(db, "reports"), orderBy("created_at", "desc"));
      onSnapshot(qReports, async (snapshot) => {
        if (snapshot.empty) {
          for (const r of SEED_REPORTS) await setDoc(doc(db, "reports", r.ticket_id), r);
          for (const m of SEED_MANHOLES) await setDoc(doc(db, "manholes", m.manhole_id), m);
          for (const l of SEED_LOGS) await setDoc(doc(db, "admin_logs", l.log_id), l);
          return;
        }
        this.reports = snapshot.docs.map((d) => d.data());
        this.notify();
      });

      onSnapshot(collection(db, "manholes"), (snapshot) => {
        this.manholes = snapshot.docs.map((d) => d.data());
        this.notify();
      });

      const qLogs = query(collection(db, "admin_logs"), orderBy("timestamp", "desc"));
      onSnapshot(qLogs, (snapshot) => {
        this.adminLogs = snapshot.docs.map((d) => d.data());
        this.notify();
      });
    } else {
      this.reports = JSON.parse(localStorage.getItem("mg_reports_v1")) || SEED_REPORTS;
      this.manholes = JSON.parse(localStorage.getItem("mg_manholes_v1")) || SEED_MANHOLES;
      this.adminLogs = JSON.parse(localStorage.getItem("mg_logs_v1")) || SEED_LOGS;
      this._persistLocal();
      this.notify();
    }
  },

  _persistLocal() {
    localStorage.setItem("mg_reports_v1", JSON.stringify(this.reports));
    localStorage.setItem("mg_manholes_v1", JSON.stringify(this.manholes));
    localStorage.setItem("mg_logs_v1", JSON.stringify(this.adminLogs));
  },

  async uploadEvidencePhoto(ticketId, blob, fallbackDataUrl) {
    return fallbackDataUrl || "";
  },

  async createReport(reportObj, manholeObj) {
    reportObj.reporter_uid = currentSessionUid;
    if (isFirebaseConfigured) {
      await setDoc(doc(db, "reports", reportObj.ticket_id), reportObj);
      if (manholeObj) {
        await setDoc(doc(db, "manholes", manholeObj.manhole_id), manholeObj);
      }
    } else {
      this.reports.unshift(reportObj);
      if (manholeObj) this.manholes.unshift(manholeObj);
      this._persistLocal();
      this.notify();
    }
  },

  async mergeDuplicateReport(ticketId, newPhotoUrl, upgradeToIoT = false) {
    const target = this.reports.find((r) => r.ticket_id === ticketId);
    if (!target) return;

    const updates = {
      confirmations: (target.confirmations || 1) + 1,
      photo_url: newPhotoUrl || target.photo_url,
      source: upgradeToIoT ? "Citizen + ESP32 Verified" : target.source,
      severity: upgradeToIoT ? "Critical" : target.severity
    };

    if (isFirebaseConfigured) {
      await updateDoc(doc(db, "reports", ticketId), updates);
    } else {
      Object.assign(target, updates);
      this._persistLocal();
      this.notify();
    }
  },

  async confirmExistingReport(ticketId) {
    const target = this.reports.find((r) => r.ticket_id === ticketId);
    if (!target) return;
    const nextCount = (target.confirmations || 1) + 1;

    if (isFirebaseConfigured) {
      await updateDoc(doc(db, "reports", ticketId), { confirmations: nextCount });
    } else {
      target.confirmations = nextCount;
      this._persistLocal();
      this.notify();
    }
  },

  async updateTicketStatus(ticketId, newStatus, officerName, geoVerificationNote = "") {
    const resolvedAt = newStatus === "Resolved" ? new Date().toISOString() : null;
    const logEntry = {
      log_id: `LOG-${Math.floor(1000 + Math.random() * 9000)}`,
      ticket_id: ticketId,
      action: `Status changed to ${newStatus} ${geoVerificationNote}`.trim(),
      officer: officerName || "Ward Engineer",
      timestamp: new Date().toISOString()
    };

    if (isFirebaseConfigured) {
      await updateDoc(doc(db, "reports", ticketId), {
        status: newStatus,
        assigned_officer: officerName,
        resolved_at: resolvedAt
      });
      await setDoc(doc(db, "admin_logs", logEntry.log_id), logEntry);
    } else {
      const target = this.reports.find((r) => r.ticket_id === ticketId);
      if (target) {
        target.status = newStatus;
        target.assigned_officer = officerName;
        target.resolved_at = resolvedAt;
      }
      this.adminLogs.unshift(logEntry);
      this._persistLocal();
      this.notify();
    }
  }
};




