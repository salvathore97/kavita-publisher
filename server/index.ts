import path from 'node:path';
import fs from 'node:fs/promises';
import express from 'express';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import {
  COOKIE_NAME,
  KAVITA_URL,
  loginWithKavita,
  requireAuth,
  setSessionCookie,
  signSessionCookie,
  triggerKavitaScan,
  type AuthenticatedRequest,
} from './auth.js';
import {
  addChapter,
  chapterDir,
  createSeries,
  DATA_DIR,
  deleteChapter,
  deleteSeries,
  ensureBaseDirs,
  getSeries,
  getVolumeStats,
  listAllSeries,
  publishToKavita,
  reorderChapters,
  saveSeriesCover,
  seriesDir,
  updateChapter,
  updateSeries,
} from './storage.js';
import type { ChapterKind, LibraryType, SeriesStatus } from './types.js';

const PORT = Number(process.env.PORT || 3000);
const UPLOAD_TMP = path.join(DATA_DIR, 'tmp');

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '10mb' }));
app.use(cookieParser());

const upload = multer({
  dest: UPLOAD_TMP,
  limits: {
    fileSize: 512 * 1024 * 1024, // 512 MB per file
    files: 500,
  },
});

app.get('/api/health', async (_req, res) => {
  const volumes = await getVolumeStats();
  let kavitaReachable = false;
  try {
    const r = await fetch(`${KAVITA_URL}/api/Server/server-info-slim`, { signal: AbortSignal.timeout(4000) });
    kavitaReachable = r.status > 0;
  } catch {
    kavitaReachable = false;
  }
  res.json({
    ok: true,
    kavitaUrl: KAVITA_URL,
    kavitaReachable,
    volumeCounts: {
      manga: volumes.manga.entries.length,
      comics: volumes.comics.entries.length,
      books: volumes.books.entries.length,
    },
  });
});

app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body as { username?: string; password?: string };
  if (!username?.trim() || !password) {
    res.status(400).json({ error: 'Usuario y contraseña requeridos' });
    return;
  }
  try {
    const user = await loginWithKavita(username.trim(), password);
    const token = signSessionCookie(user);
    setSessionCookie(res, token);
    res.json({ username: user.username, roles: user.roles });
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message : 'Error de autenticación' });
  }
});

app.post('/api/auth/logout', (_req, res) => {
  res.clearCookie(COOKIE_NAME, { path: '/' });
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ username: req.user?.username, roles: req.user?.roles ?? [] });
});

app.get('/api/series', requireAuth, async (_req, res) => {
  const series = await listAllSeries();
  res.json({ series });
});

app.post('/api/series', requireAuth, async (req: AuthenticatedRequest, res) => {
  const body = req.body as {
    title?: string;
    library?: LibraryType;
    author?: string;
    artist?: string;
    summary?: string;
    genres?: string[];
    status?: SeriesStatus;
    language?: string;
  };
  if (!body.title?.trim()) {
    res.status(400).json({ error: 'El título de la serie es obligatorio' });
    return;
  }
  const library: LibraryType = body.library && ['manga', 'comics', 'books'].includes(body.library) ? body.library : 'manga';
  const created = await createSeries({
    ...body,
    title: body.title,
    library,
    createdBy: req.user?.username || 'kavita',
  });
  res.status(201).json({ series: created });
});

app.get('/api/series/:id', requireAuth, async (req, res) => {
  const series = await getSeries(String(req.params.id));
  if (!series) {
    res.status(404).json({ error: 'Serie no encontrada' });
    return;
  }
  res.json({ series });
});

app.patch('/api/series/:id', requireAuth, async (req, res) => {
  const updated = await updateSeries(String(req.params.id), req.body);
  if (!updated) {
    res.status(404).json({ error: 'Serie no encontrada' });
    return;
  }
  res.json({ series: updated });
});

app.delete('/api/series/:id', requireAuth, async (req, res) => {
  const ok = await deleteSeries(String(req.params.id));
  if (!ok) {
    res.status(404).json({ error: 'Serie no encontrada' });
    return;
  }
  res.json({ ok: true });
});

