import { useEffect, useState, type ChangeEvent } from 'react';
import { ArrowLeft, ArrowRight, GripVertical, ImagePlus, Trash2, X } from 'lucide-react';
import type { ChapterMeta } from '../types';

interface PageOrderModalProps {
  seriesId: string;
  chapter: ChapterMeta;
  onClose: () => void;
  onSaveOrder: (chapterId: string, pageOrder: string[]) => Promise<void>;
  onDeletePage: (chapterId: string, filename: string) => Promise<void>;
  onAddPages: (chapterId: string, files: File[]) => Promise<void>;
}

export function PageOrderModal({
  seriesId,
  chapter,
  onClose,
  onSaveOrder,
  onDeletePage,
  onAddPages,
}: PageOrderModalProps) {
  const [pages, setPages] = useState(chapter.pages);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setPages(chapter.pages);
  }, [chapter.pages]);

  function move(idx: number, dir: -1 | 1) {
    const next = [...pages];
    const target = idx + dir;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    setPages(next);
  }

  function reorderByDrag(fromIdx: number, toIdx: number) {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0) return;
    setPages((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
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

  async function handleAddFiles(e: ChangeEvent<HTMLInputElement>) {
    const list = e.target.files;
    if (!list || list.length === 0) return;
    setSaving(true);
    try {
      await onAddPages(chapter.id, Array.from(list));
    } finally {
      setSaving(false);
      e.target.value = '';
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-5xl rounded-2xl border border-surface-700 bg-surface-900 p-6 shadow-2xl max-h-[90vh] flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-lg font-semibold text-white">
              Editar páginas CBZ — Cap. {chapter.number} ({pages.length} págs.)
            </h2>
            <p className="text-xs text-slate-400">
              Arrastra y suelta las páginas para reordenarlas, elimina o agrega páginas y luego pulsa Enviar / Publicar
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-accent-500/40 bg-accent-500/15 hover:bg-accent-500/25 px-3 py-1.5 text-xs font-medium text-accent-500">
              <ImagePlus className="h-3.5 w-3.5" />
              Agregar páginas
              <input
                type="file"
                multiple
                accept="image/*"
                onChange={handleAddFiles}
                className="hidden"
              />
            </label>
            <button onClick={onClose} className="text-slate-400 hover:text-white p-1">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-3 overflow-y-auto pr-1 py-1">
          {pages.map((p, idx) => {
            const isDragging = dragIdx === idx;
            const isOver = overIdx === idx && dragIdx !== null && dragIdx !== idx;
            return (
              <div
                key={p.filename}
                draggable
                onDragStart={(e) => {
                  setDragIdx(idx);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', String(idx));
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (overIdx !== idx) setOverIdx(idx);
                }}
                onDragLeave={() => {
                  if (overIdx === idx) setOverIdx(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const from = dragIdx ?? Number(e.dataTransfer.getData('text/plain'));
                  if (!Number.isNaN(from)) {
                    reorderByDrag(from, idx);
                  }
                  setDragIdx(null);
                  setOverIdx(null);
                }}
                onDragEnd={() => {
                  setDragIdx(null);
                  setOverIdx(null);
                }}
                className={`rounded-xl border bg-surface-850 overflow-hidden flex flex-col cursor-grab active:cursor-grabbing transition-all select-none ${
                  isOver
                    ? 'border-accent-500 ring-2 ring-accent-500/40 scale-[1.02]'
                    : isDragging
                      ? 'opacity-40 border-accent-500/50'
                      : 'border-surface-700 hover:border-surface-500'
                }`}
              >
                <div className="aspect-[3/4] bg-surface-950 relative">
                  <img
                    src={`/api/series/${seriesId}/chapters/${chapter.id}/pages/${encodeURIComponent(p.filename)}`}
                    alt={p.originalName}
                    loading="lazy"
                    draggable={false}
                    className="w-full h-full object-cover pointer-events-none select-none"
                  />
                  <span className="absolute top-1.5 left-1.5 inline-flex items-center gap-1 rounded-md bg-black/75 px-1.5 py-0.5 text-[11px] font-mono text-white">
                    <GripVertical className="h-3 w-3 text-slate-400" />
                    #{idx + 1}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (confirm(`¿Eliminar página #${idx + 1}?`)) {
                        void onDeletePage(chapter.id, p.filename);
                      }
                    }}
                    title="Eliminar página"
                    className="absolute top-1.5 right-1.5 rounded-md bg-black/75 p-1 text-red-400 hover:text-red-300 opacity-85 hover:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="flex items-center justify-between px-2 py-1.5 border-t border-surface-700/60">
                  <button
                    type="button"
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
                    type="button"
                    onClick={() => move(idx, 1)}
                    disabled={idx === pages.length - 1}
                    className="p-1 rounded hover:bg-surface-800 text-slate-300 disabled:opacity-30"
                  >
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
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
