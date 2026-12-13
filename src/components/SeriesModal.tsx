import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { LibraryType, SeriesStatus } from '../types';

interface SeriesModalProps {
  onClose: () => void;
  onCreate: (payload: {
    title: string;
    library: LibraryType;
    author: string;
    artist: string;
    summary: string;
    genres: string[];
    status: SeriesStatus;
    language: string;
  }) => Promise<void>;
}

export function SeriesModal({ onClose, onCreate }: SeriesModalProps) {
  const [title, setTitle] = useState('');
  const [library, setLibrary] = useState<LibraryType>('manga');
  const [author, setAuthor] = useState('');
  const [artist, setArtist] = useState('');
  const [genresText, setGenresText] = useState('');
  const [status, setStatus] = useState<SeriesStatus>('Ongoing');
  const [language, setLanguage] = useState('es');
  const [summary, setSummary] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      await onCreate({
        title: title.trim(),
        library,
        author: author.trim(),
        artist: artist.trim(),
        summary: summary.trim(),
        genres: genresText
          .split(',')
          .map((g) => g.trim())
          .filter(Boolean),
        status,
        language: language.trim() || 'es',
      });
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-surface-700 bg-surface-900 p-6 shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-white">Nueva Serie / Historia</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs text-slate-300 mb-1">Título *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ej. Crónicas de Salvathore"
                className="w-full rounded-xl bg-surface-850 border border-surface-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-accent-500"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Biblioteca</label>
              <select
                value={library}
                onChange={(e) => setLibrary(e.target.value as LibraryType)}
                className="w-full rounded-xl bg-surface-850 border border-surface-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-accent-500"
              >
                <option value="manga">Manga</option>
                <option value="comics">Comics</option>
                <option value="books">Books (EPUB/PDF)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Autor / Guionista</label>
              <input
                type="text"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                placeholder="Autor"
                className="w-full rounded-xl bg-surface-850 border border-surface-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-accent-500"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Artista / Ilustrador</label>
              <input
                type="text"
                value={artist}
                onChange={(e) => setArtist(e.target.value)}
                placeholder="Artista"
                className="w-full rounded-xl bg-surface-850 border border-surface-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-accent-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs text-slate-300 mb-1">Géneros (separados por coma)</label>
              <input
                type="text"
                value={genresText}
                onChange={(e) => setGenresText(e.target.value)}
                placeholder="Acción, Fantasía, Seinen"
                className="w-full rounded-xl bg-surface-850 border border-surface-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-accent-500"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Estado</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as SeriesStatus)}
                className="w-full rounded-xl bg-surface-850 border border-surface-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-accent-500"
              >
                <option value="Ongoing">En curso</option>
                <option value="Completed">Completado</option>
                <option value="Hiatus">En pausa</option>
                <option value="Cancelled">Cancelado</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Idioma (ISO)</label>
            <input
              type="text"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              placeholder="es"
              className="w-28 rounded-xl bg-surface-850 border border-surface-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-accent-500"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Sinopsis</label>
            <textarea
              rows={3}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Descripción de la historia..."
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
              {saving ? 'Creando...' : 'Crear Serie'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
