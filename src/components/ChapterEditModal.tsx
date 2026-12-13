import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { ChapterMeta } from '../types';

interface ChapterEditModalProps {
  chapter: ChapterMeta;
  onClose: () => void;
  onSave: (chapterId: string, patch: { number: string; volume: string; title: string }) => Promise<void>;
}

export function ChapterEditModal({ chapter, onClose, onSave }: ChapterEditModalProps) {
  const [number, setNumber] = useState(chapter.number);
  const [volume, setVolume] = useState(chapter.volume);
  const [title, setTitle] = useState(chapter.title);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!number.trim()) return;
    setSaving(true);
    try {
      await onSave(chapter.id, {
        number: number.trim(),
        volume: volume.trim(),
        title: title.trim(),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-surface-700 bg-surface-900 p-6 shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-white">Editar Capítulo</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Capítulo Nº *</label>
              <input
                type="text"
                required
                value={number}
                onChange={(e) => setNumber(e.target.value)}
                className="w-full rounded-xl bg-surface-850 border border-surface-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-accent-500"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Volumen / Tomo</label>
              <input
                type="text"
                value={volume}
                onChange={(e) => setVolume(e.target.value)}
                className="w-full rounded-xl bg-surface-850 border border-surface-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-accent-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Título del capítulo</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-xl bg-surface-850 border border-surface-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-accent-500"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2 text-sm text-slate-300 hover:bg-surface-800"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-accent-500 hover:bg-accent-600 disabled:opacity-50 px-5 py-2 text-sm font-semibold text-surface-950"
            >
              {saving ? 'Guardando...' : 'Guardar Cambios'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
