import React, { useState, useEffect } from "react";
import Editor from './Editor.jsx';
import { createAssignment, submitCode, getSubmission } from './api.js';
import SubmissionNotes from './SubmissionNotes.jsx';
import SubmissionHistory from './SubmissionHistory.jsx';   // <-- NEW

export default function App(){
  const [title, setTitle] = useState('Sum Two Integers');
  const [tcs, setTcs] = useState([{input:"1 2\n", expected_output:"3\n", weight:1}]);
  const [assignmentId, setAssignmentId] = useState(null);

  const [language, setLanguage] = useState('python');
  const [code, setCode] = useState(`# read two ints and print sum
a,b = map(int, input().split())
print(a+b)`);

  // id of the last submission we created (live run, if any)
  const [submittedId, setSubmittedId] = useState(null);

  // id the user is currently viewing in the UI (can be any history item)
  const [viewId, setViewId] = useState(null);              // <-- NEW

  // server state for the viewed submission (includes results[])
  const [submission, setSubmission] = useState(null);

  async function addTC(){
    setTcs([...tcs, {input:"", expected_output:"", weight:1}]);
  }
  function updateTC(i, key, val){
    const arr = [...tcs];
    arr[i][key] = val;
    setTcs(arr);
  }

  async function handleCreate(){
    const res = await createAssignment(title, tcs);
    setAssignmentId(res.id);
  }

  async function handleSubmit(){
    if (!assignmentId) return;
    // clear previous state so UI doesn't show stale results
    setSubmission(null);

    const res = await submitCode(assignmentId, language, code);
    // drives polling below (live) and sets the currently viewed id
    setSubmittedId(res.submissionId);
    setViewId(res.submissionId);                           // <-- NEW
  }

  // Poll /api/submissions/:id for the *live* submission (until 'done').
  // Only update the UI if the user is *viewing* this same submission.
  useEffect(() => {
    let timer = null;

    async function poll(){
      if(!submittedId) return;
      try {
        const data = await getSubmission(submittedId);
        if (viewId === submittedId) setSubmission(data);   // <-- respect the user's selection
        if (data?.submission?.status !== 'done') {
          timer = setTimeout(poll, 1000);
        }
      } catch {
        timer = setTimeout(poll, 1200); // gentle backoff
      }
    }

    poll();
    return () => { if (timer) clearTimeout(timer); };
  }, [submittedId, viewId]);                                // <-- also depend on viewId

  // When the user clicks an item in Submission History, fetch it once.
  useEffect(() => {
    if (!viewId || viewId === submittedId) return;         // live poller already handles that case
    let cancelled = false;
    (async () => {
      try {
        const data = await getSubmission(viewId);
        if (!cancelled) setSubmission(data);
      } catch {}
    })();
    return () => { cancelled = true; };
  }, [viewId, submittedId]);

  // helper: last test result (for Latest Output)
  const last = submission?.results?.length
    ? submission.results[submission.results.length - 1]
    : null;

  return (
    <main>
      <section>
        <h4>Create Assignment</h4>
        <label>Title</label>
        <input value={title} onChange={e=>setTitle(e.target.value)}/>
        <h5>Test Cases</h5>
        {tcs.map((tc,i)=>(
          <div key={i} className="row">
            <textarea rows="3" placeholder="input"
              value={tc.input}
              onChange={e=>updateTC(i,'input',e.target.value)} />
            <textarea rows="3" placeholder="expected_output"
              value={tc.expected_output}
              onChange={e=>updateTC(i,'expected_output',e.target.value)} />
            <input style={{width:80}} type="number" step="0.1"
              value={tc.weight}
              onChange={e=>updateTC(i,'weight',e.target.value)} />
          </div>
        ))}
        <div className="row" style={{marginTop:8}}>
          <button onClick={addTC}>+ Add Test</button>
          <button onClick={handleCreate} disabled={!!assignmentId}>Create Assignment</button>
          {assignmentId && <span> ✅ ID: {assignmentId}</span>}
        </div>
      </section>

      <section>
        <h4>Submit Code</h4>
        <label>Assignment ID</label>
        <input
          value={assignmentId ?? ''}
          onChange={e=>setAssignmentId(parseInt(e.target.value)||null)}
        />
        <label>Language</label>
        <select value={language} onChange={e=>setLanguage(e.target.value)}>
          <option value="python">Python</option>
          <option value="javascript">JavaScript</option>
          <option value="java">Java</option>
          <option value="cpp">C++</option>
        </select>
        <label>Source Code</label>
        <Editor language={language} value={code} onChange={setCode} />

        <div className="row">
          <button onClick={handleSubmit} disabled={!assignmentId}>Run & Grade</button>
          {submission && (
            <strong style={{marginLeft:8}}>
              Score: {submission.submission?.score}% ({submission.submission?.status})
            </strong>
          )}
        </div>

        {submission?.results?.length ? (
          <div style={{marginTop:10}}>
            <h5>Feedback</h5>
            {submission.results.map((r)=>(
              <div key={r.id} style={{marginBottom:8}}>
                <div>Test #{r.test_case_id}: {r.passed ? '✅' : '❌'} — {r.duration_ms}ms</div>
                {!r.passed && <>
                  <div><em>Output</em></div><pre>{r.output || ''}</pre>
                  <div><em>Error</em></div><pre>{r.error || ''}</pre>
                </>}
              </div>
            ))}
          </div>
        ) : null}

        {/* NEW: Always show the program's stdout/stderr for the most recent test */}
        {last && (
          <div style={{marginTop:12}}>
            <h5>Latest Output</h5>
            <pre>{last.output || ''}</pre>
            {last.error ? (<><div><em>Error</em></div><pre>{last.error}</pre></>) : null}
          </div>
        )}

        {/* NEW: History list — click to load any prior run */}
        <SubmissionHistory
          assignmentId={assignmentId}
          selectedId={viewId}
          onSelect={setViewId}
        />

        {/* Notes panel now follows the currently *viewed* submission */}
        {viewId && (
          <SubmissionNotes submissionId={viewId} />
        )}
      </section>
    </main>
  );
}
