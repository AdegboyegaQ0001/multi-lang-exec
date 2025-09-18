// frontend/src/SubmissionHistory.jsx
import { useEffect, useState } from "react";
import { listSubmissions } from "./api.js";

export default function SubmissionHistory({ assignmentId, selectedId, onSelect }) {
  const [items, setItems] = useState([]);
  const [err, setErr] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setErr("");
      setItems([]);
      if (!assignmentId) return;
      try {
        const arr = await listSubmissions(assignmentId); // <-- now always an array
        if (!cancelled) setItems(arr);
      } catch (e) {
        if (!cancelled) setErr(String(e?.message || e));
      }
    }
    load();
    // also reload whenever the currently viewed submission changes
    // (this fires after you press "Run & Grade" because App sets selectedId)
    return () => { cancelled = true; };
  }, [assignmentId, selectedId]);

  return (
    <div style={{ marginTop: 12 }}>
      <h5>Submission History</h5>
      {err ? (
        <div style={{ color: "#f66" }}>{err}</div>
      ) : items.length === 0 ? (
        <div>No submissions yet</div>
      ) : (
        <ul style={{ margin: 0, paddingLeft: 16 }}>
          {items.map((s) => (
            <li key={s.id} style={{ marginBottom: 6 }}>
              <button
                onClick={() => onSelect?.(s.id)}
                style={{
                  border: "1px solid #444",
                  borderRadius: 6,
                  padding: "6px 10px",
                  cursor: "pointer",
                  background: s.id === selectedId ? "#1f2937" : "#111827",
                  color: "white",
                }}
                title={`score ${s.score ?? "—"} | ${s.status}`}
              >
                #{s.id} — {new Date(s.created_at).toLocaleString()} — {s.status}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
