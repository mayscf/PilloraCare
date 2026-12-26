import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, FileCode } from 'lucide-react';
import type { CodebaseFileMeta } from '../types';

export const CodebaseView: React.FC = () => {
  const [files, setFiles] = useState<CodebaseFileMeta[]>([]);
  const [selected, setSelected] = useState<string>('agents.py');
  const [content, setContent] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    fetch('/api/codebase')
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.files)) setFiles(d.files);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!selected) return;
    setLoading(true);
    fetch(`/api/codebase/${encodeURIComponent(selected)}`)
      .then((r) => r.json())
      .then((d) => setContent(typeof d.content === 'string' ? d.content : ''))
      .catch(() => setContent('Unable to load file.'))
      .finally(() => setLoading(false));
  }, [selected]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleDownload = () => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = selected;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="border-b border-slate-800 pb-4">
        <h2 className="text-xl font-semibold text-slate-100">
          Python FastAPI Multi-Agent Codebase
        </h2>
        <p className="mt-1 text-sm text-slate-400">
          Complete, un-truncated reference build deliverable matching the hackathon specification (config.py, models.py, tools.py, agents.py, app.py, requirements.txt, README.md).
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="divide-y divide-slate-800/80 overflow-hidden rounded-lg border border-slate-800 bg-[#0E1623] lg:col-span-3">
          {files.map((file) => {
            const active = selected === file.name;
            return (
              <button
                key={file.name}
                type="button"
                onClick={() => setSelected(file.name)}
                className={`flex w-full items-center justify-between px-4 py-3 text-left transition-colors ${
                  active
                    ? 'bg-cyan-500/12 text-cyan-300'
                    : 'text-slate-300 hover:bg-[#131D2D]'
                }`}
              >
                <span className="inline-flex items-center gap-2 font-mono text-xs font-medium">
                  <FileCode className="h-3.5 w-3.5" />
                  {file.name}
                </span>
                <span className="font-mono-tabular text-[11px] text-slate-500">
                  {file.lines} lines
                </span>
              </button>
            );
          })}
        </div>

        <div className="overflow-hidden rounded-lg border border-slate-800 bg-[#070C14] lg:col-span-9">
          <div className="flex items-center justify-between border-b border-slate-800 bg-[#0E1623] px-4 py-2.5">
            <span className="font-mono text-xs font-semibold text-slate-200">{selected}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:border-slate-500"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 rounded-md bg-cyan-500/15 px-2.5 py-1 text-xs font-medium text-cyan-300 hover:bg-cyan-500/25"
              >
                <Download className="h-3.5 w-3.5" />
                Download
              </button>
            </div>
          </div>

          <pre className="max-h-[580px] overflow-auto p-4 font-mono text-xs leading-relaxed text-slate-200">
            {loading ? 'Loading module…' : content}
          </pre>
        </div>
      </div>
    </div>
  );
};
