import React, { useState, useEffect, useRef, useCallback } from "react";
import { X, Plus, CalendarDays, Users, ChevronLeft, ChevronRight, Stethoscope, BedDouble, Trash2, Undo2, Pencil, Check } from "lucide-react";

const ROLES = [
  { key: "admin", label: "管理", capacity: 1, color: "#7A6A9E", compact: true },
  { key: "leader", label: "リーダー", capacity: 1, color: "#C4622D", compact: true },
  { key: "late", label: "遅出", capacity: 1, color: "#5C8A75", compact: true },
  { key: "cath", label: "カテ", capacity: 3, color: "#B8862E", special: true, compact: true },
  { key: "endo", label: "内視鏡", capacity: 1, color: "#8A5A9E", special: true, compact: true },
  { key: "member", label: "メンバー", capacity: Infinity, color: "#3E6B9E" },
];
const WEEKDAY_JP = ["日", "月", "火", "水", "木", "金", "土"];
const BED_OPTIONS = ["ウォークイン", "1ベッド", "2ベッド", "3ベッド", "4ベッド", "5ベッド", "6ベッド", "処置室"];
const WARD_OPTIONS = ["2病棟", "3病棟", "4病棟", "HCU"];
const ROLE_FIXED_PHONE = { admin: "1292", leader: "1294(救急リーダー)", endo: "内視鏡担当", late: "遅出" };
const MEMBER_COLORS = ["#2B6CB0", "#C0392B", "#117864", "#8E44AD", "#B9770E", "#34495E", "#2E86AB", "#A24936"];
const TRIAGE_LEVELS = [
  { key: "emergency", label: "緊急", bg: "#C0392B", fg: "#fff", minutes: 15 },
  { key: "semi", label: "準緊急", bg: "#F1C40F", fg: "#1C2B39", minutes: 30 },
  { key: "low", label: "低緊急", bg: "#27AE60", fg: "#fff", minutes: 60 },
  { key: "non", label: "非緊急", bg: "#FFFFFF", fg: "#1C2B39", border: "#B0ABA0", minutes: 120 },
];
function triageStyle(key) {
  const t = TRIAGE_LEVELS.find((x) => x.key === key);
  if (!t) return { background: "#F1EFE8", color: "#8A8578", border: "1px solid #DAD6C8" };
  return { background: t.bg, color: t.fg, border: `1px solid ${t.border || t.bg}` };
}
const MEMBER_PHONE_OPTIONS = ["メンバー18", "メンバー19", "メンバー20", "メンバー21", "メンバー22"];
const CATH_PHONE_OPTIONS = ["カテ1", "カテ2", "カテ3"];
const SELECTABLE_PHONE_OPTIONS = { member: MEMBER_PHONE_OPTIONS, cath: CATH_PHONE_OPTIONS };

function uid() {
  return Math.random().toString(36).slice(2, 9);
}
function toDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function isWeekday(dateStr) {
  const day = new Date(dateStr + "T00:00:00").getDay();
  return day >= 1 && day <= 5;
}
function monthKeyOf(dateStr) {
  return dateStr.slice(0, 7);
}
function bedCapacity(bedName) {
  return bedName === "処置室" || bedName === "ウォークイン" ? Infinity : 1;
}
function nowTimeStr() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
function daysInMonth(monthKey) {
  const [y, m] = monthKey.split("-").map(Number);
  const count = new Date(y, m, 0).getDate();
  return Array.from({ length: count }, (_, i) => {
    const dd = String(i + 1).padStart(2, "0");
    return `${monthKey}-${dd}`;
  });
}

