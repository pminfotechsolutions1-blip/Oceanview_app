import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Box, Typography, Button, Paper, Autocomplete, TextField, Avatar, Chip, Dialog, DialogTitle, DialogContent,
  DialogActions, IconButton, CircularProgress, Table, TableHead, TableBody, TableRow, TableCell, TableContainer,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import PhotoCameraIcon from "@mui/icons-material/PhotoCamera";
import LoginIcon from "@mui/icons-material/Login";
import LogoutIcon from "@mui/icons-material/Logout";
import RefreshIcon from "@mui/icons-material/Refresh";
import dayjs from "dayjs";
import { toast } from "react-toastify";
import API from "../API/API";
import { getImageUrl } from "../utils/imageHelper";
import AttendanceEditDialog from "./AttendanceEditDialog";
import { LeaveRequestDialog, LeaveRequestList } from "./LeaveRequestPanel";

const api = new API();

// admin / superadmin can edit the IN / OUT time and photo
const isAdminUser = () => {
  try {
    const u = JSON.parse(localStorage.getItem("user") || "{}");
    return ["admin", "superadmin"].includes(String(u.role || "").toLowerCase().replace(/[\s_]/g, ""));
  } catch (e) {
    return false;
  }
};

// Staff attendance at reception: pick the employee, take the IN / OUT photo.
// IN is allowed only when the employee has a shift today (admin sets it in Employee Details -> Roster).
// The time saved is the server's time of the upload; the list below shows every photo with that time.

const t12 = (hhmm) => (hhmm ? dayjs(`2000-01-01 ${hhmm}`).format("hh:mm A") : "-");
const at12 = (dt) => (dt ? dayjs(dt).format("hh:mm:ss A") : "-");
const shiftText = (s) => (s ? `SHIFT ${s.shift_name}  ${t12(s.in_time)} - ${t12(s.out_time)}` : "");

