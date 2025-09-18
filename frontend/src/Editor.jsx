// frontend/src/Editor.jsx
import { useEffect, useRef } from "react";
import * as monaco from "monaco-editor";

// Wire Monaco web workers (works with Vite out-of-the-box)
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import JsonWorker   from 'monaco-editor/esm/vs/language/json/json.worker?worker';
import CssWorker    from 'monaco-editor/esm/vs/language/css/css.worker?worker';
import HtmlWorker   from 'monaco-editor/esm/vs/language/html/html.worker?worker';
import TsWorker     from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker';

// Define MonacoEnvironment once in the browser
if (typeof window !== 'undefined') {
  self.MonacoEnvironment = {
    getWorker(_workerId, label) {
      if (label === 'json') return new JsonWorker();
      if (label === 'css' || label === 'scss' || label === 'less') return new CssWorker();
      if (label === 'html' || label === 'handlebars' || label === 'razor') return new HtmlWorker();
      if (label === 'typescript' || label === 'javascript') return new TsWorker();
      return new EditorWorker();
    }
  };
}

export default function Editor({ language, value, onChange }) {
  const ref = useRef(null);
  const editorRef = useRef(null);

  useEffect(() => {
    editorRef.current = monaco.editor.create(ref.current, {
      value,
      language: mapLang(language),
      theme: 'vs-dark',
      automaticLayout: true,
      fontSize: 14,
      minimap: { enabled: false },
    });
    editorRef.current.onDidChangeModelContent(() => {
      onChange(editorRef.current.getValue());
    });
    return () => editorRef.current?.dispose();
  }, []);

  useEffect(() => {
    const model = editorRef.current.getModel();
    monaco.editor.setModelLanguage(model, mapLang(language));
  }, [language]);

  return <div style={{ height: 420, border: '1px solid #374151', borderRadius: 8 }} ref={ref} />;
}

function mapLang(l) {
  if (l === 'cpp') return 'cpp';
  if (l === 'javascript') return 'javascript';
  return l; // 'python' or 'java'
}
