import React, { useCallback, useEffect, useState } from "react";
import {
  Box, Typography, Button, Paper, TextField, MenuItem, Dialog, DialogTitle, DialogContent, DialogActions, Chip,
  Table, TableHead, TableBody, TableRow, TableCell, TableContainer, CircularProgress,
} from "@mui/material";
import dayjs from "dayjs";
import { toast } from "react-toastify";
import API from "../API/API";

const api = new API();

// Leave / Week Off request from reception: goes to admin as PENDING; after admin approves the day shows W / L
// on the monthly attendance. The list shows the latest requests with their status.

const TYPE = { W: "Week Off", L: "Leave", H: "Half Day Leave" };
const BADGE = { W: "W", L: "L", H: "1/2" };
const STATUS = { PENDING: "warning", APPROVED: "success", REJECTED: "error" };
const fmt = (d) => dayjs(d).format("DD-MM-YYYY");

export function LeaveRequestDialog({ employee, open, onClose, onSaved }) {
  const today = dayjs().format("YYYY-MM-DD");
  const [form, setForm] = useState({ type: "W", from_date: today, to_date: today, reason: "" });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) setForm({ type: "W", from_date: today, to_date: today, reason: "" });
  }, [open, today]);

  // week offs allowed / used in the chosen date's month: W is disabled once they are used up
  const [weekOff, setWeekOff] = useState(null);
  useEffect(() => {
    setWeekOff(null);
    if (!open || !employee?.id || !form.from_date) return;
    let alive = true;
    api.get(`api/attendance/leave-requests/week-off?employee_id=${employee.id}&date=${form.from_date}`, undefined, true)
      .then((r) => { if (alive && r?.data) setWeekOff(r.data); }).catch(() => {});
    return () => { alive = false; };
  }, [open, employee?.id, form.from_date]);
  const weekOffFull = !!weekOff && weekOff.left <= 0;
  useEffect(() => {
    if (weekOffFull && form.type === "W") setForm((f) => ({ ...f, type: "L" }));
  }, [weekOffFull, form.type]);

  const save = async () => {
    if (!form.from_date) return toast.error("Please select date");
    setSaving(true);
    try {
      const res = await api.post("api/attendance/leave-requests",
        { employee_id: employee.id, type: form.type, from_date: form.from_date, reason: form.reason }, true);
      toast.success(res?.data?.message || "Request sent");
      onSaved?.();
    } catch (e) {
      const d = e?.response?.data;
      const first = d?.errors ? Object.values(d.errors)[0] : null;
      toast.error((Array.isArray(first) ? first[0] : first) || d?.message || "Save failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={saving ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle sx={{ bgcolor: "#1976d2", color: "#fff", py: 1.2, fontWeight: "bold" }}>
        Leave / Week Off Request{employee ? ` - ${employee.employee_name}` : ""}
      </DialogTitle>
      <DialogContent sx={{ pt: "16px !important", display: "flex", flexDirection: "column", gap: 2 }}>
        <TextField select size="small" label="Type" value={form.type === "H" ? "L" : form.type} onChange={(e) => setForm((f) => ({ ...f, type: e.target.value }))}
          error={weekOffFull}
          helperText={weekOff ? (weekOffFull
            ? `Weekly off already used (${weekOff.used} of ${weekOff.allowed}) in ${weekOff.month}`
            : `Weekly off used ${weekOff.used} of ${weekOff.allowed} in ${weekOff.month}`) : ""}>
          <MenuItem value="W" disabled={weekOffFull}>W - Week Off{weekOffFull ? " (already used)" : ""}</MenuItem>
          <MenuItem value="L">L - Leave</MenuItem>
        </TextField>
        {/* half day is only for leave: L = full day, H = half day */}
        {form.type !== "W" && (
          <TextField select size="small" label="Leave For" value={form.type === "H" ? "H" : "L"}
            onChange={(e) => setForm((f) => ({ ...f, type: e.target.value }))}>
            <MenuItem value="L">Full Day</MenuItem>
            <MenuItem value="H">Half Day (1/2)</MenuItem>
          </TextField>
        )}
        <TextField size="small" type="date" label="Date" InputLabelProps={{ shrink: true }} value={form.from_date}
          onChange={(e) => setForm((f) => ({ ...f, from_date: e.target.value }))} />
        <TextField size="small" label="Reason" value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))} />
        <Typography sx={{ fontSize: 12, color: "text.secondary" }}>
          Goes to admin for approval. After approval the day shows {BADGE[form.type]} in the attendance.
        </Typography>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={saving}>Cancel</Button>
        <Button variant="contained" onClick={save} disabled={saving}>{saving ? "Sending..." : "Send Request"}</Button>
      </DialogActions>
    </Dialog>
  );
}

/** Latest requests (all employees) with status; a pending one can be cancelled. */
export function LeaveRequestList({ refreshKey }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get("api/attendance/leave-requests", undefined, true);
      setRows((res?.data || []).slice(0, 30));
    } catch (e) {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load, refreshKey]);

  const cancel = async (r) => {
    if (!window.confirm(`Cancel ${r.employee_name}'s ${TYPE[r.type]} request?`)) return;
    try {
      await api.delete(`api/attendance/leave-requests/${r.id}`, undefined, true);
      toast.success("Request cancelled");
      load();
    } catch (e) {
      toast.error(e?.response?.data?.message || "Cancel failed");
    }
  };

  return (
    <Box sx={{ mt: 3 }}>
      <Typography sx={{ fontWeight: "bold", mb: 1 }}>Leave / Week Off Requests</Typography>
      <TableContainer component={Paper} variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow sx={{ bgcolor: "#e3f0fc" }}>
              {["Employee", "Type", "Date", "Reason", "Status", ""].map((h, i) => (
                <TableCell key={i} sx={{ fontWeight: "bold", whiteSpace: "nowrap" }}>{h}</TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.length ? rows.map((r) => (
              <TableRow key={r.id} hover>
                <TableCell sx={{ fontWeight: "bold" }}>{r.employee_name}</TableCell>
                <TableCell sx={{ whiteSpace: "nowrap" }}>{BADGE[r.type] || r.type} - {TYPE[r.type]}</TableCell>
                <TableCell sx={{ whiteSpace: "nowrap" }}>
                  {fmt(r.from_date)}{r.to_date !== r.from_date && ` to ${fmt(r.to_date)}`}
                </TableCell>
                <TableCell>{r.reason || "-"}</TableCell>
                <TableCell sx={{ whiteSpace: "nowrap" }}>
                  <Chip size="small" color={STATUS[r.status] || "default"} label={r.status} />
                  {r.decided_by && <Typography sx={{ fontSize: 11, color: "text.secondary" }}>by {r.decided_by}</Typography>}
                </TableCell>
                <TableCell>
                  {r.status === "PENDING" && <Button size="small" color="error" onClick={() => cancel(r)}>Cancel</Button>}
                </TableCell>
              </TableRow>
            )) : (
              <TableRow><TableCell colSpan={6} align="center" sx={{ py: 3, color: "text.secondary" }}>
                {loading ? <CircularProgress size={22} /> : "No requests"}
              </TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </Box>
  );
}
