import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';

type Monaco = Parameters<OnMount>[1];

// pull the failing line number and message out of Python / Java error output
function parseErrors(language: string, text: string) {
    const found: { line: number; message: string }[] = [];
    const lines = text.split('\n');
    if (language === 'java') {
        for (const l of lines) {
            const m = l.match(/\.java:(\d+): (?:error|warning): (.*)/);
            if (m) found.push({ line: +m[1], message: m[2] });
        }
        if (!found.length) {
            const exc = lines.find((l) => /^Exception in thread|^Caused by/.test(l));
            const at = text.match(/\(Main\.java:(\d+)\)/);
            if (exc && at) found.push({ line: +at[1], message: exc });
        }
    } else if (language === 'c' || language === 'cpp') {
        for (const l of lines) {
            const m = l.match(/main\.cpp?:(\d+):\d+: (?:fatal )?(?:error|warning): (.*)/);
            if (m) found.push({ line: +m[1], message: m[2] });
        }
    } else if (language === 'go') {
        for (const l of lines) {
            const m = l.match(/main\.go:(\d+):\d+: (.*)/);
            if (m) found.push({ line: +m[1], message: m[2] });
        }
        if (!found.length) {
            const at = text.match(/main\.go:(\d+)/);
            const msg = lines.find((l) => /^panic:/.test(l));
            if (at && msg) found.push({ line: +at[1], message: msg });
        }
    } else if (language === 'javascript') {
        const at = text.match(/\[eval\]:(\d+)/);
        const msg = lines.find((l) => /^\w*(Error|Exception)\b/.test(l));
        if (at) found.push({ line: +at[1], message: msg ?? 'Error' });
    } else {
        const frames = [...text.matchAll(/File "<string>", line (\d+)/g)];
        const last = frames[frames.length - 1];
        if (last) {
            const msg = [...lines].reverse().find((l) => /^\w*(Error|Exception)\b/.test(l));
            found.push({ line: +last[1], message: msg ?? 'Error' });
        }
    }
    return found;
}

type CodeFile = { id: number; name: string; language: string; content: string };

const samples: Record<string, string> = {
    python: 'print("hello")',
    java: `public class Main {
    public static void main(String[] args) {
        System.out.println("hello");
    }
}`,
    javascript: 'console.log("hello");',
    c: `#include <stdio.h>

int main(void) {
    printf("hello\\n");
    return 0;
}`,
    cpp: `#include <iostream>

int main() {
    std::cout << "hello" << std::endl;
    return 0;
}`,
    go: `package main

import "fmt"

func main() {
    fmt.Println("hello")
}`,
};

// extension <-> language
const extensions: Record<string, string> = {
    python: '.py', java: '.java', javascript: '.js', c: '.c', cpp: '.cpp', go: '.go',
};
const extPattern = /\.(py|java|js|c|cpp|go)$/i;

// the file name decides the language
const languageOf = (name: string) =>
    Object.keys(extensions).find((l) => name.toLowerCase().endsWith(extensions[l])) ?? 'python';

