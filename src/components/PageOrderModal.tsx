import { useState } from 'react';
import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import type { ChapterMeta } from '../types';

interface PageOrderModalProps {
  seriesId: string;
  chapter: ChapterMeta;
  onClose: () => void;
  onSaveOrder: (chapterId: string, pageOrder: string[]) => Promise<void>;
}

export function PageOrderModal({ seriesId, chapter, onClose, onSaveOrder }: PageOrderModalProps) {
  const [pages, setPages] = useState(chapter.pages);
  const [saving, setSaving] = useState(false);

  function move(idx: number, dir: -1 | 1) {
    const next = [...pages];
    const target = idx + dir;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    setPages(next);
  }

  async function handleSave() {
    setSaving(true);
    try {
      await onSaveOrder(
        chapter.id,
        pages.map((p) => p.filename),
      );
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-4xl rounded-2xl border border-surface-700 bg-surface-900 p-6 shadow-2xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-lg font-semibold text-white">
              Ordenar páginas — Cap. {chapter.number}
            </h2>
            <p className="text-xs text-slate-400">
              Ajusta el orden y luego publica para regenerar el .cbz en Kavita
            </p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-3 overflow-y-auto pr-1 py-1">
          {pages.map((p, idx) => (
            <div
              key={p.filename}
              className="rounded-xl border border-surface-700 bg-surface-850 overflow-hidden flex flex-col"
            >
              <div className="aspect-[3/4] bg-surface-950 relative">
                <img
                  src={`/api/series/${seriesId}/chapters/${chapter.id}/pages/${encodeURIComponent(p.filename)}`}
                  alt={p.originalName}
                  loading="lazy"
                  className="w-full h-full object-cover"
                />
                <span className="absolute top-1.5 left-1.5 rounded-md bg-black/75 px-1.5 py-0.5 text-[11px] font-mono text-white">
                  #{idx + 1}
                </span>
              </div>
              <div className="flex items-center justify-between px-2 py-1.5 border-t border-surface-700/60">
                <button
                  onClick={() => move(idx, -1)}
                  disabled={idx === 0}
                  className="p-1 rounded hover:bg-surface-800 text-slate-300 disabled:opacity-30"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                </button>
                <span className="text-[10px] text-slate-400 truncate max-w-[70px]">
                  {p.originalName}
                </span>
                <button
                  onClick={() => move(idx, 1)}
                  disabled={idx === pages.length - 1}
                  className="p-1 rounded hover:bg-surface-800 text-slate-300 disabled:opacity-30"
                >
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="flex justify-end gap-2 pt-4 mt-2 border-t border-surface-800">
          <button
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-sm text-slate-300 hover:bg-surface-800"
          >
            Cancelar
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="rounded-xl bg-accent-500 hover:bg-accent-600 disabled:opacity-50 px-5 py-2 text-sm font-semibold text-surface-950"
          >
            {saving ? 'Guardando...' : 'Guardar Orden'}
          </button>
        </div>
      </div>
    </div>
  );
}
