import { useRef, useState } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';

const samples = {
    python: 'print("hello")',
    java: `public class Main {
    public static void main(String[] args) {
        System.out.println("hello");
    }
}`,
};

type Language = keyof typeof samples;
type Result = { output: string; exitCode: number; timeMs: number };

export default function App() {
    const editorRef = useRef<Parameters<OnMount>[0] | null>(null);
    const [language, setLanguage] = useState<Language>('python');
    const [result, setResult] = useState<Result | null>(null);
    const [running, setRunning] = useState(false);

    const run = async () => {
        setRunning(true);
        try {
            const res = await fetch('/api/run', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ language, code: editorRef.current?.getValue() ?? '' }),
            });
            if (!res.ok) throw new Error(`Server error ${res.status}`);
            setResult(await res.json());
        } catch (e) {
            setResult({ output: String(e), exitCode: 1, timeMs: 0 });
        } finally {
            setRunning(false);
        }
    };

    return (
        <>
            <select value={language} onChange={(e) => setLanguage(e.target.value as Language)}>
                <option value="python">Python</option>
                <option value="java">Java</option>
            </select>
            <button onClick={run} disabled={running}>{running ? 'Running...' : 'Run'}</button>

            <Editor
                height="60vh"
                theme="vs-dark"
                path={language}
                defaultLanguage={language}
                defaultValue={samples[language]}
                onMount={(editor) => { editorRef.current = editor; }}
            />

            {result && (
                <>
                    <pre style={{ color: result.exitCode === 0 ? 'inherit' : 'red' }}>{result.output}</pre>
                    <small>Exit code {result.exitCode} · {result.timeMs} ms</small>
                </>
            )}
        </>
    );
}