export default function App() {
    const editorRef = useRef<Parameters<OnMount>[0] | null>(null);
    const monacoRef = useRef<Monaco | null>(null);
    const socketRef = useRef<WebSocket | null>(null);
    const saveTimer = useRef<number | undefined>(undefined);
    const filesRef = useRef<CodeFile[]>([]);
    const [files, setFiles] = useState<CodeFile[]>([]);
    const [activeId, setActiveId] = useState<number | null>(null);
    const [openIds, setOpenIds] = useState<number[]>([]);
    const [newLanguage, setNewLanguage] = useState('python');
    const [output, setOutput] = useState('');
    const [input, setInput] = useState('');
    const [running, setRunning] = useState(false);
    const [status, setStatus] = useState('');
    const [failed, setFailed] = useState(false);

    const active = files.find((f) => f.id === activeId);
    filesRef.current = files;

    useEffect(() => {
        fetch('/api/files')
            .then((res) => res.json())
            .then((data: CodeFile[]) => {
                setFiles(data);
                setActiveId(data[0]?.id ?? null);
                setOpenIds(data[0] ? [data[0].id] : []);
            })
            .catch(() => setStatus('Could not load files'));
    }, []);

    const request = async (url: string, method: string, body?: object) => {
        const res = await fetch(url, {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: body && JSON.stringify(body),
        });
        if (!res.ok) {
            setStatus(`Request failed: ${res.status}`);
            throw new Error(`HTTP ${res.status}`);
        }
        return res;
    };

    const openFile = (id: number) => {
        setOpenIds((ids) => (ids.includes(id) ? ids : [...ids, id]));
        setActiveId(id);
    };

    const closeTab = (id: number) => {
        const idx = openIds.indexOf(id);
        const rest = openIds.filter((x) => x !== id);
        setOpenIds(rest);
        if (id === activeId) setActiveId(rest[Math.min(idx, rest.length - 1)] ?? null);
    };

    const createFile = async () => {
        const typed = prompt('File name (without extension)');
        if (!typed) return;
        const base = typed.replace(extPattern, '');
        const name = base + extensions[newLanguage];
        const res = await request('/api/files', 'POST', {
            name, language: newLanguage, content: samples[newLanguage],
        });
        const file: CodeFile = await res.json();
        setFiles((list) => [...list, file]);
        openFile(file.id);
    };

    // saves one file by id, so a late autosave never lands on the wrong file
    const persist = async (id: number, content: string) => {
        const file = filesRef.current.find((f) => f.id === id);
        if (!file) return;
        setStatus('Saving...');
        try {
            await request(`/api/files/${id}`, 'PUT', {
                name: file.name, language: languageOf(file.name), content,
            });
            setFiles((list) => list.map((f) => (f.id === id ? { ...f, content } : f)));
            setStatus(`Saved ${file.name}`);
        } catch {
            setStatus('Save failed - will retry on next edit');
        }
    };

    const save = () => {
        if (!active) return;
        window.clearTimeout(saveTimer.current);
        return persist(active.id, editorRef.current?.getValue() ?? '');
    };

    const clearMarkers = () => {
        const model = editorRef.current?.getModel();
        if (model) monacoRef.current?.editor.setModelMarkers(model, 'run', []);
    };

    const showMarkers = (language: string, text: string) => {
        const model = editorRef.current?.getModel();
        const monaco = monacoRef.current;
        if (!model || !monaco) return;
        const markers = parseErrors(language, text)
            .filter((e) => e.line >= 1 && e.line <= model.getLineCount())
            .map((e) => ({
                severity: monaco.MarkerSeverity.Error,
                message: e.message,
                startLineNumber: e.line,
                endLineNumber: e.line,
                startColumn: model.getLineFirstNonWhitespaceColumn(e.line) || 1,
                endColumn: model.getLineMaxColumn(e.line),
            }));
        monaco.editor.setModelMarkers(model, 'run', markers);
    };

    const onEdit = (value: string | undefined) => {
        if (!active) return;
        clearMarkers();
        const id = active.id;
        setStatus('Unsaved changes');
        window.clearTimeout(saveTimer.current);
        saveTimer.current = window.setTimeout(() => persist(id, value ?? ''), 1000);
    };

    const renameFile = async () => {
        if (!active) return;
        const typed = prompt('New file name', active.name);
        if (!typed) return;
        const ext = typed.match(extPattern);
        const name = ext ? typed : typed + extensions[languageOf(active.name)];
        if (name === active.name) return;
        const content = editorRef.current?.getValue() ?? active.content;
        window.clearTimeout(saveTimer.current);
        await request(`/api/files/${active.id}`, 'PUT', {
            name, language: languageOf(name), content,
        });
        setFiles((list) => list.map((f) =>
            f.id === active.id ? { ...f, name, language: languageOf(name), content } : f));
        setStatus(`Renamed to ${name}`);
    };

    const deleteFile = async () => {
        if (!active || !confirm(`Delete ${active.name}?`)) return;
        await request(`/api/files/${active.id}`, 'DELETE');
        const rest = files.filter((f) => f.id !== active.id);
        setFiles(rest);
        closeTab(active.id);
    };

    const onKeyDown = (e: KeyboardEvent) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 's') {
            e.preventDefault();
            save();
        }
    };

    const run = () => {
        if (!active) return;
        setOutput('');
        setFailed(false);
        clearMarkers();
        setRunning(true);
        const language = languageOf(active.name);
        let collected = '';
        let finished = false;
        const ws = new WebSocket(`ws://${location.host}/ws/run`);
        socketRef.current = ws;
        ws.onopen = () =>
            ws.send(JSON.stringify({
                type: 'run',
                language,
                code: editorRef.current?.getValue() ?? '',
            }));
        ws.onmessage = (event) => {
            const msg = JSON.parse(event.data);
            if (msg.type === 'output') {
                collected += msg.data;
                setOutput((o) => o + msg.data);
            }
            if (msg.type === 'exit') {
                finished = true;
                setFailed(msg.code !== 0);
                if (msg.code !== 0) showMarkers(language, collected);
                setOutput((o) => o + `\n[exit code ${msg.code}, ${msg.timeMs} ms]`);
                ws.close();
            }
        };
        ws.onerror = () =>
            setOutput((o) => o + 'Could not connect to the server. Is the backend running?\n');
        ws.onclose = () => {
            setRunning(false);
            if (!finished) setOutput((o) => o + '\n[connection closed before the run finished]');
        };
    };

    const sendInput = () => {
        socketRef.current?.send(JSON.stringify({ type: 'input', data: input }));
        setOutput((o) => o + input + '\n');
        setInput('');
    };

    return (
        <div style={{ display: 'flex', height: '100vh' }} onKeyDown={onKeyDown}>
            <aside style={{ width: 200, padding: 8, borderRight: '1px solid #ccc' }}>
                <select value={newLanguage} onChange={(e) => setNewLanguage(e.target.value)}>
                    <option value="python">Python</option>
                    <option value="java">Java</option>
                    <option value="javascript">JavaScript</option>
                    <option value="c">C</option>
                    <option value="cpp">C++</option>
                    <option value="go">Go</option>
                </select>
                <button onClick={createFile}>+ New file</button>
                {files.map((f) => (
                    <div key={f.id} onClick={() => openFile(f.id)}
                         style={{ cursor: 'pointer', fontWeight: f.id === activeId ? 'bold' : 'normal' }}>
                        {f.name}
                    </div>
                ))}
            </aside>

            <main style={{ flex: 1, minWidth: 0, padding: 8, overflow: 'auto' }}>
                <button onClick={run} disabled={running || !active}>Run</button>
                <button onClick={() => socketRef.current?.close()} disabled={!running}>Stop</button>
                <button onClick={save} disabled={!active}>Save</button>
                <button onClick={renameFile} disabled={!active || running}>Rename</button>
                <button onClick={deleteFile} disabled={!active || running}>Delete</button>
                <span> {status}</span>

                <div style={{ display: 'flex', gap: 2, marginTop: 8, overflowX: 'auto' }}>
                    {openIds.map((id) => files.find((f) => f.id === id)).filter((f) => f).map((f) => (
                        <div key={f!.id} onClick={() => setActiveId(f!.id)}
                             style={{
                                 padding: '4px 8px', cursor: 'pointer', whiteSpace: 'nowrap',
                                 borderBottom: f!.id === activeId ? '2px solid #007acc' : '2px solid transparent',
                                 fontWeight: f!.id === activeId ? 'bold' : 'normal',
                             }}>
                            {f!.name}{' '}
                            <span title="Close tab" onClick={(e) => { e.stopPropagation(); closeTab(f!.id); }}>×</span>
                        </div>
                    ))}
                </div>

                {active ? (
                    <Editor height="60vh" theme="vs-dark" path={String(active.id)}
                            language={languageOf(active.name)} defaultValue={active.content}
                            onChange={onEdit}
                            onMount={(editor, monaco) => { editorRef.current = editor; monacoRef.current = monaco; }} />
                ) : (
                    <p>Create a file to start.</p>
                )}

                <pre style={{ color: failed ? '#e5484d' : 'inherit' }}>{output}</pre>
                {running && (
                    <input value={input} placeholder="Type input and press Enter"
                           onChange={(e) => setInput(e.target.value)}
                           onKeyDown={(e) => e.key === 'Enter' && sendInput()} />
                )}
            </main>
        </div>
    );
}