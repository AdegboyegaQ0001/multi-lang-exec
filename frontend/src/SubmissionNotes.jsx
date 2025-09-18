// frontend/src/SubmissionNotes.jsx
import { useEffect, useState } from "react";
import { listNotes, addNote } from "./api.js";

export default function SubmissionNotes({ submissionId }) {
  const [notes, setNotes] = useState([]);
  const [val, setVal] = useState("");
  const [err, setErr] = useState("");

  // load notes whenever the selected submission changes
  useEffect(() => {
    setErr("");
    setNotes([]);
    if (!submissionId) return;

    (async () => {
      try {
        const arr = await listNotes(submissionId);
        setNotes(Array.isArray(arr) ? arr : []);
      } catch (e) {
        setErr(String(e?.message || e));
      }
    })();
  }, [submissionId]);

  async function onAdd() {
    const text = val.trim();
    if (!text) return;
    try {
      const created = await addNote(submissionId, text);
      setNotes((prev) => [created, ...(Array.isArray(prev) ? prev : [])]);
      setVal("");
      setErr("");
    } catch (e) {
      setErr(String(e?.message || e));
    }
  }

  const list = Array.isArray(notes) ? notes : [];

  return (
    <div style={{ marginTop: 12 }}>
      <h5>Submission Notes</h5>

      {err && <div style={{ color: "#f66", marginBottom: 8 }}>{err}</div>}

      <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
        <input
          placeholder="Add a note for this submission..."
          value={val}
          onChange={(e) => setVal(e.target.value)}
          style={{
            flex: 1,
            background: "#0b1220",
            color: "white",
            border: "1px solid #444",
            borderRadius: 6,
            padding: "8px 10px",
          }}
        />
        <button
          onClick={onAdd}
          style={{
            padding: "8px 12px",
            borderRadius: 6,
            border: "1px solid #444",
            cursor: "pointer",
            background: "#1f2937",
            color: "white",
          }}
        >
          Add note
        </button>
      </div>

      {list.length === 0 ? (
        <div style={{ color: "#9ca3af" }}>No notes yet</div>
      ) : (
        <ul style={{ margin: 0, paddingLeft: 16 }}>
          {list.map((n) => (
            <li key={n.id} style={{ marginBottom: 6 }}>
              <span style={{ color: "white" }}>{n.note}</span>
              <span style={{ color: "#9ca3af" }}>
                {" "}
                — {new Date(n.created_at).toLocaleString()}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
