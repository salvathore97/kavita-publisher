import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Image as ImageIcon,
  Layers,
  LogOut,
  Plus,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from './api';
import { ChapterUploadModal } from './components/ChapterUploadModal';
import { LoginView } from './components/LoginView';
import { PageOrderModal } from './components/PageOrderModal';
import { SeriesModal } from './components/SeriesModal';
import type { AuthUser, ChapterMeta, LibraryType, SeriesMeta, SeriesStatus } from './types';

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [seriesList, setSeriesList] = useState<SeriesMeta[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [libFilter, setLibFilter] = useState<'all' | LibraryType>('all');
  const [showNewSeries, setShowNewSeries] = useState(false);
  const [showUploadChapter, setShowUploadChapter] = useState(false);
  const [editingPagesChapter, setEditingPagesChapter] = useState<ChapterMeta | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [savingMeta, setSavingMeta] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Editable form state for active series
  const [formTitle, setFormTitle] = useState('');
  const [formLibrary, setFormLibrary] = useState<LibraryType>('manga');
  const [formAuthor, setFormAuthor] = useState('');
  const [formArtist, setFormArtist] = useState('');
  const [formGenres, setFormGenres] = useState('');
  const [formStatus, setFormStatus] = useState<SeriesStatus>('Ongoing');
  const [formLanguage, setFormLanguage] = useState('es');
  const [formSummary, setFormSummary] = useState('');

  const selected = useMemo(
    () => seriesList.find((s) => s.id === selectedId) || null,
    [seriesList, selectedId],
  );

  const filteredSeries = useMemo(
    () => (libFilter === 'all' ? seriesList : seriesList.filter((s) => s.library === libFilter)),
    [seriesList, libFilter],
  );

  function notify(type: 'ok' | 'err', text: string) {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4500);
  }

  async function loadSeries() {
    const res = await api.listSeries();
    setSeriesList(res.series);
    if (!selectedId && res.series.length > 0) {
      setSelectedId(res.series[0].id);
    }
  }

  useEffect(() => {
    api
      .me()
      .then((u) => {
        setUser(u);
        return loadSeries();
      })
      .catch(() => setUser(null))
      .finally(() => setCheckingAuth(false));
  }, []);

  useEffect(() => {
    if (!selected) return;
    setFormTitle(selected.title);
    setFormLibrary(selected.library);
    setFormAuthor(selected.author);
    setFormArtist(selected.artist);
    setFormGenres(selected.genres.join(', '));
    setFormStatus(selected.status);
    setFormLanguage(selected.language);
    setFormSummary(selected.summary);
  }, [selected]);

  function replaceSeries(updated: SeriesMeta) {
    setSeriesList((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
  }

  async function handleSaveMeta() {
    if (!selected) return;
    setSavingMeta(true);
    try {
      const res = await api.updateSeries(selected.id, {
        title: formTitle.trim(),
        library: formLibrary,
        author: formAuthor.trim(),
        artist: formArtist.trim(),
        genres: formGenres
          .split(',')
          .map((g) => g.trim())
          .filter(Boolean),
        status: formStatus,
        language: formLanguage.trim() || 'es',
        summary: formSummary.trim(),
      });
      replaceSeries(res.series);
      notify('ok', 'Metadatos guardados');
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Error al guardar');
    } finally {
      setSavingMeta(false);
    }
  }

  async function handleCoverChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !selected) return;
    try {
      const res = await api.uploadCover(selected.id, file);
      replaceSeries(res.series);
      notify('ok', 'Portada actualizada');
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Error al subir portada');
    }
  }

  async function handleMoveChapter(idx: number, dir: -1 | 1) {
    if (!selected) return;
    const next = [...selected.chapters];
    const target = idx + dir;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    const res = await api.reorderChapters(
      selected.id,
      next.map((c) => c.id),
    );
    replaceSeries(res.series);
  }

  async function handlePublish(chapterId?: string) {
    if (!selected) return;
    setPublishing(true);
    try {
      const res = await api.publish(selected.id, chapterId);
      replaceSeries(res.series);
      notify(
        'ok',
        `Publicado (${res.publishedCount} cap.). ${res.scan.message}`,
      );
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Error al publicar en Kavita');
    } finally {
      setPublishing(false);
    }
  }

  async function handleDeleteSeries() {
    if (!selected) return;
    if (!confirm(`¿Eliminar el borrador de "${selected.title}" del Publisher?`)) return;
    await api.deleteSeries(selected.id);
    const remaining = seriesList.filter((s) => s.id !== selected.id);
    setSeriesList(remaining);
    setSelectedId(remaining[0]?.id ?? null);
    notify('ok', 'Serie eliminada del Publisher');
  }

  if (checkingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface-950 text-slate-400 text-sm">
        Cargando Kavita Publisher...
      </div>
    );
  }

  if (!user) {
    return (
      <LoginView
        onSuccess={(u) => {
          setUser(u);
          void loadSeries();
        }}
      />
    );
  }

  const nextChapterNum = String((selected?.chapters.length || 0) + 1);

  return (
    <div className="min-h-screen bg-surface-950 text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="h-14 border-b border-surface-800 bg-surface-900/80 backdrop-blur px-4 sm:px-6 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <div className="h-8 w-8 rounded-lg bg-accent-500/15 border border-accent-500/30 flex items-center justify-center text-accent-500">
            <BookOpen className="h-4 w-4" />
          </div>
          <span className="font-semibold text-sm sm:text-base text-white">Kavita Publisher</span>
        </div>

        <div className="flex items-center gap-3">
          <a
            href="https://kavita.salvathore.lat"
            target="_blank"
            rel="noreferrer"
            className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-surface-700 px-3 py-1.5 text-xs text-slate-300 hover:text-white hover:border-surface-600"
          >
            Abrir Kavita
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <span className="text-xs text-slate-400">
            <strong className="text-slate-200">{user.username}</strong>
          </span>
          <button
            onClick={() => void api.logout().then(() => setUser(null))}
            title="Cerrar sesión"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-surface-800"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 rounded-xl border px-4 py-3 text-sm shadow-xl ${
            toast.type === 'ok'
              ? 'bg-emerald-950/90 border-emerald-500/40 text-emerald-200'
              : 'bg-red-950/90 border-red-500/40 text-red-200'
          }`}
        >
          {toast.text}
        </div>
      )}

      <div className="flex-1 flex flex-col md:flex-row min-h-0">
        {/* Sidebar: Series List */}
        <aside className="w-full md:w-80 border-b md:border-b-0 md:border-r border-surface-800 bg-surface-900/40 flex flex-col">
          <div className="p-4 border-b border-surface-800 space-y-3">
            <button
              onClick={() => setShowNewSeries(true)}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-accent-500 hover:bg-accent-600 text-surface-950 font-semibold py-2.5 text-sm transition-colors"
            >
              <Plus className="h-4 w-4" />
              Nueva Serie / Historia
            </button>

            <div className="flex gap-1 bg-surface-900 p-1 rounded-xl border border-surface-800 text-xs">
              {(['all', 'manga', 'comics', 'books'] as const).map((lib) => (
                <button
                  key={lib}
                  onClick={() => setLibFilter(lib)}
                  className={`flex-1 rounded-lg py-1.5 capitalize transition-colors ${
                    libFilter === lib
                      ? 'bg-surface-800 text-white font-medium'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {lib === 'all' ? 'Todas' : lib}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2 max-h-64 md:max-h-none">
            {filteredSeries.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-8">
                No hay series aún. Crea una nueva para empezar.
              </p>
            ) : (
              filteredSeries.map((s) => (
                <button
                  key={s.id}
                  onClick={() => setSelectedId(s.id)}
                  className={`w-full text-left flex items-center gap-3 rounded-xl p-2.5 border transition-colors ${
                    selectedId === s.id
                      ? 'bg-surface-800/90 border-accent-500/50'
                      : 'bg-surface-900/40 border-transparent hover:bg-surface-850'
                  }`}
                >
                  <div className="h-14 w-10 rounded-lg bg-surface-800 overflow-hidden shrink-0 flex items-center justify-center">
                    {s.coverFile ? (
                      <img
                        src={`/api/series/${s.id}/cover?t=${encodeURIComponent(s.updatedAt)}`}
                        alt={s.title}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <ImageIcon className="h-4 w-4 text-slate-600" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-white truncate">{s.title}</p>
                    <p className="text-xs text-slate-400 truncate">
                      {s.library.toUpperCase()} • {s.chapters.length} cap.
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>
        </aside>

        {/* Main Workspace */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-8">
          {!selected ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-16">
              <BookOpen className="h-12 w-12 text-slate-700 mb-3" />
              <h2 className="text-lg font-medium text-slate-300">Selecciona o crea una serie</h2>
              <p className="text-sm text-slate-500 max-w-md mt-1">
                Organiza portada, autor, sinopsis y capítulos por orden, y publícalos directo en Kavita sin usar SSH.
              </p>
            </div>
          ) : (
            <div className="max-w-5xl mx-auto space-y-6">
              {/* Top Action Header */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-bold text-white">{selected.title}</h1>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Biblioteca: <span className="uppercase text-accent-500 font-medium">{selected.library}</span>
                    {selected.lastPublishedAt &&
                      ` • Última publicación: ${new Date(selected.lastPublishedAt).toLocaleString()}`}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={handleDeleteSeries}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 px-3.5 py-2 text-xs font-medium text-red-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Eliminar
                  </button>
                  <button
                    onClick={() => void handlePublish()}
                    disabled={publishing || selected.chapters.length === 0}
                    className="inline-flex items-center gap-2 rounded-xl bg-accent-500 hover:bg-accent-600 disabled:opacity-50 px-5 py-2.5 text-sm font-semibold text-surface-950 transition-colors"
                  >
                    <Send className="h-4 w-4" />
                    {publishing ? 'Publicando en Kavita...' : 'Publicar todo en Kavita'}
                  </button>
                </div>
              </div>

              {/* Cover + Metadata Card */}
              <section className="rounded-2xl border border-surface-800 bg-surface-900/60 p-5 grid grid-cols-1 lg:grid-cols-4 gap-6">
                <div className="flex flex-col items-center">
                  <div className="w-44 aspect-[3/4] rounded-xl border border-surface-700 bg-surface-850 overflow-hidden flex items-center justify-center mb-3">
                    {selected.coverFile ? (
                      <img
                        src={`/api/series/${selected.id}/cover?t=${encodeURIComponent(selected.updatedAt)}`}
                        alt={selected.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="text-center p-4 text-slate-500">
                        <ImageIcon className="h-8 w-8 mx-auto mb-1" />
                        <span className="text-xs">Sin portada</span>
                      </div>
                    )}
                  </div>
                  <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-surface-700 hover:border-accent-500 px-3.5 py-2 text-xs text-slate-200">
                    <Upload className="h-3.5 w-3.5" />
                    Elegir Cover
                    <input type="file" accept="image/*" onChange={handleCoverChange} className="hidden" />
                  </label>
                </div>

                <div className="lg:col-span-3 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs text-slate-400 mb-1">Título</label>
                      <input
                        type="text"
                        value={formTitle}
                        onChange={(e) => setFormTitle(e.target.value)}
                        className="w-full rounded-xl bg-surface-850 border border-surface-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-accent-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Biblioteca Kavita</label>
                      <select
                        value={formLibrary}
                        onChange={(e) => setFormLibrary(e.target.value as LibraryType)}
                        className="w-full rounded-xl bg-surface-850 border border-surface-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-accent-500"
                      >
                        <option value="manga">Manga</option>
                        <option value="comics">Comics</option>
                        <option value="books">Books</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Autor</label>
                      <input
                        type="text"
                        value={formAuthor}
                        onChange={(e) => setFormAuthor(e.target.value)}
                        className="w-full rounded-xl bg-surface-850 border border-surface-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-accent-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Artista</label>
                      <input
                        type="text"
                        value={formArtist}
                        onChange={(e) => setFormArtist(e.target.value)}
                        className="w-full rounded-xl bg-surface-850 border border-surface-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-accent-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Géneros</label>
                      <input
                        type="text"
                        value={formGenres}
                        onChange={(e) => setFormGenres(e.target.value)}
                        placeholder="Acción, Fantasía"
                        className="w-full rounded-xl bg-surface-850 border border-surface-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-accent-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Estado</label>
                      <select
                        value={formStatus}
                        onChange={(e) => setFormStatus(e.target.value as SeriesStatus)}
                        className="w-full rounded-xl bg-surface-850 border border-surface-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-accent-500"
                      >
                        <option value="Ongoing">En curso</option>
                        <option value="Completed">Completado</option>
                        <option value="Hiatus">En pausa</option>
                        <option value="Cancelled">Cancelado</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Idioma</label>
                      <input
                        type="text"
                        value={formLanguage}
                        onChange={(e) => setFormLanguage(e.target.value)}
                        className="w-full rounded-xl bg-surface-850 border border-surface-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-accent-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Sinopsis</label>
                    <textarea
                      rows={3}
                      value={formSummary}
                      onChange={(e) => setFormSummary(e.target.value)}
                      className="w-full rounded-xl bg-surface-850 border border-surface-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-accent-500"
                    />
                  </div>

                  <div className="flex justify-end">
                    <button
                      onClick={() => void handleSaveMeta()}
                      disabled={savingMeta}
                      className="rounded-xl bg-surface-800 hover:bg-surface-700 border border-surface-600 px-4 py-2 text-xs font-medium text-white"
                    >
                      {savingMeta ? 'Guardando...' : 'Guardar Metadatos'}
                    </button>
                  </div>
                </div>
              </section>

              {/* Chapters Section */}
              <section className="rounded-2xl border border-surface-800 bg-surface-900/60 p-5">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h2 className="text-base font-semibold text-white">Capítulos ({selected.chapters.length})</h2>
                    <p className="text-xs text-slate-400">
                      Sube imágenes en lote, .cbz, .zip, .epub o .pdf y ordénalos antes de enviar a Kavita
                    </p>
                  </div>
                  <button
                    onClick={() => setShowUploadChapter(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-accent-500/15 hover:bg-accent-500/25 border border-accent-500/40 px-3.5 py-2 text-xs font-semibold text-accent-500"
                  >
                    <Plus className="h-4 w-4" />
                    Subir Capítulo
                  </button>
                </div>

                {selected.chapters.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-surface-700 py-10 text-center text-xs text-slate-500">
                    Aún no has subido capítulos para esta serie.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {selected.chapters.map((ch, idx) => (
                      <div
                        key={ch.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-surface-800 bg-surface-850/80 px-4 py-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="flex flex-col">
                            <button
                              onClick={() => void handleMoveChapter(idx, -1)}
                              disabled={idx === 0}
                              className="text-slate-400 hover:text-white disabled:opacity-25"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              onClick={() => void handleMoveChapter(idx, 1)}
                              disabled={idx === selected.chapters.length - 1}
                              className="text-slate-400 hover:text-white disabled:opacity-25"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-semibold text-white">
                                Cap. {ch.number}
                                {ch.volume ? ` (Vol. ${ch.volume})` : ''}
                                {ch.title ? ` — ${ch.title}` : ''}
                              </span>
                              <span className="rounded-md bg-surface-800 px-2 py-0.5 text-[10px] uppercase text-slate-300 border border-surface-700">
                                {ch.kind === 'images' ? `${ch.pages.length} págs → CBZ` : ch.kind}
                              </span>
                              {ch.published ? (
                                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-300 border border-emerald-500/30">
                                  <CheckCircle2 className="h-3 w-3" />
                                  En Kavita
                                </span>
                              ) : (
                                <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-300 border border-amber-500/30">
                                  Pendiente
                                </span>
                              )}
                            </div>
                            {ch.publishedFile && (
                              <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                {ch.publishedFile}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          {ch.kind === 'images' && (
                            <button
                              onClick={() => setEditingPagesChapter(ch)}
                              className="inline-flex items-center gap-1 rounded-lg border border-surface-700 hover:border-surface-500 px-2.5 py-1.5 text-xs text-slate-300"
                            >
                              <Layers className="h-3.5 w-3.5" />
                              Páginas
                            </button>
                          )}
                          <button
                            onClick={() => void handlePublish(ch.id)}
                            disabled={publishing}
                            className="inline-flex items-center gap-1 rounded-lg bg-surface-800 hover:bg-surface-700 border border-surface-600 px-2.5 py-1.5 text-xs text-white"
                          >
                            <Send className="h-3 w-3" />
                            Enviar
                          </button>
                          <button
                            onClick={() => {
                              if (confirm(`¿Eliminar Cap. ${ch.number}?`)) {
                                void api.deleteChapter(selected.id, ch.id).then((r) => {
                                  replaceSeries(r.series);
                                  notify('ok', 'Capítulo eliminado');
                                });
                              }
                            }}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-surface-800"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </main>
      </div>

      {showNewSeries && (
        <SeriesModal
          onClose={() => setShowNewSeries(false)}
          onCreate={async (payload) => {
            const res = await api.createSeries(payload);
            setSeriesList((prev) => [res.series, ...prev]);
            setSelectedId(res.series.id);
            notify('ok', 'Serie creada');
          }}
        />
      )}

      {showUploadChapter && selected && (
        <ChapterUploadModal
          nextChapterNumber={nextChapterNum}
          onClose={() => setShowUploadChapter(false)}
          onUpload={async (payload) => {
            const res = await api.uploadChapter(selected.id, payload);
            replaceSeries(res.series);
            notify('ok', `Capítulo ${payload.number} guardado`);
          }}
        />
      )}

      {editingPagesChapter && selected && (
        <PageOrderModal
          seriesId={selected.id}
          chapter={editingPagesChapter}
          onClose={() => setEditingPagesChapter(null)}
          onSaveOrder={async (chapterId, pageOrder) => {
            const res = await api.updateChapter(selected.id, chapterId, { pageOrder });
            replaceSeries(res.series);
            notify('ok', 'Orden de páginas actualizado (pulsa Enviar para republicar)');
          }}
        />
      )}
    </div>
  );
}
