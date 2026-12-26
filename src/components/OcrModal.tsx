import React, { useRef, useState } from 'react';
import { FileText, Upload, X } from 'lucide-react';
import type { OCRResult } from '../types';

interface OcrModalProps {
  open: boolean;
  onClose: () => void;
  onRunAuditWithRx: (rawText: string, imageBase64?: string, mimeType?: string) => void;
}

const SAMPLE_RX_TEXT = `1. Warfarin 5mg daily evening
2. Ibuprofen 400mg twice daily with food
3. Clarithromycin 500mg twice daily for 7 days
4. Calcium Carbonate 500mg morning`;

const SAMPLE_RX_IMAGE = '/src/assets/images/sample_rx_scan_1798232748480.jpg';

export const OcrModal: React.FC<OcrModalProps> = ({ open, onClose, onRunAuditWithRx }) => {
  const [rxText, setRxText] = useState(SAMPLE_RX_TEXT);
  const [preview, setPreview] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState('image/jpeg');
  const [ocrResult, setOcrResult] = useState<OCRResult | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMimeType(file.type || 'image/jpeg');
    const reader = new FileReader();
    reader.onload = () => {
      setPreview(String(reader.result));
    };
    reader.readAsDataURL(file);
  };

  const handleParse = async () => {
    setLoading(true);
    setNotice(null);
    try {
      const res = await fetch('/api/prescription/ocr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          raw_text: rxText,
          image_base64: preview || undefined,
          mime_type: mimeType,
        }),
      });
      const data = await res.json();
      if (data.ocr) setOcrResult(data.ocr);
      if (data.notice) setNotice(data.notice);
    } finally {
      setLoading(false);
    }
  };

  const useSampleScan = () => {
    setPreview(SAMPLE_RX_IMAGE);
    setRxText(
      `Warfarin 5mg daily evening\nMetformin 500mg twice daily with meals\nLisinopril 10mg morning\nLevothyroxine 75mcg fasting morning\nAtorvastatin 20mg evening`,
    );
    setNotice('Loaded sample prescription sheet. Click Run OCR + Audit to test the pipeline.');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ocr-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-slate-700 bg-[#0E1623] p-6">
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <h2 id="ocr-modal-title" className="text-lg font-semibold text-slate-100">
              Optical Prescription Scanner
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Upload a prescription photo or paste text to parse structured RxNorm medications and trigger a live swarm audit.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scanner"
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-2">
          <div className="space-y-3">
            <div className="overflow-hidden rounded-md border border-slate-800 bg-[#070C14]">
              {preview ? (
                <img
                  src={preview}
                  alt="Selected prescription preview"
                  referrerPolicy="no-referrer"
                  className="aspect-[4/3] w-full object-cover"
                />
              ) : (
                <div className="flex aspect-[4/3] flex-col items-center justify-center gap-2 p-4 text-center text-xs text-slate-500">
                  <FileText className="h-7 w-7 text-slate-600" />
                  <span>No image selected</span>
                  <button
                    type="button"
                    onClick={useSampleScan}
                    className="mt-1 text-cyan-400 hover:underline"
                  >
                    Load sample prescription scan
                  </button>
                </div>
              )}
            </div>

            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              onChange={handleFile}
              className="hidden"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-md border border-slate-700 bg-[#131D2D] px-3 py-2 text-xs font-medium text-slate-200 hover:border-cyan-400"
              >
                <Upload className="h-3.5 w-3.5" />
                Upload Image
              </button>
              {preview && (
                <button
                  type="button"
                  onClick={() => setPreview(null)}
                  className="rounded-md border border-slate-800 px-3 py-2 text-xs text-slate-400 hover:text-slate-200"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-col">
            <label htmlFor="rx-text-area" className="text-xs font-medium text-slate-300">
              Prescription Text (OCR Fallback / Direct Input)
            </label>
            <textarea
              id="rx-text-area"
              rows={7}
              value={rxText}
              onChange={(e) => setRxText(e.target.value)}
              className="mt-1.5 w-full flex-1 rounded-md border border-slate-700 bg-[#070C14] p-3 font-mono text-xs leading-relaxed text-slate-100"
              placeholder="Warfarin 5mg daily evening"
            />
          </div>
        </div>

        {notice && (
          <div className="mt-4 rounded-md border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-200">
            {notice}
          </div>
        )}

        {ocrResult && (
          <div className="mt-4 rounded-md border border-slate-800 bg-[#070C14] p-3.5 text-xs">
            <div className="flex items-center justify-between text-slate-400">
              <span className="font-semibold text-slate-200">
                Extracted {ocrResult.extracted_medications.length} Medication(s)
              </span>
              <span className="font-mono-tabular">
                Confidence {Math.round(ocrResult.confidence * 100)}%
              </span>
            </div>
            <ul className="mt-2 divide-y divide-slate-800/70">
              {ocrResult.extracted_medications.map((m) => (
                <li key={m.id} className="flex items-center justify-between py-1.5">
                  <span className="text-slate-200">
                    {m.name} {m.dosage_value}
                    {m.dosage_unit} · {m.frequency}
                  </span>
                  <span className="font-mono-tabular text-slate-400">
                    {m.rxcui ? `RxCUI ${m.rxcui}` : 'Unmatched'}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-800 pt-4">
          <button
            type="button"
            onClick={handleParse}
            disabled={loading}
            className="rounded-md border border-slate-700 px-4 py-2 text-xs font-medium text-slate-200 hover:border-slate-500"
          >
            {loading ? 'Parsing…' : 'Preview Extraction'}
          </button>
          <button
            type="button"
            onClick={() => {
              const isDataUrl = preview?.startsWith('data:');
              onRunAuditWithRx(rxText, isDataUrl ? preview! : undefined, mimeType);
              onClose();
            }}
            className="rounded-md bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
          >
            Run OCR + Multi-Agent Audit
          </button>
        </div>
      </div>
    </div>
  );
};
