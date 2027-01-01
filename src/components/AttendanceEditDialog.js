import React, { useEffect, useMemo, useState } from "react";
import { Box, Typography, Button, TextField, Dialog, DialogTitle, DialogContent, DialogActions, IconButton } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import dayjs from "dayjs";
import { toast } from "react-toastify";
import API from "../API/API";
import { getImageUrl } from "../utils/imageHelper";

const api = new API();

// Admin only: change the IN / OUT time and photo of an attendance, or delete it.
// row: { id, employee_name, date, shift_name, in_at, out_at, in_photo, out_photo, edit_note, edited_by, edited_at }

const toLocal = (dt) => (dt ? dayjs(dt).format("YYYY-MM-DDTHH:mm:ss") : "");

function PhotoPick({ label, saved, file, onPick }) {
  const url = useMemo(() => (file ? URL.createObjectURL(file) : (saved ? getImageUrl(saved) : null)), [file, saved]);
  useEffect(() => () => { if (file && url) URL.revokeObjectURL(url); }, [file, url]);
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
      <Box sx={{ width: 72, height: 72, borderRadius: 1, border: "1px solid #ddd", overflow: "hidden", bgcolor: "#f5f5f5",
        display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
        {url ? <img src={url} alt={label} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          : <Typography sx={{ color: "#999", fontSize: 11 }}>No photo</Typography>}
      </Box>
      <Button component="label" size="small" variant="outlined">
        {url ? "Change Photo" : "Add Photo"}
        <input hidden type="file" accept="image/*" capture="user" onChange={(e) => { const f = e.target.files?.[0]; if (f) onPick(f); e.target.value = ""; }} />
      </Button>
    </Box>
  );
}

export default function AttendanceEditDialog({ row, onClose, onSaved }) {
  const [inAt, setInAt] = useState("");
  const [outAt, setOutAt] = useState("");
  const [inPhoto, setInPhoto] = useState(null);
  const [outPhoto, setOutPhoto] = useState(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!row) return;
    setInAt(toLocal(row.in_at));
    setOutAt(toLocal(row.out_at));
    setInPhoto(null);
    setOutPhoto(null);
    setNote(row.edit_note || "");
  }, [row]);

  const save = async () => {
    if (!inAt) return toast.error("IN time is required");
    const fd = new FormData();
    fd.append("id", row.id);
    fd.append("in_at", inAt.replace("T", " "));
    if (outAt) fd.append("out_at", outAt.replace("T", " "));
    else if (row.out_at) fd.append("remove_out", "1");
    if (inPhoto) fd.append("in_photo", inPhoto);
    if (outPhoto && outAt) fd.append("out_photo", outPhoto);
    if (note) fd.append("edit_note", note);
    setBusy(true);
    try {
      await api.post("api/attendance/admin-save", fd, true);
      toast.success("Attendance saved");
      onSaved?.();
    } catch (e) {
      const d = e?.response?.data;
      const first = d?.errors ? Object.values(d.errors)[0] : null;
      toast.error((Array.isArray(first) ? first[0] : first) || d?.message || "Save failed");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm(`Delete ${row.employee_name}'s attendance? Photos will be deleted.`)) return;
    setBusy(true);
    try {
      await api.delete(`api/attendance/${row.id}`, null, true);
      toast.success("Attendance deleted");
      onSaved?.();
    } catch (e) {
      toast.error(e?.response?.data?.message || "Delete failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!row} onClose={busy ? undefined : onClose} fullWidth maxWidth="sm">
      {row && (
        <>
          <DialogTitle sx={{ display: "flex", alignItems: "center", bgcolor: "#1976d2", color: "#fff", py: 1.2 }}>
            <Box sx={{ flex: 1 }}>
              <Typography sx={{ fontWeight: "bold" }}>Edit Attendance - {row.employee_name}</Typography>
              <Typography sx={{ fontSize: 12, opacity: 0.9 }}>
                {dayjs(row.date).format("DD-MM-YYYY dddd")}{row.shift_name ? ` · SHIFT ${row.shift_name}` : ""}
              </Typography>
            </Box>
            <IconButton size="small" onClick={onClose} disabled={busy} sx={{ color: "#fff" }}><CloseIcon /></IconButton>
          </DialogTitle>
          <DialogContent sx={{ pt: "16px !important", display: "flex", flexDirection: "column", gap: 2 }}>
            <Box sx={{ p: 1.5, border: "1px solid #e0e0e0", borderLeft: "4px solid #2e7d32", borderRadius: 1, display: "flex", flexDirection: "column", gap: 1.5 }}>
              <Typography sx={{ color: "#2e7d32", fontWeight: "bold", fontSize: 13 }}>IN</Typography>
              <TextField size="small" type="datetime-local" label="IN Time *" InputLabelProps={{ shrink: true }} inputProps={{ step: 1 }}
                value={inAt} onChange={(e) => setInAt(e.target.value)} />
              <PhotoPick label="IN" saved={row.in_photo} file={inPhoto} onPick={setInPhoto} />
            </Box>
            <Box sx={{ p: 1.5, border: "1px solid #e0e0e0", borderLeft: "4px solid #d32f2f", borderRadius: 1, display: "flex", flexDirection: "column", gap: 1.5 }}>
              <Box sx={{ display: "flex", alignItems: "center" }}>
                <Typography sx={{ color: "#d32f2f", fontWeight: "bold", fontSize: 13, flex: 1 }}>OUT</Typography>
                {outAt && <Button size="small" onClick={() => { setOutAt(""); setOutPhoto(null); }}>Clear OUT</Button>}
              </Box>
              <TextField size="small" type="datetime-local" label="OUT Time" InputLabelProps={{ shrink: true }} inputProps={{ step: 1 }}
                value={outAt} onChange={(e) => setOutAt(e.target.value)} helperText={outAt ? "" : "Empty = OUT not taken yet"} />
              {outAt && <PhotoPick label="OUT" saved={row.out_photo} file={outPhoto} onPick={setOutPhoto} />}
            </Box>
            <TextField size="small" label="Reason / Note" value={note} onChange={(e) => setNote(e.target.value)} />
            {row.edited_by && (
              <Typography sx={{ fontSize: 12, color: "text.secondary" }}>
                Last edited by {row.edited_by} on {dayjs(row.edited_at).format("DD-MM-YYYY hh:mm A")}
              </Typography>
            )}
          </DialogContent>
          <DialogActions sx={{ px: 3, py: 1.5 }}>
            <Button color="error" onClick={remove} disabled={busy}>Delete</Button>
            <Box sx={{ flex: 1 }} />
            <Button onClick={onClose} disabled={busy}>Cancel</Button>
            <Button variant="contained" onClick={save} disabled={busy}>{busy ? "Saving..." : "Save"}</Button>
          </DialogActions>
        </>
      )}
    </Dialog>
  );
}