// Camera: live preview -> capture -> retake / use. Falls back to the phone / PC file picker.
function CameraDialog({ open, title, onClose, onConfirm, busy }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [shot, setShot] = useState(null); // { blob, url }
  const [camError, setCamError] = useState("");

  const stop = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  useEffect(() => {
    if (!open || shot) return undefined;
    let cancelled = false;
    setCamError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamError("Camera not available in this browser. Use Choose Photo.");
      return undefined;
    }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      .then((s) => {
        if (cancelled) { s.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = s;
        if (videoRef.current) videoRef.current.srcObject = s;
      })
      .catch(() => setCamError("Camera permission denied or no camera. Use Choose Photo."));
    return () => { cancelled = true; stop(); };
  }, [open, shot]);

  useEffect(() => {
    if (!open) {
      stop();
      setShot((s) => { if (s) URL.revokeObjectURL(s.url); return null; });
    }
  }, [open]);

  const capture = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext("2d").drawImage(v, 0, 0);
    c.toBlob((blob) => { if (blob) { stop(); setShot({ blob, url: URL.createObjectURL(blob) }); } }, "image/jpeg", 0.85);
  };

  const pickFile = (f) => {
    if (!f) return;
    if (!/^image\//.test(f.type)) return toast.error("Please choose a photo");
    stop();
    setShot({ blob: f, url: URL.createObjectURL(f) });
  };

  const retake = () => setShot((s) => { if (s) URL.revokeObjectURL(s.url); return null; });

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle sx={{ display: "flex", alignItems: "center", bgcolor: "#1976d2", color: "#fff", py: 1.2 }}>
        <Box sx={{ flex: 1, fontWeight: "bold" }}>{title}</Box>
        <IconButton size="small" onClick={onClose} disabled={busy} sx={{ color: "#fff" }}><CloseIcon /></IconButton>
      </DialogTitle>
      <DialogContent sx={{ p: 2, mt: 1.5 }}>
        <Box sx={{ bgcolor: "#000", borderRadius: 2, overflow: "hidden", aspectRatio: "4 / 3", display: "flex", alignItems: "center", justifyContent: "center" }}>
          {shot ? (
            <img src={shot.url} alt="captured" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
          ) : camError ? (
            <Typography sx={{ color: "#fff", p: 2, textAlign: "center" }}>{camError}</Typography>
          ) : (
            <video ref={videoRef} autoPlay playsInline muted style={{ width: "100%", height: "100%", objectFit: "cover", transform: "scaleX(-1)" }} />
          )}
        </Box>
        <Typography sx={{ mt: 1, fontSize: 12, color: "text.secondary", textAlign: "center" }}>
          The time is saved when you click SAVE.
        </Typography>
      </DialogContent>
      <DialogActions sx={{ px: 2, pb: 2, gap: 1, flexWrap: "wrap" }}>
        <Button component="label" variant="outlined" disabled={busy}>
          Choose Photo
          <input hidden type="file" accept="image/*" capture="user" onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ""; }} />
        </Button>
        <Box sx={{ flex: 1 }} />
        {shot ? (
          <>
            <Button onClick={retake} disabled={busy}>Retake</Button>
            <Button variant="contained" color="success" disabled={busy} onClick={() => onConfirm(shot.blob)}
              startIcon={busy ? <CircularProgress size={16} color="inherit" /> : null}>
              {busy ? "Saving..." : "Save"}
            </Button>
          </>
        ) : (
          <Button variant="contained" startIcon={<PhotoCameraIcon />} onClick={capture} disabled={!!camError}>Capture</Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

export default function StaffAttendance() {
  const [data, setData] = useState({ employees: [], date: null });
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [camera, setCamera] = useState(null); // "in" | "out"
  const [busy, setBusy] = useState(false);
  const [viewPhoto, setViewPhoto] = useState(null);
  const [editRow, setEditRow] = useState(null);
  const isAdmin = isAdminUser();
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaveKey, setLeaveKey] = useState(0);
  const [clock, setClock] = useState(dayjs());
  const offsetRef = useRef(0); // server - device clock

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get("api/attendance/today");
      setData(res?.data || { employees: [] });
      if (res?.data?.server_time) offsetRef.current = dayjs(res.data.server_time).diff(dayjs());
    } catch (e) {
      // toast shown by API helper
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const t = setInterval(() => setClock(dayjs().add(offsetRef.current, "ms")), 1000);
    return () => clearInterval(t);
  }, []);

  const employees = data.employees || [];
  const sel = employees.find((e) => e.id === selectedId) || null;

  // what this employee can do now
  const action = useMemo(() => {
    if (!sel) return null;
    if (sel.open) {                                              // IN taken, OUT pending
      if (sel.open.out_opens_at && clock.isBefore(dayjs(sel.open.out_opens_at))) {
        return sel.early_out_permit ? "out_early" : "out_closed"; // before the shift's out time: only with admin's access
      }
      return "out";
    }
    if (sel.today?.in_at && sel.today?.out_at) return "done";
    if (!sel.today_shift) return "noshift";
    if (sel.today?.in_at) return "done";
    if (sel.in_closes_at && clock.isAfter(dayjs(sel.in_closes_at))) {
      return sel.late_permit ? "in_late" : "closed"; // past the late time: only with admin's access
    }
    return "in";
  }, [sel, clock]);

  // kind: "in" = late IN, "out" = OUT before the shift's out time
  const setLateAccess = async (allow, kind = "in") => {
    if (!sel) return;
    setBusy(true);
    try {
      const res = await api.post("api/attendance/allow-late", { employee_id: sel.id, allow: allow ? 1 : 0, kind }, true);
      toast.success(res?.data?.message || "Saved");
      await load();
    } catch (e) {
      toast.error(e?.response?.data?.message || "Failed");
    } finally {
      setBusy(false);
    }
  };

  const save = async (blob) => {
    if (!sel || !camera) return;
    const fd = new FormData();
    fd.append("employee_id", sel.id);
    fd.append("type", camera);
    fd.append("photo", blob, `${camera}.jpg`);
    setBusy(true);
    try {
      const res = await api.post("api/attendance/punch", fd, true);
      toast.success(res?.data?.message || "Saved");
      setCamera(null);
      await load();
    } catch (e) {
      const d = e?.response?.data;
      const first = d?.errors ? Object.values(d.errors)[0] : null;
      toast.error((Array.isArray(first) ? first[0] : first) || d?.message || "Save failed");
    } finally {
      setBusy(false);
    }
  };

  // list: every IN / OUT photo of today (and last night's open shift)
  const list = useMemo(() => {
    const out = [];
    employees.forEach((e) => {
      const recs = [e.today, e.open].filter(Boolean).filter((r, i, a) => a.findIndex((x) => x.id === r.id) === i);
      recs.forEach((r) => out.push({ e, r }));
    });
    return out.sort((a, b) => String(b.r.out_at || b.r.in_at).localeCompare(String(a.r.out_at || a.r.in_at)));
  }, [employees]);

  const Thumb = ({ path, label }) => (path ? (
    <Box component="img" src={getImageUrl(path)} alt={label} onClick={() => setViewPhoto({ path, label })}
      sx={{ width: 46, height: 46, objectFit: "cover", borderRadius: 1, cursor: "pointer", border: "1px solid #ddd" }} />
  ) : <Typography sx={{ color: "#bbb" }}>-</Typography>);

  return (
    <Box sx={{ pb: 4 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 2, mb: 2, flexWrap: "wrap" }}>
        <Typography variant="h5" sx={{ fontWeight: "bold", color: "#1565c0", flex: 1 }}>Staff Attendance</Typography>
        <Paper variant="outlined" sx={{ px: 2, py: 0.8, textAlign: "center" }}>
          <Typography sx={{ fontSize: 22, fontWeight: "bold", lineHeight: 1.1, fontVariantNumeric: "tabular-nums" }}>{clock.format("hh:mm:ss A")}</Typography>
          <Typography sx={{ fontSize: 12, color: "text.secondary" }}>{clock.format("dddd, DD-MM-YYYY")}</Typography>
        </Paper>
        <IconButton onClick={load} title="Refresh" disabled={loading}><RefreshIcon /></IconButton>
      </Box>

      {/* pick the employee */}
      <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
        <Autocomplete
          options={employees}
          value={sel}
          loading={loading}
          onChange={(_, v) => setSelectedId(v ? v.id : null)}
          getOptionLabel={(o) => o.employee_name || ""}
          isOptionEqualToValue={(o, v) => o.id === v.id}
          renderOption={(props, o) => (
            <Box component="li" {...props} key={o.id} sx={{ display: "flex", gap: 1.5, alignItems: "center" }}>
              <Avatar src={o.person_photo ? getImageUrl(o.person_photo) : undefined} sx={{ width: 32, height: 32 }}>{o.employee_name?.[0]}</Avatar>
              <Box sx={{ flex: 1 }}>
                <Typography sx={{ fontWeight: "bold", fontSize: 14 }}>{o.employee_name}</Typography>
                <Typography sx={{ fontSize: 12, color: o.today_shift || o.open ? "text.secondary" : "error.main" }}>
                  {o.designation} · {o.today_shift ? shiftText(o.today_shift) : (o.open ? "OUT pending" : "No shift today")}
                </Typography>
              </Box>
            </Box>
          )}
          renderInput={(p) => <TextField {...p} label="Select Employee" placeholder="Type name" />}
        />

        {sel && (
          <Box sx={{ mt: 2, display: "flex", gap: 2, alignItems: "center", flexWrap: "wrap" }}>
            <Avatar src={sel.person_photo ? getImageUrl(sel.person_photo) : undefined} sx={{ width: 64, height: 64 }}>{sel.employee_name?.[0]}</Avatar>
            <Box sx={{ flex: 1, minWidth: 200 }}>
              <Typography sx={{ fontWeight: "bold", fontSize: 18 }}>{sel.employee_name}</Typography>
              <Typography sx={{ color: "text.secondary", fontSize: 13 }}>{sel.designation}</Typography>
              <Box sx={{ mt: 0.5, display: "flex", gap: 1, flexWrap: "wrap" }}>
                {sel.today_shift
                  ? <Chip size="small" color="primary" label={shiftText(sel.today_shift)} />
                  : <Chip size="small" color="error" variant="outlined" label="No shift today" />}
                {sel.today_shift?.late_after && <Chip size="small" variant="outlined" label={`Late after ${t12(sel.today_shift.late_after)}`} />}
                {sel.open && <Chip size="small" color="warning" label={`IN ${at12(sel.open.in_at)} · SHIFT ${sel.open.shift_name}`} />}
                {sel.today?.out_at && <Chip size="small" color="success" label={`IN ${at12(sel.today.in_at)} · OUT ${at12(sel.today.out_at)}`} />}
              </Box>
            </Box>
            {action === "in" && (
              <Button size="large" variant="contained" color="success" startIcon={<LoginIcon />} onClick={() => setCamera("in")}
                sx={{ px: 4, py: 1.5, fontWeight: "bold", fontSize: 16 }}>IN Photo</Button>
            )}
            {action === "out" && (
              <Button size="large" variant="contained" color="error" startIcon={<LogoutIcon />} onClick={() => setCamera("out")}
                sx={{ px: 4, py: 1.5, fontWeight: "bold", fontSize: 16 }}>OUT Photo</Button>
            )}
            {action === "out_closed" && (
              <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap" }}>
                <Box sx={{ maxWidth: 300, p: 1.2, borderRadius: 1, border: "1px solid", borderColor: "error.main", bgcolor: "#fdecea" }}>
                  <Typography sx={{ color: "error.main", fontWeight: "bold", fontSize: 14 }}>OUT NOT YET</Typography>
                  <Typography sx={{ color: "error.dark", fontSize: 12 }}>
                    Shift out time is {dayjs(sel.open.out_opens_at).format("hh:mm A")}. {isAdmin ? "Give access to let reception take an early OUT photo." : "For early OUT ask admin to give access."}
                  </Typography>
                </Box>
                {isAdmin && (
                  <Button size="large" variant="contained" color="warning" disabled={busy} onClick={() => setLateAccess(true, "out")}
                    sx={{ px: 3, py: 1.5, fontWeight: "bold" }}>Give Access</Button>
                )}
              </Box>
            )}
            {action === "out_early" && (
              <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap" }}>
                <Box sx={{ maxWidth: 300 }}>
                  <Chip size="small" color="warning" label={`Early OUT allowed by ${sel.early_out_permit.allowed_by || "admin"}`} />
                  {isAdmin && (
                    <Button size="small" color="error" disabled={busy} onClick={() => setLateAccess(false, "out")} sx={{ display: "block", mt: 0.5 }}>
                      Remove access
                    </Button>
                  )}
                </Box>
                <Button size="large" variant="contained" color="error" startIcon={<LogoutIcon />} onClick={() => setCamera("out")}
                  sx={{ px: 4, py: 1.5, fontWeight: "bold", fontSize: 16 }}>OUT Photo</Button>
              </Box>
            )}
            {action === "done" && <Chip color="success" label="Today's attendance done" sx={{ fontWeight: "bold" }} />}
            {action === "closed" && (
              <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap" }}>
                <Box sx={{ maxWidth: 300, p: 1.2, borderRadius: 1, border: "1px solid", borderColor: "error.main", bgcolor: "#fdecea" }}>
                  <Typography sx={{ color: "error.main", fontWeight: "bold", fontSize: 14 }}>IN CLOSED</Typography>
                  <Typography sx={{ color: "error.dark", fontSize: 12 }}>
                    Late time {dayjs(sel.in_closes_at).format("hh:mm A")} is over. {isAdmin ? "Give access to let reception take the IN photo." : "Ask admin to give access."}
                  </Typography>
                </Box>
                {isAdmin && (
                  <Button size="large" variant="contained" color="warning" disabled={busy} onClick={() => setLateAccess(true)}
                    sx={{ px: 3, py: 1.5, fontWeight: "bold" }}>Give Access</Button>
                )}
              </Box>
            )}
            {action === "in_late" && (
              <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap" }}>
                <Box sx={{ maxWidth: 300 }}>
                  <Chip size="small" color="warning" label={`Late IN allowed by ${sel.late_permit.allowed_by || "admin"}`} />
                  {isAdmin && (
                    <Button size="small" color="error" disabled={busy} onClick={() => setLateAccess(false)} sx={{ display: "block", mt: 0.5 }}>
                      Remove access
                    </Button>
                  )}
                </Box>
                <Button size="large" variant="contained" color="success" startIcon={<LoginIcon />} onClick={() => setCamera("in")}
                  sx={{ px: 4, py: 1.5, fontWeight: "bold", fontSize: 16 }}>IN Photo</Button>
              </Box>
            )}
            {action === "noshift" && (
              <Typography sx={{ color: "error.main", fontWeight: "bold", fontSize: 13, maxWidth: 260 }}>
                No shift for today. Ask admin to set the roster in Employee Details.
              </Typography>
            )}
            <Button variant="outlined" color="warning" onClick={() => setLeaveOpen(true)} sx={{ fontWeight: "bold", py: 1.2 }}>
              Leave / Week Off Request
            </Button>
          </Box>
        )}
      </Paper>

      {/* today's photos with the exact time */}
      <Typography sx={{ fontWeight: "bold", mb: 1 }}>Today's Attendance ({list.length})</Typography>
      <TableContainer component={Paper} variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow sx={{ bgcolor: "#e3f0fc" }}>
              {["Employee", "Shift", "IN Photo", "IN Time", "OUT Photo", "OUT Time", ...(isAdmin ? [""] : [])].map((h) => (
                <TableCell key={h} sx={{ fontWeight: "bold", whiteSpace: "nowrap" }}>{h}</TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {list.length ? list.map(({ e, r }) => (
              <TableRow key={r.id} hover onClick={() => setSelectedId(e.id)} sx={{ cursor: "pointer" }}>
                <TableCell>
                  <Typography sx={{ fontWeight: "bold", fontSize: 14 }}>{e.employee_name}</Typography>
                  <Typography sx={{ fontSize: 12, color: "text.secondary" }}>{e.designation}</Typography>
                </TableCell>
                <TableCell sx={{ whiteSpace: "nowrap" }}>
                  SHIFT {r.shift_name}
                  <Typography sx={{ fontSize: 12, color: "text.secondary" }}>{t12(r.shift_in)} - {t12(r.shift_out)}</Typography>
                </TableCell>
                <TableCell><Thumb path={r.in_photo} label={`${e.employee_name} IN ${at12(r.in_at)}`} /></TableCell>
                <TableCell sx={{ whiteSpace: "nowrap" }}>
                  <Typography sx={{ fontWeight: "bold", fontSize: 14 }}>{at12(r.in_at)}</Typography>
                  {r.attendance_date !== data.date && <Typography sx={{ fontSize: 11, color: "text.secondary" }}>{dayjs(r.attendance_date).format("DD-MM-YYYY")}</Typography>}
                  {r.late_minutes > 0 && <Typography sx={{ fontSize: 12, color: "error.main", fontWeight: "bold" }}>Late {r.late_minutes} min</Typography>}
                </TableCell>
                <TableCell><Thumb path={r.out_photo} label={`${e.employee_name} OUT ${at12(r.out_at)}`} /></TableCell>
                <TableCell sx={{ whiteSpace: "nowrap" }}>
                  {r.out_at ? (
                    <>
                      <Typography sx={{ fontWeight: "bold", fontSize: 14 }}>{at12(r.out_at)}</Typography>
                      {r.early_minutes > 0 && <Typography sx={{ fontSize: 12, color: "warning.main", fontWeight: "bold" }}>Early {r.early_minutes} min</Typography>}
                    </>
                  ) : <Chip size="small" color="warning" label="Pending" />}
                </TableCell>
                {isAdmin && (
                  <TableCell>
                    <Button size="small" onClick={(ev) => { ev.stopPropagation(); setEditRow({ ...r, date: r.attendance_date, employee_name: e.employee_name }); }}>
                      Edit
                    </Button>
                    {r.edited_by && <Typography sx={{ fontSize: 11, color: "warning.main" }}>Edited</Typography>}
                  </TableCell>
                )}
              </TableRow>
            )) : (
              <TableRow><TableCell colSpan={isAdmin ? 7 : 6} align="center" sx={{ py: 3, color: "text.secondary" }}>
                {loading ? <CircularProgress size={22} /> : "No attendance yet today"}
              </TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      <LeaveRequestList refreshKey={leaveKey} />

      <LeaveRequestDialog employee={sel} open={leaveOpen && !!sel} onClose={() => setLeaveOpen(false)}
        onSaved={() => { setLeaveOpen(false); setLeaveKey((k) => k + 1); }} />

      <CameraDialog
        open={!!camera}
        busy={busy}
        title={sel ? `${camera === "in" ? "IN" : "OUT"} Photo - ${sel.employee_name}` : ""}
        onClose={() => setCamera(null)}
        onConfirm={save}
      />

      <AttendanceEditDialog row={editRow} onClose={() => setEditRow(null)} onSaved={() => { setEditRow(null); load(); }} />

      <Dialog open={!!viewPhoto} onClose={() => setViewPhoto(null)} maxWidth="md">
        <DialogTitle sx={{ display: "flex", alignItems: "center", py: 1 }}>
          <Box sx={{ flex: 1, fontSize: 15, fontWeight: "bold" }}>{viewPhoto?.label}</Box>
          <IconButton size="small" onClick={() => setViewPhoto(null)}><CloseIcon /></IconButton>
        </DialogTitle>
        <DialogContent>
          {viewPhoto && <img src={getImageUrl(viewPhoto.path)} alt="" style={{ maxWidth: "100%", maxHeight: "75vh", display: "block", margin: "0 auto" }} />}
        </DialogContent>
      </Dialog>
    </Box>
  );
}
