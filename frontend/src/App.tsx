import { useRef, useState } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';

export default function App() {
  const editorRef = useRef<Parameters<OnMount>[0] | null>(null);
  const [output, setOutput] = useState('');

  const run = async () => {
    const res = await fetch('/api/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ language: 'python', code: editorRef.current?.getValue() ?? '' }),
    });
    setOutput(await res.text());
  };

  return (
      <>
        <Editor
            height="60vh"
            theme="vs-dark"
            defaultLanguage="python"
            defaultValue='print("hello")'
            onMount={(editor) => { editorRef.current = editor; }}
        />
        <button onClick={run}>Run</button>
        <pre>{output}</pre>
      </>
  );
}