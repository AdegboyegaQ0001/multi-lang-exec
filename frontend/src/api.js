// frontend/src/api.js
export const API = import.meta.env.VITE_API_URL || "/api";

export function headers() {
  const h = { "Content-Type": "application/json" };
  const key = import.meta.env.VITE_API_KEY;
  if (key) h["x-api-key"] = key;
  return h;
}

// ---- assignments / submissions ----
export async function createAssignment(title, testCases) {
  const r = await fetch(`${API}/api/assignments`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ title, testCases }),
  });
  if (!r.ok) throw new Error(await r.text());
  return r.json();
}

export async function submitCode(assignmentId, language, code) {
  const r = await fetch(`${API}/api/submissions`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ assignmentId, language, code }),
  });
  if (!r.ok) throw new Error(await r.text());
  return r.json(); // { submissionId }
}

export async function getSubmission(id) {
  const r = await fetch(`${API}/api/submissions/${id}`, { headers: headers() });
  if (!r.ok) throw new Error(await r.text());
  return r.json(); // { submission, results }
}

// Always return an array for the history call
export async function listSubmissions(assignmentId) {
  const r = await fetch(`${API}/api/assignments/${assignmentId}/submissions`, {
    headers: headers(),
  });
  if (!r.ok) throw new Error(await r.text());
  const d = await r.json();
  return Array.isArray(d) ? d : (d.submissions || d.items || []);
}

// ---- notes ----
// Always return an array here as well
export async function listNotes(submissionId) {
  const r = await fetch(`${API}/api/submissions/${submissionId}/notes`, {
    headers: headers(),
  });
  if (!r.ok) throw new Error(await r.text());
  const d = await r.json();
  return Array.isArray(d) ? d : (d.notes || []);
}

// Return the created note object
export async function addNote(submissionId, note) {
  const r = await fetch(`${API}/api/submissions/${submissionId}/notes`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ note }),
  });
  if (!r.ok) throw new Error(await r.text());
  const d = await r.json();
  return d.note || d;
}
