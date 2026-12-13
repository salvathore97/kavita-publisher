import { useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, FileArchive, GripVertical, ImagePlus, Trash2, X } from 'lucide-react';

interface ChapterUploadModalProps {
  nextChapterNumber: string;
  onClose: () => void;
  onUpload: (payload: {
    number: string;
    volume: string;
    title: string;
    files: File[];
  }) => Promise<void>;
}

function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

export function ChapterUploadModal({ nextChapterNumber, onClose, onUpload }: ChapterUploadModalProps) {
  const [number, setNumber] = useState(nextChapterNumber);
  const [volume, setVolume] = useState('1');
  const [title, setTitle] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  const isSingleArchive =
    files.length === 1 && /\.(zip|cbz|epub|pdf)$/i.test(files[0].name);

  function addFiles(incoming: FileList | null) {
    if (!incoming || incoming.length === 0) return;
    const arr = Array.from(incoming);
    const hasArchive = arr.some((f) => /\.(zip|cbz|epub|pdf)$/i.test(f.name));
    if (hasArchive) {
      const archive = arr.find((f) => /\.(zip|cbz|epub|pdf)$/i.test(f.name));
      if (archive) setFiles([archive]);
      return;
    }
    const imgs = arr.filter((f) => /\.(jpe?g|png|webp|gif|avif)$/i.test(f.name));
    setFiles((prev) => {
      const base = prev.length === 1 && /\.(zip|cbz|epub|pdf)$/i.test(prev[0].name) ? [] : prev;
      return [...base, ...imgs].sort((a, b) => naturalCompare(a.name, b.name));
    });
  }

  function handleDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    addFiles(e.dataTransfer.files);
  }

  function moveFile(idx: number, dir: -1 | 1) {
    const next = [...files];
    const target = idx + dir;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    setFiles(next);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (files.length === 0) {
      setError('Selecciona imágenes o un archivo (.cbz, .zip, .epub, .pdf)');
      return;
    }
    setError('');
    setUploading(true);
    try {
      await onUpload({ number: number.trim(), volume: volume.trim(), title: title.trim(), files });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al subir capítulo');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-2xl border border-surface-700 bg-surface-900 p-6 shadow-2xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-white">Subir Capítulo</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 overflow-y-auto pr-1">
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Capítulo Nº *</label>
              <input
                type="text"
                required
                value={number}
                onChange={(e) => setNumber(e.target.value)}
                placeholder="1"
                className="w-full rounded-xl bg-surface-850 border border-surface-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-accent-500"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Volumen / Tomo</label>
              <input
                type="text"
                value={volume}
                onChange={(e) => setVolume(e.target.value)}
                placeholder="1"
                className="w-full rounded-xl bg-surface-850 border border-surface-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-accent-500"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Título (opcional)</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="El comienzo"
                className="w-full rounded-xl bg-surface-850 border border-surface-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-accent-500"
              />
            </div>
          </div>

          <label
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
            className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-surface-700 hover:border-accent-500/70 bg-surface-850/60 p-6 cursor-pointer transition-colors text-center"
          >
            <ImagePlus className="h-8 w-8 text-accent-500 mb-2" />
            <p className="text-sm font-medium text-slate-200">
              Arrastra imágenes en lote o un archivo (.cbz, .zip, .epub, .pdf)
            </p>
            <p className="text-xs text-slate-400 mt-1">
              Las imágenes se ordenan automáticamente y se empaquetan en .cbz con ComicInfo.xml
            </p>
            <input
              type="file"
              multiple
              accept="image/*,.cbz,.zip,.epub,.pdf"
              onChange={(e: ChangeEvent<HTMLInputElement>) => addFiles(e.target.files)}
              className="hidden"
            />
          </label>

          {files.length > 0 && (
            <div className="rounded-xl border border-surface-700 bg-surface-850 p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-slate-300">
                  {isSingleArchive
                    ? 'Archivo listo para publicar'
                    : `${files.length} páginas seleccionadas (puedes reordenar)`}
                </span>
                <button
                  type="button"
                  onClick={() => setFiles([])}
                  className="text-xs text-red-400 hover:text-red-300"
                >
                  Limpiar
                </button>
              </div>

              <div className="max-h-52 overflow-y-auto space-y-1.5">
                {files.map((f, idx) => (
                  <div
                    key={`${f.name}-${idx}`}
                    draggable={!isSingleArchive}
                    onDragStart={(e) => {
                      setDragIdx(idx);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', String(idx));
                    }}
                    onDragOver={(e) => {
                      if (isSingleArchive) return;
                      e.preventDefault();
                      if (overIdx !== idx) setOverIdx(idx);
                    }}
                    onDrop={(e) => {
                      if (isSingleArchive) return;
                      e.preventDefault();
                      const from = dragIdx ?? Number(e.dataTransfer.getData('text/plain'));
                      if (!Number.isNaN(from) && from !== idx) {
                        setFiles((prev) => {
                          const next = [...prev];
                          const [moved] = next.splice(from, 1);
                          next.splice(idx, 0, moved);
                          return next;
                        });
                      }
                      setDragIdx(null);
                      setOverIdx(null);
                    }}
                    onDragEnd={() => {
                      setDragIdx(null);
                      setOverIdx(null);
                    }}
                    className={`flex items-center justify-between rounded-lg bg-surface-900 px-3 py-1.5 text-xs ${
                      !isSingleArchive ? 'cursor-grab active:cursor-grabbing' : ''
                    } ${overIdx === idx && dragIdx !== idx ? 'ring-1 ring-accent-500' : ''}`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {isSingleArchive ? (
                        <FileArchive className="h-4 w-4 text-accent-500 shrink-0" />
                      ) : (
                        <>
                          <GripVertical className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                          <span className="text-slate-500 font-mono w-6 shrink-0">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                        </>
                      )}
                      <span className="truncate text-slate-200">{f.name}</span>
                      <span className="text-slate-500 shrink-0">
                        ({(f.size / 1024).toFixed(0)} KB)
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {!isSingleArchive && (
                        <>
                          <button
                            type="button"
                            onClick={() => moveFile(idx, -1)}
                            disabled={idx === 0}
                            className="p-1 text-slate-400 hover:text-white disabled:opacity-30"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveFile(idx, 1)}
                            disabled={idx === files.length - 1}
                            className="p-1 text-slate-400 hover:text-white disabled:opacity-30"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1 text-slate-400 hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-3.5 py-2 text-xs text-red-300">
              {error}
            </div>
          )}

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
              disabled={uploading}
              className="rounded-xl bg-accent-500 hover:bg-accent-600 disabled:opacity-50 px-5 py-2 text-sm font-semibold text-surface-950"
            >
              {uploading ? 'Subiendo...' : 'Guardar Capítulo'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