export default function ERRoleBoard() {
  const [date, setDate] = useState(toDateStr(new Date()));
  const [staffToday, setStaffToday] = useState([]);
  const [patients, setPatients] = useState([]);
  const [showSpecial, setShowSpecial] = useState(isWeekday(toDateStr(new Date())));
  const [loaded, setLoaded] = useState(false);
  const [view, setView] = useState("day"); // 'day' | 'month'
  const [monthRoster, setMonthRoster] = useState({});
  const [newName, setNewName] = useState("");
  const [newPatientName, setNewPatientName] = useState("");
  const [newComplaint, setNewComplaint] = useState("");
  const [selected, setSelected] = useState(null); // {kind:'staff'|'patient', id}
  const [drag, setDrag] = useState(null); // {kind, id, name, x, y}
  const [confirmingId, setConfirmingId] = useState(null);
  const [confirmingStaffId, setConfirmingStaffId] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState({ name: "", complaint: "" });
  const [canUndo, setCanUndo] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const historyRef = useRef([]);
  const prevRef = useRef(null);
  const skipHistoryRef = useRef(false);
  const dragInfo = useRef(null);
  const saveTimer = useRef(null);

  const monthKey = monthKeyOf(date);

  // load day
  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    historyRef.current = [];
    prevRef.current = null;
    skipHistoryRef.current = false;
    setCanUndo(false);
    (async () => {
      let dayRec = null;
      try {
        const res = await window.storage.get(`er-day:${date}`, false);
        if (res && res.value) dayRec = JSON.parse(res.value);
      } catch (e) {}
      let monthRec = {};
      try {
        const res2 = await window.storage.get(`er-month:${monthKey}`, false);
        if (res2 && res2.value) monthRec = JSON.parse(res2.value);
      } catch (e) {}
      if (cancelled) return;
      setMonthRoster(monthRec);
      if (dayRec) {
        const validKeys = new Set(ROLES.map((r) => r.key));
        const sanitized = (dayRec.staff || []).map((s) => {
          let roles = Array.isArray(s.roles) ? s.roles : s.role ? [s.role] : [];
          roles = roles.filter((r) => validKeys.has(r));
          const { role, ...rest } = s;
          return { ...rest, roles };
        });
        setStaffToday(sanitized);
        setPatients(dayRec.patients || []);
        setShowSpecial(typeof dayRec.showSpecial === "boolean" ? dayRec.showSpecial : isWeekday(date));
      } else {
        const names = monthRec[date] || [];
        setStaffToday(names.map((n) => ({ id: uid(), name: n, roles: [] })));
        setPatients([]);
        setShowSpecial(isWeekday(date));
      }
      setSelected(null);
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [date]);

  // autosave day
  useEffect(() => {
    if (!loaded) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      window.storage
        .set(`er-day:${date}`, JSON.stringify({ staff: staffToday, patients, showSpecial }), false)
        .catch(() => {});
    }, 400);
    return () => clearTimeout(saveTimer.current);
  }, [staffToday, patients, showSpecial, loaded, date]);

  // track history for undo (records the state BEFORE each change, skips the change caused by undo itself or by loading a new day)
  useEffect(() => {
    if (!loaded) return;
    if (prevRef.current) {
      if (skipHistoryRef.current) {
        skipHistoryRef.current = false;
      } else {
        historyRef.current.push(prevRef.current);
        if (historyRef.current.length > 30) historyRef.current.shift();
        setCanUndo(true);
      }
    }
    prevRef.current = { staffToday, patients };
  }, [staffToday, patients, loaded]);

  function handleUndo() {
    const hist = historyRef.current;
    if (hist.length === 0) return;
    const prev = hist.pop();
    skipHistoryRef.current = true;
    setStaffToday(prev.staffToday);
    setPatients(prev.patients);
    setCanUndo(hist.length > 0);
  }

  // reflect monthly roster changes into today's staff automatically (adds newly-listed names, never removes, auto-disambiguates duplicate names)
  useEffect(() => {
    if (!loaded) return;
    const names = monthRoster[date] || [];
    if (names.length === 0) return;
    setStaffToday((cur) => {
      const countMap = {};
      cur.forEach((s) => {
        countMap[s.name] = (countMap[s.name] || 0) + 1;
      });
      const monthCount = {};
      names.forEach((n) => {
        monthCount[n] = (monthCount[n] || 0) + 1;
      });
      const toAdd = [];
      Object.keys(monthCount).forEach((baseName) => {
        const needed = monthCount[baseName];
        const already = countMap[baseName] || 0;
        for (let i = already; i < needed; i++) {
          const finalName = i === 0 ? baseName : `${baseName}(${i + 1})`;
          toAdd.push({ id: uid(), name: finalName, roles: [] });
        }
      });
      if (toAdd.length === 0) return cur;
      return [...cur, ...toAdd];
    });
  }, [monthRoster, date, loaded]);

  // tick every 15s so triage reassessment alerts stay up to date
  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);

  function saveMonth(next) {
    setMonthRoster(next);
    window.storage.set(`er-month:${monthKey}`, JSON.stringify(next), false).catch(() => {});
  }

  function addStaff() {
    const name = newName.trim();
    if (!name) return;
    setStaffToday((s) => {
      const existingNames = s.map((x) => x.name);
      let finalName = name;
      if (existingNames.includes(finalName)) {
        let n = 2;
        while (existingNames.includes(`${name}(${n})`)) n++;
        finalName = `${name}(${n})`;
      }
      return [...s, { id: uid(), name: finalName, roles: [] }];
    });
    setNewName("");
  }

  function removeStaff(id) {
    setStaffToday((s) => s.filter((x) => x.id !== id));
    setPatients((p) => p.map((x) => (x.assignedTo === id ? { ...x, assignedTo: null } : x)));
    if (selected && selected.kind === "staff" && selected.id === id) setSelected(null);
  }

  function addPatient() {
    const name = newPatientName.trim();
    const complaint = newComplaint.trim();
    if (!name && !complaint) return;
    setPatients((p) => [...p, { id: uid(), bed: "", name, complaint, assignedTo: null, status: null, registeredAt: nowTimeStr() }]);
    setNewPatientName("");
    setNewComplaint("");
  }

  function removePatient(id) {
    setPatients((p) => p.filter((x) => x.id !== id));
    if (selected && selected.kind === "patient" && selected.id === id) setSelected(null);
  }

  function startEditPatient(p) {
    setEditDraft({ name: p.name, complaint: p.complaint || "" });
    setEditingId(p.id);
  }

  function saveEditPatient() {
    if (!editingId) return;
    setPatients((list) =>
      list.map((p) =>
        p.id === editingId
          ? { ...p, name: editDraft.name.trim() || p.name, complaint: editDraft.complaint.trim() }
          : p
      )
    );
    setEditingId(null);
  }

  const assignRole = useCallback((staffId, roleKey) => {
    setStaffToday((list) => {
      const role = ROLES.find((r) => r.key === roleKey);
      const fixedPhone = ROLE_FIXED_PHONE[roleKey];
      let updated = list.map((s) => {
        if (s.id !== staffId) return s;
        if (s.roles.includes(roleKey)) return s;
        return { ...s, roles: [...s.roles, roleKey], phone: fixedPhone || s.phone };
      });
      if (role && role.capacity === 1) {
        // bump whoever else currently holds this single-slot role (only that role, their other roles stay intact)
        updated = updated.map((s) =>
          s.id !== staffId && s.roles.includes(roleKey) ? { ...s, roles: s.roles.filter((r) => r !== roleKey) } : s
        );
      }
      return updated;
    });
  }, []);

  // roleKey omitted => unassign every role (used when dropping a "whole person" chip, e.g. from the unassigned pool, onto the pool zone)
  const removeAssignmentOnly = useCallback((staffId, roleKey) => {
    setStaffToday((list) =>
      list.map((s) => (s.id === staffId ? { ...s, roles: roleKey ? s.roles.filter((r) => r !== roleKey) : [] } : s))
    );
  }, []);

  const assignPatient = useCallback((patientId, staffIdOrNull) => {
    setPatients((list) => list.map((p) => (p.id === patientId ? { ...p, assignedTo: staffIdOrNull, status: null } : p)));
  }, []);

  const setDisposition = useCallback((patientId, status) => {
    setPatients((list) => list.map((p) => (p.id === patientId ? { ...p, status } : p)));
  }, []);

  const setBed = useCallback((patientId, bedName) => {
    setPatients((list) => {
      let updated = list.map((p) => (p.id === patientId ? { ...p, bed: bedName } : p));
      if (bedCapacity(bedName) === 1) {
        updated = updated.map((p) => (p.bed === bedName && p.id !== patientId ? { ...p, bed: "" } : p));
      }
      return updated;
    });
  }, []);

  const setTriage = useCallback((patientId, triageKey) => {
    setPatients((list) =>
      list.map((p) =>
        p.id === patientId ? { ...p, triage: triageKey || null, triageSetAt: triageKey ? Date.now() : null, examined: false } : p
      )
    );
  }, []);

  const reassessTriage = useCallback((patientId) => {
    setPatients((list) => list.map((p) => (p.id === patientId && p.triage ? { ...p, triageSetAt: Date.now(), examined: false } : p)));
  }, []);

  const setExamined = useCallback((patientId, examined) => {
    setPatients((list) => list.map((p) => (p.id === patientId ? { ...p, examined } : p)));
  }, []);

  const setWard = useCallback((patientId, ward) => {
    setPatients((list) => list.map((p) => (p.id === patientId ? { ...p, ward: ward || null } : p)));
  }, []);

  // pointer drag handling
  // Touch devices treat any raw vertical finger-move as "start scrolling" unless we hold the
  // gesture very still for a beat first. So: briefly arm (long-press) before a move counts as a
  // drag; movement before arming is treated as a scroll intent and applied manually (we keep
  // touch-action:none on chips so the browser never fights us for the gesture).
  const ARM_DELAY = 160; // ms
  const SCROLL_INTENT_PX = 8;
  const DRAG_START_PX = 10;

  function findScrollParent(el) {
    let node = el && el.parentElement;
    while (node && node !== document.body && node !== document.documentElement) {
      const cs = window.getComputedStyle(node);
      if ((cs.overflowY === "auto" || cs.overflowY === "scroll") && node.scrollHeight > node.clientHeight + 1) {
        return node;
      }
      node = node.parentElement;
    }
    return null;
  }

  function onChipPointerDown(e, kind, id, name, contextRole) {
    e.currentTarget.setPointerCapture && e.currentTarget.setPointerCapture(e.pointerId);
    const info = {
      kind,
      id,
      name,
      contextRole: contextRole || null,
      startX: e.clientX,
      startY: e.clientY,
      lastY: e.clientY,
      moved: false,
      armed: false,
      scrolling: false,
      scrollEl: findScrollParent(e.currentTarget),
      armTimer: null,
    };
    info.armTimer = setTimeout(() => {
      if (dragInfo.current === info && !info.scrolling) info.armed = true;
    }, ARM_DELAY);
    dragInfo.current = info;
  }
  function onPointerMoveGlobal(e) {
    if (!dragInfo.current) return;
    const info = dragInfo.current;
    const dx = e.clientX - info.startX;
    const dy = e.clientY - info.startY;

    if (!info.armed && !info.scrolling) {
      if (Math.hypot(dx, dy) > SCROLL_INTENT_PX) {
        info.scrolling = true;
        if (info.armTimer) clearTimeout(info.armTimer);
      } else {
        return;
      }
    }

    if (info.scrolling) {
      if (info.scrollEl) info.scrollEl.scrollTop -= e.clientY - info.lastY;
      info.lastY = e.clientY;
      return;
    }

    if (!info.moved && Math.hypot(dx, dy) > DRAG_START_PX) info.moved = true;
    if (info.moved) {
      setDrag({ kind: info.kind, id: info.id, name: info.name, x: e.clientX, y: e.clientY });
    }
  }
  function onPointerUpGlobal(e) {
    const info = dragInfo.current;
    if (!info) return;
    if (info.armTimer) clearTimeout(info.armTimer);
    if (info.scrolling) {
      dragInfo.current = null;
      return;
    }
    if (info.moved) {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      if (info.kind === "staff") {
        const patientTarget = el && el.closest ? el.closest("[data-patient]") : null;
        if (patientTarget) {
          assignPatient(patientTarget.getAttribute("data-patient"), info.id);
        } else {
          const zone = el && el.closest ? el.closest("[data-zone]") : null;
          if (zone) {
            const roleKey = zone.getAttribute("data-zone");
            if (roleKey === "pool") removeAssignmentOnly(info.id, info.contextRole);
            else if (ROLES.some((r) => r.key === roleKey)) assignRole(info.id, roleKey);
          }
        }
      } else if (info.kind === "patient") {
        const staffTarget = el && el.closest ? el.closest("[data-staff]") : null;
        if (staffTarget) {
          assignPatient(info.id, staffTarget.getAttribute("data-staff"));
        } else {
          const zone = el && el.closest ? el.closest("[data-zone]") : null;
          const zk = zone && zone.getAttribute("data-zone");
          if (zk === "unplaced") {
            setBed(info.id, "");
            assignPatient(info.id, null);
          } else if (zk === "trash") {
            setDisposition(info.id, "trash");
          } else if (zk && zk.indexOf("bed:") === 0) {
            setBed(info.id, zk.slice(4));
          } else if (zk === "home" || zk === "admitted") {
            setDisposition(info.id, zk);
          }
        }
      }
      setDrag(null);
      setSelected(null);
    } else {
      // tap
      setSelected((cur) => {
        if (cur && !(cur.kind === info.kind && cur.id === info.id)) {
          if (cur.kind === "patient" && info.kind === "staff") {
            assignPatient(cur.id, info.id);
            return null;
          }
          if (cur.kind === "staff" && info.kind === "patient") {
            assignPatient(info.id, cur.id);
            return null;
          }
          return { kind: info.kind, id: info.id, contextRole: info.contextRole };
        }
        return cur && cur.kind === info.kind && cur.id === info.id ? null : { kind: info.kind, id: info.id, contextRole: info.contextRole };
      });
    }
    dragInfo.current = null;
  }

  useEffect(() => {
    window.addEventListener("pointermove", onPointerMoveGlobal);
    window.addEventListener("pointerup", onPointerUpGlobal);
    return () => {
      window.removeEventListener("pointermove", onPointerMoveGlobal);
      window.removeEventListener("pointerup", onPointerUpGlobal);
    };
  }, [assignRole, removeAssignmentOnly, assignPatient, setDisposition, setBed]);

  function onZoneTap(zoneKey) {
    if (!selected) return;
    if (zoneKey === "pool" && selected.kind === "staff") removeAssignmentOnly(selected.id, selected.contextRole);
    else if (zoneKey === "unplaced" && selected.kind === "patient") {
      setBed(selected.id, "");
      assignPatient(selected.id, null);
    } else if (zoneKey === "trash" && selected.kind === "patient") {
      setDisposition(selected.id, "trash");
    } else if (zoneKey.indexOf("bed:") === 0 && selected.kind === "patient") {
      setBed(selected.id, zoneKey.slice(4));
    } else if ((zoneKey === "home" || zoneKey === "admitted") && selected.kind === "patient") {
      setDisposition(selected.id, zoneKey);
    } else if (selected.kind === "staff" && ROLES.some((r) => r.key === zoneKey)) assignRole(selected.id, zoneKey);
    setSelected(null);
  }

  const pool = staffToday.filter((s) => s.roles.length === 0);
  const unplacedPatients = patients.filter((p) => !p.bed && !p.status);
  const dispositionedPatients = patients.filter((p) => p.status === "home" || p.status === "admitted");
  const trashedPatients = patients.filter((p) => p.status === "trash");
  const visibleRoles = ROLES.filter((r) => r.key !== "member" && (!r.special || showSpecial));
  const memberRole = ROLES.find((r) => r.key === "member");
  const membersToday = staffToday.filter((s) => s.roles.length > 0);

  function triageOverdue(p) {
    if (!p.triage || !p.triageSetAt || p.status || p.examined) return false;
    const level = TRIAGE_LEVELS.find((t) => t.key === p.triage);
    if (!level) return false;
    return nowTick - p.triageSetAt >= level.minutes * 60000;
  }
  const overdueTriagePatients = patients.filter(triageOverdue);
  function patientsInBed(bedName) {
    return patients.filter((p) => p.bed === bedName && !p.status);
  }

  function getStaffColor(s) {
    if (!s || !s.roles || s.roles.length === 0) return "#B0ABA0";
    const primary = s.roles[0];
    if (primary === "member") {
      const members = staffToday.filter((x) => x.roles.includes("member"));
      const idx = members.findIndex((x) => x.id === s.id);
      return MEMBER_COLORS[idx >= 0 ? idx % MEMBER_COLORS.length : 0];
    }
    const role = ROLES.find((r) => r.key === primary);
    return role ? role.color : "#B0ABA0";
  }
  const dow = new Date(date + "T00:00:00").getDay();

  function shiftDate(delta) {
    const d = new Date(date + "T00:00:00");
    d.setDate(d.getDate() + delta);
    setDate(toDateStr(d));
  }

  function updatePhone(id, phone) {
    setStaffToday((list) => list.map((s) => (s.id === id ? { ...s, phone } : s)));
  }

  function StaffChip({ s, compact, showPatients = true, contextRole = null }) {
    const isSelected = selected && selected.kind === "staff" && selected.id === s.id;
    const isDragging = drag && drag.kind === "staff" && drag.id === s.id;
    const myPatients = patients.filter((p) => p.assignedTo === s.id && !p.status);
    const primaryRole = s.roles[0];
    const hasRoles = s.roles.length > 0;
    return (
      <div
        data-staff={s.id}
        onPointerDown={(e) => onChipPointerDown(e, "staff", s.id, s.name, contextRole)}
        onClick={(e) => e.stopPropagation()}
        style={{
          touchAction: "none",
          userSelect: "none",
          opacity: isDragging ? 0.3 : 1,
          flexShrink: 0,
          boxSizing: "border-box",
          background: isSelected ? "#1C2B39" : "#fff",
          color: isSelected ? "#fff" : "#1C2B39",
          border: `1px solid ${isSelected ? "#1C2B39" : "#E4E1D6"}`,
          borderLeft: !isSelected && hasRoles ? `3px solid ${getStaffColor(s)}` : undefined,
          borderRadius: compact ? 8 : 10,
          padding: compact ? "6px 8px" : "10px 12px",
          cursor: "grab",
          minHeight: compact ? 34 : 48,
          boxShadow: isSelected ? "0 3px 10px rgba(28,43,57,0.28)" : "0 1px 2px rgba(28,36,48,0.06)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ flex: 1, fontSize: compact ? 13 : 16, fontWeight: 700, color: isSelected ? "#fff" : hasRoles ? getStaffColor(s) : "#1C2430" }}>
            {s.name}
            {showPatients && myPatients.length > 0 && (
              <span
                style={{
                  marginLeft: 6,
                  fontSize: compact ? 10 : 11,
                  fontWeight: 700,
                  background: isSelected ? "rgba(255,255,255,0.2)" : getStaffColor(s),
                  color: isSelected ? "#fff" : "#fff",
                  borderRadius: 999,
                  padding: "1px 6px",
                }}
              >
                {myPatients.length}
              </span>
            )}
          </span>
          {contextRole ? (
            <X
              size={compact ? 13 : 16}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                removeAssignmentOnly(s.id, contextRole);
              }}
              style={{ opacity: 0.5, cursor: "pointer" }}
            />
          ) : confirmingStaffId === s.id ? (
            <button
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                removeStaff(s.id);
                setConfirmingStaffId(null);
              }}
              style={{
                fontSize: compact ? 10 : 11,
                fontWeight: 700,
                color: "#fff",
                background: "#C0392B",
                border: "none",
                borderRadius: 6,
                padding: "2px 8px",
                cursor: "pointer",
                whiteSpace: "nowrap",
              }}
            >
              本当に削除?
            </button>
          ) : (
            <X
              size={compact ? 13 : 16}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setConfirmingStaffId(s.id);
                setTimeout(() => setConfirmingStaffId((cur) => (cur === s.id ? null : cur)), 3000);
              }}
              style={{ opacity: 0.5, cursor: "pointer" }}
            />
          )}
        </div>
        {s.roles.length > 1 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 3, marginTop: 3 }}>
            {s.roles.map((rk) => {
              const r = ROLES.find((x) => x.key === rk);
              if (!r) return null;
              return (
                <span
                  key={rk}
                  style={{
                    fontSize: compact ? 9 : 10,
                    fontWeight: 700,
                    color: isSelected ? "#fff" : r.color,
                    border: `1px solid ${isSelected ? "rgba(255,255,255,0.4)" : r.color}`,
                    borderRadius: 5,
                    padding: "0px 4px",
                  }}
                >
                  {r.label}
                </span>
              );
            })}
          </div>
        )}
        {ROLE_FIXED_PHONE[primaryRole] ? (
          <div
            className="mono"
            style={{
              width: "100%",
              marginTop: 4,
              border: `1px solid ${isSelected ? "rgba(255,255,255,0.3)" : "#E4E1D6"}`,
              background: isSelected ? "rgba(255,255,255,0.1)" : "#F1F5F1",
              color: isSelected ? "#fff" : "#5C6B60",
              borderRadius: 6,
              padding: compact ? "2px 6px" : "4px 8px",
              fontSize: compact ? 11 : 12,
              boxSizing: "border-box",
            }}
          >
            {ROLE_FIXED_PHONE[primaryRole]}
          </div>
        ) : SELECTABLE_PHONE_OPTIONS[primaryRole] ? (
          <select
            value={s.phone || ""}
            onChange={(e) => updatePhone(s.id, e.target.value)}
            onPointerDown={(e) => e.stopPropagation()}
            className="mono"
            style={{
              width: "100%",
              marginTop: 4,
              border: `1px solid ${isSelected ? "rgba(255,255,255,0.3)" : "#E4E1D6"}`,
              background: isSelected ? "rgba(255,255,255,0.1)" : "#FBF9F3",
              color: isSelected ? "#fff" : "#1C2B39",
              borderRadius: 6,
              padding: compact ? "2px 6px" : "4px 8px",
              fontSize: compact ? 11 : 12,
              boxSizing: "border-box",
            }}
          >
            <option value="">PHS未選択</option>
            {SELECTABLE_PHONE_OPTIONS[primaryRole].filter(
              (opt) => opt === s.phone || !staffToday.some((o) => o.id !== s.id && o.roles[0] === primaryRole && o.phone === opt)
            ).map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        ) : (
          <input
            value={s.phone || ""}
            onChange={(e) => updatePhone(s.id, e.target.value)}
            onPointerDown={(e) => e.stopPropagation()}
            placeholder="PHS番号"
            className="mono"
            style={{
              width: "100%",
              marginTop: 4,
              border: `1px solid ${isSelected ? "rgba(255,255,255,0.3)" : "#E4E1D6"}`,
              background: isSelected ? "rgba(255,255,255,0.1)" : "#FBF9F3",
              color: isSelected ? "#fff" : "#1C2B39",
              borderRadius: 6,
              padding: compact ? "2px 6px" : "4px 8px",
              fontSize: compact ? 11 : 12,
              boxSizing: "border-box",
            }}
          />
        )}
        {showPatients && myPatients.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 6 }}>
            {myPatients.map((p) => (
              <div key={p.id} onPointerDown={(e) => e.stopPropagation()}>
                <PatientChip p={p} compact showNurse={false} />
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  function PatientChip({ p, compact, showNurse = true }) {
    const isSelected = selected && selected.kind === "patient" && selected.id === p.id;
    const isDragging = drag && drag.kind === "patient" && drag.id === p.id;
    const isConfirming = confirmingId === p.id;
    const isEditing = editingId === p.id;
    const nurse = p.assignedTo ? staffToday.find((s) => s.id === p.assignedTo) : null;
    const overdue = triageOverdue(p);
    return (
      <div
        data-patient={p.id}
        onPointerDown={(e) => onChipPointerDown(e, "patient", p.id, `${p.bed} ${p.name}`)}
        onClick={(e) => e.stopPropagation()}
        style={{
          touchAction: "none",
          userSelect: "none",
          opacity: isDragging ? 0.3 : 1,
          flexShrink: 0,
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
          gap: 2,
          background: isSelected ? "#2E7D6B" : "#fff",
          color: isSelected ? "#fff" : "#1C2B39",
          border: `${overdue ? 2 : 1}px solid ${overdue ? "#C0392B" : isConfirming ? "#C0392B" : isSelected ? "#2E7D6B" : "#E4E1D6"}`,
          borderLeft: p.bed === "ウォークイン" && p.triage ? `4px solid ${triageStyle(p.triage).background}` : undefined,
          animation: overdue ? "triagePulse 1.4s infinite" : undefined,
          boxShadow: isSelected ? "0 3px 10px rgba(46,125,109,0.3)" : "0 1px 2px rgba(28,36,48,0.06)",
          borderRadius: compact ? 7 : 10,
          padding: compact ? "4px 6px" : "10px 12px",
          fontSize: compact ? 12 : 14,
          cursor: "grab",
          minHeight: compact ? 28 : 44,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: compact ? 6 : 8 }}>
          <BedDouble size={compact ? 11 : 14} color={isSelected ? "#fff" : "#2E7D6B"} />
          <span className="mono" style={{ fontWeight: 700, fontSize: compact ? 11 : 13 }}>{p.bed}</span>
          {isEditing ? (
            <input
              value={editDraft.name}
              onChange={(e) => setEditDraft((d) => ({ ...d, name: e.target.value }))}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.key === "Enter" && saveEditPatient()}
              autoFocus
              style={{ flex: 1, minWidth: 60, fontSize: compact ? 12 : 14, fontWeight: 600, border: "1px solid #DAD6C8", borderRadius: 6, padding: "2px 6px" }}
            />
          ) : (
            <span style={{ fontWeight: 600 }}>{p.name}</span>
          )}
          {!isEditing && p.bed === "ウォークイン" && (
            <select
              value={p.triage || ""}
              onChange={(e) => setTriage(p.id, e.target.value)}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              style={{
                fontSize: compact ? 10 : 11,
                fontWeight: 700,
                borderRadius: 6,
                padding: "1px 4px",
                cursor: "pointer",
                ...triageStyle(p.triage),
              }}
            >
              <option value="">未選択</option>
              {TRIAGE_LEVELS.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.label}
                </option>
              ))}
            </select>
          )}
          {!isEditing && overdue && (
            <span
              className="mono"
              style={{
                fontSize: compact ? 9 : 10,
                fontWeight: 700,
                color: "#fff",
                background: "#C0392B",
                borderRadius: 5,
                padding: "1px 5px",
                whiteSpace: "nowrap",
              }}
            >
              要再評価
            </span>
          )}
          <span style={{ flex: 1 }} />
          {!isConfirming && !isEditing && p.registeredAt && (
            <span className="mono" style={{ fontSize: compact ? 10 : 11, opacity: 0.55 }}>{p.registeredAt}</span>
          )}
          {isEditing ? (
            <>
              <Check
                size={compact ? 14 : 16}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  saveEditPatient();
                }}
                style={{ color: "#2E7D6B", cursor: "pointer" }}
              />
              <X
                size={compact ? 13 : 15}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setEditingId(null);
                }}
                style={{ opacity: 0.5, cursor: "pointer" }}
              />
            </>
          ) : isConfirming ? (
            <button
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setBed(p.id, "");
                assignPatient(p.id, null);
                setConfirmingId(null);
              }}
              style={{
                fontSize: compact ? 10 : 11,
                fontWeight: 700,
                color: "#fff",
                background: "#C0392B",
                border: "none",
                borderRadius: 6,
                padding: "2px 8px",
                cursor: "pointer",
                whiteSpace: "nowrap",
              }}
            >
              本当に戻す?
            </button>
          ) : (
            <>
              <Pencil
                size={compact ? 12 : 14}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  startEditPatient(p);
                }}
                style={{ opacity: 0.45, cursor: "pointer" }}
              />
              <X
                size={compact ? 12 : 15}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setConfirmingId(p.id);
                  setTimeout(() => setConfirmingId((cur) => (cur === p.id ? null : cur)), 3000);
                }}
                style={{ opacity: 0.5, cursor: "pointer" }}
              />
            </>
          )}
        </div>
        {isEditing ? (
          <input
            value={editDraft.complaint}
            onChange={(e) => setEditDraft((d) => ({ ...d, complaint: e.target.value }))}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.key === "Enter" && saveEditPatient()}
            placeholder="主訴"
            style={{ fontSize: compact ? 11 : 12, border: "1px solid #DAD6C8", borderRadius: 6, padding: "2px 6px", marginLeft: 4 }}
          />
        ) : (
          p.complaint && <div style={{ fontSize: compact ? 11 : 12, opacity: 0.75, paddingLeft: 4 }}>{p.complaint}</div>
        )}
        {showNurse && nurse && (
          <div
            style={{
              fontSize: compact ? 11 : 12,
              fontWeight: 700,
              color: isSelected ? "#fff" : getStaffColor(nurse),
              paddingLeft: 4,
            }}
          >
            👤 {nurse.name}
          </div>
        )}
        {!isEditing && p.bed === "ウォークイン" && p.triage && (
          <div style={{ display: "flex", gap: 4, marginTop: 3, paddingLeft: 4, flexWrap: "wrap" }}>
            <button
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                reassessTriage(p.id);
              }}
              style={{
                fontSize: compact ? 10 : 11,
                fontWeight: 700,
                color: overdue ? "#fff" : "#1C2430",
                background: overdue ? "#C0392B" : "#F1EFE8",
                border: "none",
                borderRadius: 5,
                padding: "2px 7px",
                cursor: "pointer",
              }}
            >
              再評価する
            </button>
            <button
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setExamined(p.id, !p.examined);
              }}
              style={{
                fontSize: compact ? 10 : 11,
                fontWeight: 700,
                color: p.examined ? "#fff" : "#2E7D6B",
                background: p.examined ? "#2E7D6B" : "#fff",
                border: `1px solid #2E7D6B`,
                borderRadius: 5,
                padding: "2px 7px",
                cursor: "pointer",
              }}
            >
              {p.examined ? "✓ 診察済み" : "診察済みにする"}
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div style={{ background: "#F3F1EC", minHeight: "100%", fontFamily: "'IBM Plex Sans','Hiragino Sans',sans-serif", color: "#1C2430", paddingBottom: 60 }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500;600;700&display=swap');
        .mono{font-family:'IBM Plex Mono',ui-monospace,monospace;}
        @keyframes triagePulse { 0%,100% { box-shadow: 0 0 0 0 rgba(192,57,43,0.55); } 50% { box-shadow: 0 0 0 4px rgba(192,57,43,0.15); } }
        select, input, button { font-family: inherit; }
      `}</style>

      {/* Header / nav — dark instrument-panel bar */}
      <div
        style={{
          background: "linear-gradient(135deg, #16202B 0%, #1C2A38 100%)",
          padding: "18px 20px",
          marginBottom: 20,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 12,
          boxShadow: "0 4px 16px rgba(20,30,40,0.25)",
        }}
      >
        <div>
          <div className="mono" style={{ fontSize: 10, color: "#E8A93C", textTransform: "uppercase", letterSpacing: "0.18em", fontWeight: 600 }}>ER Board</div>
          <h1 style={{ fontSize: 21, fontWeight: 700, margin: "2px 0 0", color: "#fff", letterSpacing: "-0.01em" }}>救急室 役割・患者割り当て</h1>
        </div>
        <div style={{ display: "flex", gap: 4, background: "rgba(255,255,255,0.08)", borderRadius: 999, padding: 4 }}>
          <button onClick={() => setView("day")} style={tabBtn(view === "day")}>
            <CalendarDays size={14} /> 当日
          </button>
          <button onClick={() => setView("month")} style={tabBtn(view === "month")}>
            <Users size={14} /> 月間スタッフ登録
          </button>
        </div>
      </div>

      <div style={{ padding: "0 16px" }}>
      {view === "day" ? (
        <>
          {/* date nav */}
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14, flexWrap: "wrap" }}>
            <button onClick={() => shiftDate(-1)} style={iconBtn}><ChevronLeft size={18} /></button>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="mono" style={{ border: "1px solid #D8D5C8", borderRadius: 6, padding: "8px 10px", fontSize: 14, background: "#fff" }} />
            <button onClick={() => shiftDate(1)} style={iconBtn}><ChevronRight size={18} /></button>
            <span className="mono" style={{ fontSize: 13, color: "#8A8578" }}>({WEEKDAY_JP[dow]}曜日)</span>
            <button
              onClick={handleUndo}
              disabled={!canUndo}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                background: "#fff",
                border: "1px solid #E1DFD5",
                borderRadius: 999,
                padding: "8px 14px",
                fontSize: 13,
                fontWeight: 600,
                cursor: canUndo ? "pointer" : "default",
                opacity: canUndo ? 1 : 0.4,
                color: "#1C2430",
                boxShadow: "0 1px 3px rgba(28,36,48,0.08)",
              }}
            >
              <Undo2 size={15} /> 元に戻す
            </button>
            <label style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "#8A8578" }}>
              <input type="checkbox" checked={showSpecial} onChange={(e) => setShowSpecial(e.target.checked)} />
              内視鏡・カテ枠を表示
            </label>
          </div>

          {/* add staff for today */}
          <PanelTitle eyebrow="Staff Assignment" title="スタッフ・役割分担" accent="#E8A93C" />
          <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addStaff()}
              placeholder="本日追加のスタッフ名"
              style={{ flex: "1 1 200px", border: "1px solid #D8D5C8", borderRadius: 8, padding: "10px 12px", fontSize: 14 }}
            />
            <button onClick={addStaff} style={{ display: "flex", alignItems: "center", gap: 6, background: "#1C2430", color: "#fff", border: "none", borderRadius: 999, padding: "10px 18px", fontSize: 14, fontWeight: 600, cursor: "pointer", boxShadow: "0 2px 6px rgba(28,36,48,0.2)" }}>
              <Plus size={15} /> 追加
            </button>
          </div>

          {/* unassigned staff pool */}
          <div
            data-zone="pool"
            onClick={() => onZoneTap("pool")}
            style={{
              background: "#fff",
              border: "1.5px dashed #C7C2B4",
              borderRadius: 14,
              padding: 14,
              marginBottom: 16,
              minHeight: 72,
              maxHeight: 260,
              overflowY: "auto",
              boxShadow: "0 1px 4px rgba(28,36,48,0.04)",
            }}
          >
            <div style={{ fontSize: 11, color: "#A6791E", fontWeight: 700, marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.1em" }}>未割当スタッフ ({pool.length}名)</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {pool.map((s) => <StaffChip key={s.id} s={s} />)}
              {pool.length === 0 && <span style={{ fontSize: 13, color: "#C7C3B7" }}>全員割り当て済みです</span>}
            </div>
          </div>

          {/* role columns */}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginBottom: 22 }}>
            {visibleRoles.map((role) => {
              const list = staffToday.filter((s) => s.roles.includes(role.key));
              const full = role.capacity !== Infinity && list.length >= role.capacity;
              const single = role.compact;
              const scrollable = role.compact && role.capacity > 1;
              return (
                <div
                  key={role.key}
                  data-zone={role.key}
                  onClick={() => onZoneTap(role.key)}
                  style={{
                    background: "#fff",
                    border: `1px solid ${role.color}33`,
                    borderTop: `4px solid ${role.color}`,
                    borderRadius: 14,
                    boxShadow: "0 2px 8px rgba(28,36,48,0.06)",
                    padding: single ? 8 : 12,
                    minHeight: single ? 90 : 160,
                    maxHeight: scrollable ? 90 : undefined,
                    flex: single ? "0 1 110px" : "1 1 210px",
                    minWidth: single ? 100 : 190,
                    display: "flex",
                    flexDirection: "column",
                    overflow: scrollable ? "hidden" : "visible",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: single ? 6 : 10, flexShrink: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: single ? 12 : 15, color: role.color }}>{role.label}</div>
                    {role.capacity !== Infinity && (
                      <span className="mono" style={{ fontSize: 10, color: full ? role.color : "#B0ABA0" }}>{list.length}/{role.capacity}</span>
                    )}
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: single ? 4 : 8, overflowY: scrollable ? "auto" : "visible", minHeight: 0 }}>
                    {list.map((s) => <StaffChip key={s.id} s={s} compact showPatients={false} contextRole={role.key} />)}
                    {list.length === 0 && <span style={{ fontSize: single ? 10 : 12, color: "#C7C3B7" }}>{single ? "スライド" : "ここにスライド"}</span>}
                  </div>
                </div>
              );
            })}
          </div>

          {/* patient bed map */}
          <div style={{ borderTop: "1px solid #E1DFD5", paddingTop: 16 }}>
            <PanelTitle eyebrow="Patient Placement" title="来院患者の配置" accent="#2E7D6B" />

            {overdueTriagePatients.length > 0 && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  flexWrap: "wrap",
                  background: "#C0392B",
                  color: "#fff",
                  borderRadius: 10,
                  padding: "8px 12px",
                  marginBottom: 12,
                  animation: "triagePulse 1.4s infinite",
                }}
              >
                <span style={{ fontWeight: 700, fontSize: 13 }}>⚠ 再評価が必要:</span>
                {overdueTriagePatients.map((p) => (
                  <span key={p.id} style={{ fontSize: 12, background: "rgba(255,255,255,0.2)", borderRadius: 6, padding: "2px 8px" }}>
                    {p.bed} {p.name}
                  </span>
                ))}
              </div>
            )}
            <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
              <input
                value={newPatientName}
                onChange={(e) => setNewPatientName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addPatient()}
                placeholder="患者名"
                style={{ flex: "1 1 140px", border: "1px solid #D8D5C8", borderRadius: 8, padding: "10px 12px", fontSize: 14 }}
              />
              <input
                value={newComplaint}
                onChange={(e) => setNewComplaint(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addPatient()}
                placeholder="主訴"
                style={{ flex: "1 1 140px", border: "1px solid #D8D5C8", borderRadius: 8, padding: "10px 12px", fontSize: 14 }}
              />
              <button onClick={addPatient} style={{ display: "flex", alignItems: "center", gap: 6, background: "#2E7D6B", color: "#fff", border: "none", borderRadius: 999, padding: "10px 18px", fontSize: 14, fontWeight: 600, cursor: "pointer", boxShadow: "0 2px 6px rgba(46,125,109,0.25)" }}>
                <Plus size={15} /> 患者追加
              </button>
            </div>

            {/* unplaced holding pool */}
            <div
              data-zone="unplaced"
              onClick={() => onZoneTap("unplaced")}
              style={{ background: "#fff", border: "1.5px dashed #C7C2B4", borderRadius: 14, padding: 14, minHeight: 64, marginBottom: 14, boxShadow: "0 1px 4px rgba(28,36,48,0.04)" }}
            >
              <div style={{ fontSize: 11, color: "#A6791E", fontWeight: 700, marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.1em" }}>
                新規患者・未配置 ({unplacedPatients.length}名)
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {unplacedPatients.map((p) => <PatientChip key={p.id} p={p} />)}
                {unplacedPatients.length === 0 && <span style={{ fontSize: 13, color: "#C7C3B7" }}>未配置の患者はいません</span>}
              </div>
            </div>

            {/* spatial bed map: 4-5-6 | スタッフ | 1-2-3 | ウォークイン */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1.3fr 1fr 1fr",
                gridTemplateRows: "repeat(3, 110px)",
                gap: 10,
                marginBottom: 10,
              }}
            >
              <BedZone name="4ベッド" style={{ gridColumn: 1, gridRow: 1 }} patientsInBed={patientsInBed} onZoneTap={onZoneTap} PatientChip={PatientChip} />
              <BedZone name="5ベッド" style={{ gridColumn: 1, gridRow: 2 }} patientsInBed={patientsInBed} onZoneTap={onZoneTap} PatientChip={PatientChip} />
              <BedZone name="6ベッド" style={{ gridColumn: 1, gridRow: 3 }} patientsInBed={patientsInBed} onZoneTap={onZoneTap} PatientChip={PatientChip} />

              <div
                data-zone="member"
                onClick={() => onZoneTap("member")}
                style={{ gridColumn: 2, gridRow: "1 / span 3", background: "#fff", border: `1px solid ${memberRole.color}33`, borderTop: `4px solid ${memberRole.color}`, borderRadius: 14, boxShadow: "0 2px 8px rgba(28,36,48,0.06)", padding: 12, display: "flex", flexDirection: "column", overflow: "hidden", minHeight: 0 }}
              >
                <div style={{ fontWeight: 700, fontSize: 15, color: memberRole.color, marginBottom: 8, textAlign: "center", flexShrink: 0 }}>スタッフ(受け持ち)</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: 1, minHeight: 0, overflowY: "auto" }}>
                  {membersToday.map((s) => <StaffChip key={s.id} s={s} compact />)}
                  {membersToday.length === 0 && <div style={{ fontSize: 12, color: "#C7C3B7", textAlign: "center" }}>ここにスライド</div>}
                </div>
              </div>

              <BedZone name="1ベッド" style={{ gridColumn: 3, gridRow: 1 }} patientsInBed={patientsInBed} onZoneTap={onZoneTap} PatientChip={PatientChip} />
              <BedZone name="2ベッド" style={{ gridColumn: 3, gridRow: 2 }} patientsInBed={patientsInBed} onZoneTap={onZoneTap} PatientChip={PatientChip} />
              <BedZone name="3ベッド" style={{ gridColumn: 3, gridRow: 3 }} patientsInBed={patientsInBed} onZoneTap={onZoneTap} PatientChip={PatientChip} />
              <BedZone name="ウォークイン" style={{ gridColumn: 4, gridRow: "1 / span 3" }} patientsInBed={patientsInBed} onZoneTap={onZoneTap} PatientChip={PatientChip} />
            </div>

            {/* 処置室: あまり使わないので下部に横長で配置 */}
            <div style={{ marginBottom: 16 }}>
              <BedZone name="処置室" style={{ minHeight: 70 }} patientsInBed={patientsInBed} onZoneTap={onZoneTap} PatientChip={PatientChip} horizontal />
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12, marginBottom: 12 }}>
              <div
                data-zone="home"
                onClick={() => onZoneTap("home")}
                style={{ background: "#fff", border: "2px dashed #B0ABA0", borderRadius: 12, padding: 12, minHeight: 60 }}
              >
                <div style={{ fontWeight: 700, fontSize: 13, color: "#6B6659" }}>帰宅</div>
                <div style={{ fontSize: 11, color: "#B0ABA0", marginTop: 4 }}>患者をここへスライド</div>
              </div>
              <div
                data-zone="admitted"
                onClick={() => onZoneTap("admitted")}
                style={{ background: "#fff", border: "2px dashed #8A5A9E", borderRadius: 12, padding: 12, minHeight: 60 }}
              >
                <div style={{ fontWeight: 700, fontSize: 13, color: "#8A5A9E" }}>入院</div>
                <div style={{ fontSize: 11, color: "#B0ABA0", marginTop: 4 }}>患者をここへスライド</div>
              </div>
            </div>

            {dispositionedPatients.length > 0 && (
              <div style={{ marginTop: 4 }}>
                <div style={{ fontSize: 11, color: "#A6791E", fontWeight: 700, marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.1em" }}>
                  本日の帰宅・入院 ({dispositionedPatients.length}名)
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {dispositionedPatients.map((p) => {
                    const nurse = p.assignedTo ? staffToday.find((s) => s.id === p.assignedTo) : null;
                    return (
                      <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 8, background: "#fff", border: "1px solid #E1DFD5", borderRadius: 8, padding: "6px 10px", opacity: 0.85, flexWrap: "wrap" }}>
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            color: p.status === "home" ? "#6B6659" : "#8A5A9E",
                            border: `1px solid ${p.status === "home" ? "#B0ABA0" : "#8A5A9E"}`,
                            borderRadius: 6,
                            padding: "1px 6px",
                          }}
                        >
                          {p.status === "home" ? "帰宅" : "入院"}
                        </span>
                        <span style={{ fontSize: 13, flex: 1 }}>{p.name}</span>
                        {nurse && (
                          <span style={{ fontSize: 11, fontWeight: 700, color: getStaffColor(nurse) }}>👤 {nurse.name}</span>
                        )}
                        {p.status === "admitted" && (
                          <select
                            value={p.ward || ""}
                            onChange={(e) => setWard(p.id, e.target.value)}
                            style={{ fontSize: 11, border: "1px solid #D8D5C8", borderRadius: 6, padding: "2px 6px", background: p.ward ? "#F1EAFB" : "#fff", color: "#8A5A9E", fontWeight: 700 }}
                          >
                            <option value="">病棟未選択</option>
                            {WARD_OPTIONS.map((w) => (
                              <option key={w} value={w}>
                                {w}
                              </option>
                            ))}
                          </select>
                        )}
                        {p.registeredAt && <span className="mono" style={{ fontSize: 11, opacity: 0.55 }}>{p.registeredAt}</span>}
                        <button onClick={() => setDisposition(p.id, null)} style={{ fontSize: 11, background: "none", border: "1px solid #D8D5C8", borderRadius: 6, padding: "3px 8px", cursor: "pointer" }}>
                          戻す
                        </button>
                        <X size={14} onClick={() => removePatient(p.id)} style={{ opacity: 0.5, cursor: "pointer" }} />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* trash: 完全に削除したい患者はここへ */}
          <div
            data-zone="trash"
            onClick={() => onZoneTap("trash")}
            style={{
              marginTop: 18,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
              background: "#fff",
              border: "2px dashed #C0392B55",
              borderRadius: 12,
              padding: 14,
              minHeight: 56,
            }}
          >
            <Trash2 size={16} color="#C0392B" />
            <span style={{ fontSize: 13, color: "#C0392B", fontWeight: 700 }}>ゴミ箱</span>
            <span style={{ fontSize: 11, color: "#B0ABA0" }}>患者をここへスライドすると削除できます</span>
          </div>

          {trashedPatients.length > 0 && (
            <div style={{ marginTop: 8 }}>
              <div style={{ fontSize: 11, color: "#A6791E", fontWeight: 700, marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.1em" }}>
                ゴミ箱の中身 ({trashedPatients.length}名)
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {trashedPatients.map((p) => (
                  <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 8, background: "#fff", border: "1px solid #E1DFD5", borderRadius: 8, padding: "6px 10px", opacity: 0.75 }}>
                    <Trash2 size={13} color="#C0392B" />
                    <span style={{ fontSize: 13, flex: 1 }}>{p.name}</span>
                    {p.complaint && <span style={{ fontSize: 12, opacity: 0.7 }}>{p.complaint}</span>}
                    {p.registeredAt && <span className="mono" style={{ fontSize: 11, opacity: 0.55 }}>{p.registeredAt}</span>}
                    <button
                      onClick={() => {
                        setBed(p.id, "");
                        assignPatient(p.id, null);
                        setDisposition(p.id, null);
                      }}
                      style={{ fontSize: 11, background: "none", border: "1px solid #D8D5C8", borderRadius: 6, padding: "3px 8px", cursor: "pointer" }}
                    >
                      新規患者に戻す
                    </button>
                    <X size={14} onClick={() => removePatient(p.id)} style={{ opacity: 0.5, cursor: "pointer" }} />
                  </div>
                ))}
              </div>
            </div>
          )}

          <div style={{ marginTop: 18, fontSize: 12, color: "#A9A499" }}>
            スタッフ・患者ともにタップして選択→割り当て先をタップ、または指でそのままスライドして離してください。患者をスタッフの上に、またはスタッフを患者の上にスライドすると受け持ちになります。患者はベッドの枠にスライドすると配置されます。帰る・入院する患者は「帰宅」「入院」枠へ、削除したい患者は「ゴミ箱」へスライドしてください。ゴミ箱に入れた患者は一覧から「新規患者に戻す」でいつでも復元できます。
          </div>
        </>
      ) : (
        <MonthEditor monthKey={monthKey} monthRoster={monthRoster} onSave={saveMonth} />
      )}
      </div>

      {/* floating drag ghost */}
      {drag && (
        <div
          style={{
            position: "fixed",
            left: drag.x,
            top: drag.y,
            transform: "translate(-50%, -50%)",
            pointerEvents: "none",
            background: drag.kind === "patient" ? "#2E7D6B" : "#1C2B39",
            color: "#fff",
            padding: "10px 16px",
            borderRadius: 10,
            fontSize: 15,
            fontWeight: 600,
            boxShadow: "0 6px 18px rgba(0,0,0,0.25)",
            zIndex: 999,
          }}
        >
          {drag.name}
        </div>
      )}
    </div>
  );
}

function tabBtn(active) {
  return {
    display: "flex",
    alignItems: "center",
    gap: 6,
    background: active ? "#E8A93C" : "transparent",
    color: active ? "#1C2430" : "rgba(255,255,255,0.75)",
    border: "none",
    borderRadius: 999,
    padding: "8px 16px",
    fontSize: 13,
    fontWeight: active ? 700 : 500,
    cursor: "pointer",
    transition: "background 0.15s ease",
  };
}
const iconBtn = { background: "#fff", border: "1px solid #E1DFD5", borderRadius: 8, padding: 7, cursor: "pointer", display: "flex", boxShadow: "0 1px 3px rgba(28,36,48,0.08)" };

function PanelTitle({ eyebrow, title, accent }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <div className="mono" style={{ fontSize: 10, color: accent, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.14em", marginBottom: 3 }}>
        {eyebrow}
      </div>
      <div style={{ fontSize: 17, fontWeight: 700, color: "#1C2430", letterSpacing: "-0.01em" }}>{title}</div>
      <div style={{ width: 36, height: 3, background: accent, borderRadius: 2, marginTop: 7 }} />
    </div>
  );
}

function BedZone({ name, style, patientsInBed, onZoneTap, PatientChip, horizontal }) {
  const list = patientsInBed(name);
  if (horizontal) {
    return (
      <div
        data-zone={`bed:${name}`}
        onClick={() => onZoneTap(`bed:${name}`)}
        style={{
          ...style,
          background: "#fff",
          border: "1px solid #E4E1D6",
          borderRadius: 12,
          boxShadow: "0 2px 8px rgba(28,36,48,0.06)",
          padding: 10,
          display: "flex",
          alignItems: "center",
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <div style={{ fontSize: 12, fontWeight: 700, color: "#1C2B39", minWidth: 52 }}>
          {name}
          {list.length > 0 && <span className="mono" style={{ marginLeft: 4, opacity: 0.6 }}>({list.length})</span>}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, flex: 1 }}>
          {list.map((p) => (
            <PatientChip key={p.id} p={p} compact />
          ))}
          {list.length === 0 && <div style={{ fontSize: 11, color: "#C7C3B7" }}>空床</div>}
        </div>
      </div>
    );
  }
  return (
    <div
      data-zone={`bed:${name}`}
      onClick={() => onZoneTap(`bed:${name}`)}
      style={{
        ...style,
        background: "#fff",
        border: "1px solid #E4E1D6",
        borderRadius: 12,
        boxShadow: "0 2px 8px rgba(28,36,48,0.06)",
        padding: 10,
        display: "flex",
        flexDirection: "column",
        gap: 6,
        overflow: "hidden",
        minHeight: 0,
      }}
    >
      <div style={{ fontSize: 12, fontWeight: 700, color: "#1C2B39", flexShrink: 0 }}>
        {name}
        {list.length > 0 && <span className="mono" style={{ marginLeft: 4, opacity: 0.6 }}>({list.length})</span>}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, flex: 1, minHeight: 0, overflowY: "auto" }}>
        {list.map((p) => (
          <PatientChip key={p.id} p={p} compact />
        ))}
        {list.length === 0 && <div style={{ fontSize: 11, color: "#C7C3B7" }}>空床</div>}
      </div>
    </div>
  );
}

function MonthEditor({ monthKey, monthRoster, onSave }) {
  const [drafts, setDrafts] = useState({});
  const days = daysInMonth(monthKey);

  useEffect(() => {
    const d = {};
    days.forEach((day) => {
      d[day] = (monthRoster[day] || []).join(", ");
    });
    setDrafts(d);
    // eslint-disable-next-line
  }, [monthKey, monthRoster]);

  function commit(day) {
    const names = (drafts[day] || "")
      .split(/[,、\n]/)
      .map((n) => n.trim())
      .filter(Boolean);
    const next = { ...monthRoster, [day]: names };
    onSave(next);
  }

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
        <Stethoscope size={16} color="#8A8578" />
        <div style={{ fontSize: 13, color: "#8A8578" }}>
          {monthKey} の月間スタッフを日ごとに入力してください（カンマ区切りで複数名）。当日画面はここで登録した人員から読み込まれます。
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {days.map((day) => {
          const dow = new Date(day + "T00:00:00").getDay();
          const weekend = dow === 0 || dow === 6;
          return (
            <div key={day} style={{ display: "flex", alignItems: "center", gap: 10, background: "#fff", border: "1px solid #E1DFD5", borderRadius: 8, padding: "8px 10px" }}>
              <span className="mono" style={{ width: 90, fontSize: 13, color: weekend ? "#C4622D" : "#1C2B39", fontWeight: 600 }}>
                {day.slice(8)}日 ({WEEKDAY_JP[dow]})
              </span>
              <input
                value={drafts[day] || ""}
                onChange={(e) => setDrafts((d) => ({ ...d, [day]: e.target.value }))}
                onBlur={() => commit(day)}
                onKeyDown={(e) => e.key === "Enter" && commit(day)}
                placeholder="例: 田中, 鈴木, 佐藤"
                style={{ flex: 1, border: "1px solid #E4E1D6", borderRadius: 6, padding: "6px 8px", fontSize: 13 }}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