app.post('/api/series/:id/cover', requireAuth, upload.single('cover'), async (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'Archivo de portada requerido' });
    return;
  }
  const updated = await saveSeriesCover(String(req.params.id), req.file.path, req.file.originalname);
  if (!updated) {
    await fs.rm(req.file.path, { force: true });
    res.status(404).json({ error: 'Serie no encontrada' });
    return;
  }
  res.json({ series: updated });
});

app.get('/api/series/:id/cover', requireAuth, async (req, res) => {
  const series = await getSeries(String(req.params.id));
  if (!series?.coverFile) {
    res.status(404).end();
    return;
  }
  res.sendFile(path.resolve(seriesDir(series.id), series.coverFile));
});

app.post('/api/series/:id/chapters', requireAuth, upload.array('files', 500), async (req, res) => {
  const files = (req.files as Express.Multer.File[]) || [];
  if (files.length === 0) {
    res.status(400).json({ error: 'Debes subir al menos una imagen o archivo' });
    return;
  }

  const { number, volume, title } = req.body as { number?: string; volume?: string; title?: string };
  if (!number?.trim()) {
    await Promise.all(files.map((f) => fs.rm(f.path, { force: true })));
    res.status(400).json({ error: 'El número de capítulo es obligatorio' });
    return;
  }

  let kind: ChapterKind = 'images';
  if (files.length === 1) {
    const ext = path.extname(files[0].originalname).toLowerCase();
    if (ext === '.cbz' || ext === '.zip') kind = 'cbz';
    else if (ext === '.epub') kind = 'epub';
    else if (ext === '.pdf') kind = 'pdf';
  }

  const updated = await addChapter(String(req.params.id), {
    number,
    volume,
    title,
    kind,
    files,
  });

  if (!updated) {
    await Promise.all(files.map((f) => fs.rm(f.path, { force: true })));
    res.status(404).json({ error: 'Serie no encontrada' });
    return;
  }
  res.status(201).json({ series: updated });
});

app.patch('/api/series/:id/chapters/reorder', requireAuth, async (req, res) => {
  const { orderedIds } = req.body as { orderedIds?: string[] };
  if (!Array.isArray(orderedIds)) {
    res.status(400).json({ error: 'orderedIds requerido' });
    return;
  }
  const updated = await reorderChapters(String(req.params.id), orderedIds);
  if (!updated) {
    res.status(404).json({ error: 'Serie no encontrada' });
    return;
  }
  res.json({ series: updated });
});

app.patch('/api/series/:id/chapters/:chapterId', requireAuth, async (req, res) => {
  const updated = await updateChapter(String(req.params.id), String(req.params.chapterId), req.body);
  if (!updated) {
    res.status(404).json({ error: 'Serie o capítulo no encontrado' });
    return;
  }
  res.json({ series: updated });
});

app.delete('/api/series/:id/chapters/:chapterId', requireAuth, async (req, res) => {
  const updated = await deleteChapter(String(req.params.id), String(req.params.chapterId));
  if (!updated) {
    res.status(404).json({ error: 'Serie o capítulo no encontrado' });
    return;
  }
  res.json({ series: updated });
});

app.get('/api/series/:id/chapters/:chapterId/pages/:filename', requireAuth, (req, res) => {
  const safeName = path.basename(String(req.params.filename));
  res.sendFile(path.resolve(chapterDir(String(req.params.id), String(req.params.chapterId)), safeName));
});

app.post('/api/series/:id/publish', requireAuth, async (req: AuthenticatedRequest, res) => {
  const { chapterId } = (req.body || {}) as { chapterId?: string };
  try {
    const result = await publishToKavita(String(req.params.id), chapterId);
    const scan = await triggerKavitaScan(req.user?.kavitaToken || '', result.series.library);
    res.json({ ...result, scan });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Error al publicar en Kavita' });
  }
});

// Serve built React frontend in production
const distDir = path.resolve(process.cwd(), 'dist');
app.use(express.static(distDir));
app.get('*', (_req, res) => {
  res.sendFile(path.join(distDir, 'index.html'));
});

await ensureBaseDirs();
await fs.mkdir(UPLOAD_TMP, { recursive: true });
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Kavita Publisher listening on :${PORT}`);
});
