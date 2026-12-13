import fs from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import archiver from 'archiver';
import AdmZip from 'adm-zip';
import type { ChapterKind, ChapterMeta, ChapterPage, LibraryType, SeriesMeta, SeriesStatus } from './types.js';

export const DATA_DIR = process.env.DATA_DIR || '/data';
const SERIES_ROOT = path.join(DATA_DIR, 'series');
const RESET_MARKER = path.join(DATA_DIR, '.reset_v2_done');
export const KAVITA_PURGE_MARKER = path.join(DATA_DIR, '.kavita_purge_pending');

const LIBRARY_DIRS: Record<LibraryType, string> = {
  manga: process.env.MANGA_DIR || '/manga',
  comics: process.env.COMICS_DIR || '/comics',
  books: process.env.BOOKS_DIR || '/books',
};

export async function ensureBaseDirs(): Promise<void> {
  await fs.mkdir(SERIES_ROOT, { recursive: true });
}

export async function wipeAllStorage(): Promise<void> {
  await ensureBaseDirs();
  for (const dir of [SERIES_ROOT, LIBRARY_DIRS.manga, LIBRARY_DIRS.comics, LIBRARY_DIRS.books]) {
    try {
      const entries = await fs.readdir(dir);
      for (const name of entries) {
        await fs.rm(path.join(dir, name), { recursive: true, force: true });
      }
    } catch {
      // Ignore if directory is unavailable
    }
  }
}

/** Runs once on v2 upgrade to wipe leftover duplicate Eidolon files from Kavita volumes. */
export async function runOneTimeResetIfNeeded(): Promise<void> {
  await ensureBaseDirs();
  try {
    await fs.access(RESET_MARKER);
    return;
  } catch {
    await wipeAllStorage();
    await fs.writeFile(RESET_MARKER, new Date().toISOString(), 'utf8');
    await fs.writeFile(KAVITA_PURGE_MARKER, '1', 'utf8');
  }
}

export async function getVolumeStats(): Promise<Record<LibraryType, { exists: boolean; entries: string[] }>> {
  const result = {} as Record<LibraryType, { exists: boolean; entries: string[] }>;
  for (const lib of ['manga', 'comics', 'books'] as LibraryType[]) {
    try {
      const items = await fs.readdir(LIBRARY_DIRS[lib]);
      result[lib] = { exists: true, entries: items.slice(0, 50) };
    } catch {
      result[lib] = { exists: false, entries: [] };
    }
  }
  return result;
}

export function sanitizeName(name: string): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'Sin_Titulo';
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

export function seriesDir(seriesId: string): string {
  const safeId = seriesId.replace(/[^a-zA-Z0-9_-]/g, '');
  return path.join(SERIES_ROOT, safeId);
}

export function chapterDir(seriesId: string, chapterId: string): string {
  const safeChId = chapterId.replace(/[^a-zA-Z0-9_-]/g, '');
  return path.join(seriesDir(seriesId), 'chapters', safeChId);
}

async function readSeriesMeta(seriesId: string): Promise<SeriesMeta | null> {
  try {
    const raw = await fs.readFile(path.join(seriesDir(seriesId), 'meta.json'), 'utf8');
    return JSON.parse(raw) as SeriesMeta;
  } catch {
    return null;
  }
}

async function writeSeriesMeta(meta: SeriesMeta): Promise<void> {
  const dir = seriesDir(meta.id);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8');
}

function extractXmlTag(xml: string, tag: string): string {
  const m = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i').exec(xml);
  if (!m) return '';
  return m[1]
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
}

async function collectFilesRecursive(dir: string, depth = 0): Promise<string[]> {
  if (depth > 3) return [];
  const out: string[] = [];
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      out.push(...(await collectFilesRecursive(full, depth + 1)));
    } else {
      out.push(full);
    }
  }
  return out;
}

/** Extracts image entries from a .cbz/.zip into cDir and returns ChapterPage[]. */
async function extractImagesFromArchive(archivePath: string, cDir: string): Promise<ChapterPage[]> {
  const zip = new AdmZip(archivePath);
  const imageEntries = zip
    .getEntries()
    .filter((e) => !e.isDirectory && /\.(jpe?g|png|webp|gif|avif)$/i.test(e.entryName))
    .sort((a, b) => naturalCompare(a.entryName, b.entryName));

  const pages: ChapterPage[] = [];
  for (let i = 0; i < imageEntries.length; i++) {
    const entry = imageEntries[i];
    const data = entry.getData();
    const ext = path.extname(entry.entryName).toLowerCase() || '.jpg';
    const storedName = `${String(i + 1).padStart(4, '0')}_${crypto.randomBytes(3).toString('hex')}${ext}`;
    await fs.writeFile(path.join(cDir, storedName), data);
    pages.push({
      filename: storedName,
      originalName: path.basename(entry.entryName),
      size: data.length,
    });
  }
  return pages;
}

/** Scans /manga, /comics, /books for existing Kavita series not yet tracked in Publisher and imports them. */
export async function syncExistingFromKavita(): Promise<number> {
  await ensureBaseDirs();
  const existing = await readAllSeriesOnly();
  const trackedKeys = new Set(existing.map((s) => `${s.library}:${sanitizeName(s.title).toLowerCase()}`));
  let imported = 0;

  for (const library of ['manga', 'comics', 'books'] as LibraryType[]) {
    const libRoot = LIBRARY_DIRS[library];
    let entries;
    try {
      entries = await fs.readdir(libRoot, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const folderName = entry.isDirectory() ? entry.name : path.basename(entry.name, path.extname(entry.name));
      if (trackedKeys.has(`${library}:${sanitizeName(folderName).toLowerCase()}`)) continue;

      const folderPath = path.join(libRoot, entry.name);
      let allFiles: string[] = [];
      if (entry.isDirectory()) {
        allFiles = (await collectFilesRecursive(folderPath)).sort(naturalCompare);
      } else if (/\.(cbz|zip|epub|pdf)$/i.test(entry.name)) {
        allFiles = [folderPath];
      } else {
        continue;
      }

      const chapterFiles = allFiles.filter((f) => /\.(cbz|zip|epub|pdf)$/i.test(f));
      const coverCandidate = allFiles.find((f) => /^cover\.(jpe?g|png|webp|avif)$/i.test(path.basename(f)));
      if (chapterFiles.length === 0 && !coverCandidate) continue;

      const id = crypto.randomUUID().slice(0, 12);
      const sDir = seriesDir(id);
      await fs.mkdir(sDir, { recursive: true });

      let title = folderName;
      let author = '';
      let artist = '';
      let summary = '';
      let genres: string[] = [];
      let language = 'es';
      let coverFile: string | undefined;

      if (coverCandidate) {
        const ext = path.extname(coverCandidate).toLowerCase() || '.jpg';
        coverFile = `cover${ext}`;
        await fs.copyFile(coverCandidate, path.join(sDir, coverFile));
      }

      const now = new Date().toISOString();
      const chapters: ChapterMeta[] = [];

      for (let i = 0; i < chapterFiles.length; i++) {
        const fullFilePath = chapterFiles[i];
        const fname = path.basename(fullFilePath);
        const relFile = entry.isDirectory() ? path.relative(folderPath, fullFilePath) : fname;
        const ext = path.extname(fname).toLowerCase();
        let kind: ChapterKind = ext === '.epub' ? 'epub' : ext === '.pdf' ? 'pdf' : 'cbz';
        const chId = crypto.randomUUID().slice(0, 10);
        const cDir = chapterDir(id, chId);
        await fs.mkdir(cDir, { recursive: true });

        let chNum = String(i + 1);
        let chVol = '';
        let chTitle = '';
        let pages: ChapterPage[] = [];
        let archiveFile: string | undefined;

        if (kind === 'cbz') {
          try {
            const zip = new AdmZip(fullFilePath);
            const xmlEntry = zip.getEntry('ComicInfo.xml');
            if (xmlEntry) {
              const xml = xmlEntry.getData().toString('utf8');
              if (i === 0) {
                title = extractXmlTag(xml, 'Series') || title;
                author = extractXmlTag(xml, 'Writer') || author;
                artist = extractXmlTag(xml, 'Penciller') || artist;
                summary = extractXmlTag(xml, 'Summary') || summary;
                const g = extractXmlTag(xml, 'Genre');
                if (g) genres = g.split(',').map((x) => x.trim()).filter(Boolean);
                language = extractXmlTag(xml, 'LanguageISO') || language;
              }
              chNum = extractXmlTag(xml, 'Number') || chNum;
              chVol = extractXmlTag(xml, 'Volume');
              chTitle = extractXmlTag(xml, 'Title');
            }
            pages = await extractImagesFromArchive(fullFilePath, cDir);
            if (pages.length > 0) {
              kind = 'images';
            } else {
              archiveFile = `source${ext}`;
              await fs.copyFile(fullFilePath, path.join(cDir, archiveFile));
            }
            if (!coverFile && pages.length > 0) {
              const imgExt = path.extname(pages[0].filename).toLowerCase() || '.jpg';
              coverFile = `cover${imgExt}`;
              await fs.copyFile(path.join(cDir, pages[0].filename), path.join(sDir, coverFile));
            }
          } catch {
            archiveFile = `source${ext}`;
            await fs.copyFile(fullFilePath, path.join(cDir, archiveFile));
          }
        } else {
          archiveFile = `source${ext}`;
          await fs.copyFile(fullFilePath, path.join(cDir, archiveFile));
        }

        const numFromFile = /(?:ch(?:apter)?\.?\s*|cap(?:ítulo|itulo)?\.?\s*|#)(\d+(?:\.\d+)?)/i.exec(fname);
        if (chNum === String(i + 1) && numFromFile) {
          chNum = numFromFile[1];
        }

        chapters.push({
          id: chId,
          number: chNum,
          volume: chVol,
          title: chTitle || path.basename(fname, ext),
          kind,
          pages,
          archiveFile,
          published: true,
          publishedFile: relFile,
          publishedAt: now,
          createdAt: now,
          updatedAt: now,
        });
      }

      const meta: SeriesMeta = {
        id,
        title,
        library,
        author,
        artist,
        summary,
        genres,
        status: 'Ongoing',
        language,
        coverFile,
        chapters,
        createdBy: 'kavita-sync',
        createdAt: now,
        updatedAt: now,
        lastPublishedAt: now,
      };
      await writeSeriesMeta(meta);
      trackedKeys.add(`${library}:${sanitizeName(title).toLowerCase()}`);
      imported++;
    }
  }

  return imported;
}

async function readAllSeriesOnly(): Promise<SeriesMeta[]> {
  await ensureBaseDirs();
  const entries = await fs.readdir(SERIES_ROOT, { withFileTypes: true });
  const list: SeriesMeta[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const meta = await readSeriesMeta(entry.name);
    if (meta) list.push(meta);
  }
  return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function listAllSeries(): Promise<SeriesMeta[]> {
  return readAllSeriesOnly();
}

export async function getSeries(seriesId: string): Promise<SeriesMeta | null> {
  return readSeriesMeta(seriesId);
}

export async function createSeries(input: {
  title: string;
  library: LibraryType;
  author?: string;
  artist?: string;
  summary?: string;
  genres?: string[];
  status?: SeriesStatus;
  language?: string;
  createdBy: string;
}): Promise<SeriesMeta> {
  const now = new Date().toISOString();
  const meta: SeriesMeta = {
    id: crypto.randomUUID().slice(0, 12),
    title: input.title.trim(),
    library: input.library,
    author: (input.author || '').trim(),
    artist: (input.artist || '').trim(),
    summary: (input.summary || '').trim(),
    genres: Array.isArray(input.genres) ? input.genres.map((g) => g.trim()).filter(Boolean) : [],
    status: input.status || 'Ongoing',
    language: (input.language || 'es').trim(),
    chapters: [],
    createdBy: input.createdBy,
    createdAt: now,
    updatedAt: now,
  };
  await writeSeriesMeta(meta);
  return meta;
}

export async function updateSeries(
  seriesId: string,
  patch: Partial<Pick<SeriesMeta, 'title' | 'library' | 'author' | 'artist' | 'summary' | 'genres' | 'status' | 'language'>>,
): Promise<SeriesMeta | null> {
  const meta = await readSeriesMeta(seriesId);
  if (!meta) return null;
  if (patch.title !== undefined) meta.title = patch.title.trim();
  if (patch.library !== undefined) meta.library = patch.library;
  if (patch.author !== undefined) meta.author = patch.author.trim();
  if (patch.artist !== undefined) meta.artist = patch.artist.trim();
  if (patch.summary !== undefined) meta.summary = patch.summary.trim();
  if (patch.genres !== undefined) meta.genres = patch.genres.map((g) => g.trim()).filter(Boolean);
  if (patch.status !== undefined) meta.status = patch.status;
  if (patch.language !== undefined) meta.language = patch.language.trim();
  meta.updatedAt = new Date().toISOString();
  await writeSeriesMeta(meta);
  return meta;
}

export async function deleteSeries(seriesId: string): Promise<boolean> {
  const meta = await readSeriesMeta(seriesId);
  if (!meta) return false;
  await fs.rm(seriesDir(seriesId), { recursive: true, force: true });
  const targetDir = path.join(LIBRARY_DIRS[meta.library], sanitizeName(meta.title));
  await fs.rm(targetDir, { recursive: true, force: true }).catch(() => {});
  return true;
}

export async function saveSeriesCover(seriesId: string, tempFilePath: string, originalName: string): Promise<SeriesMeta | null> {
  const meta = await readSeriesMeta(seriesId);
  if (!meta) return null;
  const ext = path.extname(originalName).toLowerCase() || '.jpg';
  const coverFilename = `cover${ext}`;
  const dest = path.join(seriesDir(seriesId), coverFilename);
  if (meta.coverFile && meta.coverFile !== coverFilename) {
    await fs.rm(path.join(seriesDir(seriesId), meta.coverFile), { force: true });
  }
  await fs.copyFile(tempFilePath, dest);
  await fs.rm(tempFilePath, { force: true });
  meta.coverFile = coverFilename;
  meta.updatedAt = new Date().toISOString();
  await writeSeriesMeta(meta);

  if (meta.lastPublishedAt) {
    const targetDir = path.join(LIBRARY_DIRS[meta.library], sanitizeName(meta.title));
    try {
      await fs.mkdir(targetDir, { recursive: true });
      for (const existingFile of await fs.readdir(targetDir)) {
        if (/^cover\./i.test(existingFile)) {
          await fs.rm(path.join(targetDir, existingFile), { force: true });
        }
      }
      await fs.copyFile(dest, path.join(targetDir, coverFilename));
    } catch {
      // Ignore if target folder not yet created
    }
  }
  return meta;
}

export async function addChapter(
  seriesId: string,
  input: {
    number: string;
    volume?: string;
    title?: string;
    kind: ChapterKind;
    files: Array<{ path: string; originalname: string; size: number }>;
  },
): Promise<SeriesMeta | null> {
  const meta = await readSeriesMeta(seriesId);
  if (!meta) return null;

  const chapterId = crypto.randomUUID().slice(0, 10);
  const cDir = chapterDir(seriesId, chapterId);
  await fs.mkdir(cDir, { recursive: true });

  const now = new Date().toISOString();
  let finalKind: ChapterKind = input.kind;
  let pages: ChapterPage[] = [];
  let archiveFile: string | undefined;

  if (input.kind === 'images') {
    const sorted = [...input.files].sort((a, b) => naturalCompare(a.originalname, b.originalname));
    for (let i = 0; i < sorted.length; i++) {
      const f = sorted[i];
      const ext = path.extname(f.originalname).toLowerCase() || '.jpg';
      const storedName = `${String(i + 1).padStart(4, '0')}_${crypto.randomBytes(3).toString('hex')}${ext}`;
      await fs.copyFile(f.path, path.join(cDir, storedName));
      await fs.rm(f.path, { force: true });
      pages.push({
        filename: storedName,
        originalName: f.originalname,
        size: f.size,
      });
    }
  } else if (input.kind === 'cbz') {
    // Automatically unpack .cbz / .zip into editable pages
    const f = input.files[0];
    try {
      pages = await extractImagesFromArchive(f.path, cDir);
      if (pages.length > 0) {
        finalKind = 'images';
        await fs.rm(f.path, { force: true });
      } else {
        archiveFile = 'source.cbz';
        await fs.copyFile(f.path, path.join(cDir, archiveFile));
        await fs.rm(f.path, { force: true });
      }
    } catch {
      archiveFile = 'source.cbz';
      await fs.copyFile(f.path, path.join(cDir, archiveFile));
      await fs.rm(f.path, { force: true });
    }
  } else {
    const f = input.files[0];
    const ext = path.extname(f.originalname).toLowerCase() || `.${input.kind}`;
    archiveFile = `source${ext}`;
    await fs.copyFile(f.path, path.join(cDir, archiveFile));
    await fs.rm(f.path, { force: true });
  }

  const chapter: ChapterMeta = {
    id: chapterId,
    number: input.number.trim(),
    volume: (input.volume || '').trim(),
    title: (input.title || '').trim(),
    kind: finalKind,
    pages,
    archiveFile,
    published: false,
    createdAt: now,
    updatedAt: now,
  };

  meta.chapters.push(chapter);
  meta.updatedAt = now;
  await writeSeriesMeta(meta);
  return meta;
}

/** Unpacks an existing .cbz chapter into editable pages if it was not unpacked yet. */
export async function unpackChapterArchive(seriesId: string, chapterId: string): Promise<SeriesMeta | null> {
  const meta = await readSeriesMeta(seriesId);
  if (!meta) return null;
  const ch = meta.chapters.find((c) => c.id === chapterId);
  if (!ch) return null;
  if (ch.kind === 'images' || ch.kind !== 'cbz' || !ch.archiveFile) return meta;

  const cDir = chapterDir(seriesId, chapterId);
  const srcPath = path.join(cDir, ch.archiveFile);
  const pages = await extractImagesFromArchive(srcPath, cDir);
  if (pages.length === 0) {
    throw new Error('El archivo .cbz no contiene imágenes editables');
  }
  await fs.rm(srcPath, { force: true });
  ch.kind = 'images';
  ch.archiveFile = undefined;
  ch.pages = pages;
  ch.published = false;
  ch.updatedAt = new Date().toISOString();
  meta.updatedAt = ch.updatedAt;
  await writeSeriesMeta(meta);
  return meta;
}

export async function appendChapterPages(
  seriesId: string,
  chapterId: string,
  files: Array<{ path: string; originalname: string; size: number }>,
): Promise<SeriesMeta | null> {
  const meta = await readSeriesMeta(seriesId);
  if (!meta) return null;
  const ch = meta.chapters.find((c) => c.id === chapterId);
  if (!ch || ch.kind !== 'images') return null;

  const cDir = chapterDir(seriesId, chapterId);
  await fs.mkdir(cDir, { recursive: true });
  const sorted = [...files].sort((a, b) => naturalCompare(a.originalname, b.originalname));
  const startIdx = ch.pages.length;

  for (let i = 0; i < sorted.length; i++) {
    const f = sorted[i];
    const ext = path.extname(f.originalname).toLowerCase() || '.jpg';
    const storedName = `${String(startIdx + i + 1).padStart(4, '0')}_${crypto.randomBytes(3).toString('hex')}${ext}`;
    await fs.copyFile(f.path, path.join(cDir, storedName));
    await fs.rm(f.path, { force: true });
    ch.pages.push({
      filename: storedName,
      originalName: f.originalname,
      size: f.size,
    });
  }

  ch.published = false;
  ch.updatedAt = new Date().toISOString();
  meta.updatedAt = ch.updatedAt;
  await writeSeriesMeta(meta);
  return meta;
}

export async function deleteChapterPage(seriesId: string, chapterId: string, filename: string): Promise<SeriesMeta | null> {
  const meta = await readSeriesMeta(seriesId);
  if (!meta) return null;
  const ch = meta.chapters.find((c) => c.id === chapterId);
  if (!ch || ch.kind !== 'images') return null;

  const safeName = path.basename(filename);
  ch.pages = ch.pages.filter((p) => p.filename !== safeName);
  await fs.rm(path.join(chapterDir(seriesId, chapterId), safeName), { force: true });
  ch.published = false;
  ch.updatedAt = new Date().toISOString();
  meta.updatedAt = ch.updatedAt;
  await writeSeriesMeta(meta);
  return meta;
}

export async function reorderChapters(seriesId: string, orderedIds: string[]): Promise<SeriesMeta | null> {
  const meta = await readSeriesMeta(seriesId);
  if (!meta) return null;
  const byId = new Map(meta.chapters.map((c) => [c.id, c]));
  const reordered: ChapterMeta[] = [];
  for (const id of orderedIds) {
    const ch = byId.get(id);
    if (ch) {
      reordered.push(ch);
      byId.delete(id);
    }
  }
  for (const remaining of byId.values()) {
    reordered.push(remaining);
  }
  meta.chapters = reordered;
  meta.updatedAt = new Date().toISOString();
  await writeSeriesMeta(meta);
  return meta;
}

export async function updateChapter(
  seriesId: string,
  chapterId: string,
  patch: { number?: string; volume?: string; title?: string; pageOrder?: string[] },
): Promise<SeriesMeta | null> {
  const meta = await readSeriesMeta(seriesId);
  if (!meta) return null;
  const ch = meta.chapters.find((c) => c.id === chapterId);
  if (!ch) return null;

  if (patch.number !== undefined) ch.number = patch.number.trim();
  if (patch.volume !== undefined) ch.volume = patch.volume.trim();
  if (patch.title !== undefined) ch.title = patch.title.trim();
  if (patch.pageOrder && ch.kind === 'images') {
    const byName = new Map(ch.pages.map((p) => [p.filename, p]));
    const nextPages: ChapterPage[] = [];
    for (const fn of patch.pageOrder) {
      const p = byName.get(fn);
      if (p) {
        nextPages.push(p);
        byName.delete(fn);
      }
    }
    for (const rem of byName.values()) nextPages.push(rem);
    ch.pages = nextPages;
  }

  ch.published = false;
  ch.updatedAt = new Date().toISOString();
  meta.updatedAt = ch.updatedAt;
  await writeSeriesMeta(meta);
  return meta;
}

export async function deleteChapter(seriesId: string, chapterId: string): Promise<SeriesMeta | null> {
  const meta = await readSeriesMeta(seriesId);
  if (!meta) return null;
  const idx = meta.chapters.findIndex((c) => c.id === chapterId);
  if (idx === -1) return null;
  const [removed] = meta.chapters.splice(idx, 1);
  await fs.rm(chapterDir(seriesId, chapterId), { recursive: true, force: true });

  if (removed.publishedFile) {
    const targetPath = path.join(LIBRARY_DIRS[meta.library], sanitizeName(meta.title), removed.publishedFile);
    await fs.rm(targetPath, { force: true });
  }

  meta.updatedAt = new Date().toISOString();
  await writeSeriesMeta(meta);
  return meta;
}

function buildComicInfoXml(series: SeriesMeta, chapter: ChapterMeta, pageCount?: number): string {
  const lines = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<ComicInfo xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">',
    `  <Series>${escapeXml(series.title)}</Series>`,
    chapter.title ? `  <Title>${escapeXml(chapter.title)}</Title>` : '',
    chapter.number ? `  <Number>${escapeXml(chapter.number)}</Number>` : '',
    chapter.volume ? `  <Volume>${escapeXml(chapter.volume)}</Volume>` : '',
    series.author ? `  <Writer>${escapeXml(series.author)}</Writer>` : '',
    series.artist ? `  <Penciller>${escapeXml(series.artist)}</Penciller>` : '',
    series.summary ? `  <Summary>${escapeXml(series.summary)}</Summary>` : '',
    series.genres.length > 0 ? `  <Genre>${escapeXml(series.genres.join(', '))}</Genre>` : '',
    series.language ? `  <LanguageISO>${escapeXml(series.language)}</LanguageISO>` : '',
    series.library === 'manga' ? '  <Manga>Yes</Manga>' : '',
    pageCount !== undefined ? `  <PageCount>${pageCount}</PageCount>` : '',
    '</ComicInfo>',
  ].filter(Boolean);
  return lines.join('\n');
}

function formatChapterFilename(seriesTitle: string, chapter: ChapterMeta, ext: string): string {
  const safeSeries = sanitizeName(seriesTitle);
  const numMatch = /^(\d+)(.*)$/.exec(chapter.number.trim());
  const paddedNum = numMatch
    ? `${numMatch[1].padStart(3, '0')}${numMatch[2]}`
    : sanitizeName(chapter.number || '1');
  const volPart = chapter.volume ? ` Vol.${sanitizeName(chapter.volume)}` : '';
  const titlePart = chapter.title ? ` - ${sanitizeName(chapter.title)}` : '';
  return `${safeSeries}${volPart} - Ch.${paddedNum}${titlePart}${ext}`;
}

async function createCbzFromImages(
  cDir: string,
  pages: ChapterPage[],
  comicInfoXml: string,
  destPath: string,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const output = createWriteStream(destPath);
    const archive = archiver('zip', { zlib: { level: 6 } });
    output.on('close', () => resolve());
    output.on('error', reject);
    archive.on('error', reject);
    archive.pipe(output);

    for (let i = 0; i < pages.length; i++) {
      const p = pages[i];
      const ext = path.extname(p.filename).toLowerCase() || '.jpg';
      const entryName = `${String(i + 1).padStart(4, '0')}${ext}`;
      archive.file(path.join(cDir, p.filename), { name: entryName });
    }
    archive.append(comicInfoXml, { name: 'ComicInfo.xml' });
    void archive.finalize();
  });
}

/** Packages and writes cover + all chapters (or a single chapter) into Kavita's library folder. */
export async function publishToKavita(
  seriesId: string,
  onlyChapterId?: string,
): Promise<{ series: SeriesMeta; publishedCount: number; targetDir: string; coverPath?: string }> {
  const meta = await readSeriesMeta(seriesId);
  if (!meta) throw new Error('Serie no encontrada');

  const libRoot = LIBRARY_DIRS[meta.library];
  const targetDir = path.join(libRoot, sanitizeName(meta.title));
  await fs.mkdir(targetDir, { recursive: true });

  // Remove old cover files in targetDir so only the latest cover.<ext> exists
  let coverPath: string | undefined;
  if (meta.coverFile) {
    for (const existingFile of await fs.readdir(targetDir)) {
      if (/^cover\./i.test(existingFile)) {
        await fs.rm(path.join(targetDir, existingFile), { force: true });
      }
    }
    const coverSrc = path.join(seriesDir(seriesId), meta.coverFile);
    const coverExt = path.extname(meta.coverFile).toLowerCase() || '.jpg';
    coverPath = path.join(targetDir, `cover${coverExt}`);
    await fs.copyFile(coverSrc, coverPath);
  }

  let publishedCount = 0;
  const targets = onlyChapterId
    ? meta.chapters.filter((c) => c.id === onlyChapterId)
    : meta.chapters;

  const expectedFiles = new Set<string>();
  if (coverPath) expectedFiles.add(path.basename(coverPath));

  for (const ch of targets) {
    const cDir = chapterDir(seriesId, ch.id);
    const ext = ch.kind === 'epub' ? '.epub' : ch.kind === 'pdf' ? '.pdf' : '.cbz';
    const outFilename = formatChapterFilename(meta.title, ch, ext);
    const outPath = path.join(targetDir, outFilename);
    expectedFiles.add(outFilename);

    if (ch.publishedFile && ch.publishedFile !== outFilename) {
      await fs.rm(path.join(targetDir, ch.publishedFile), { force: true });
    }

    if (ch.kind === 'images') {
      const xml = buildComicInfoXml(meta, ch, ch.pages.length);
      await createCbzFromImages(cDir, ch.pages, xml, outPath);
    } else if (ch.kind === 'cbz' && ch.archiveFile) {
      const srcArchive = path.join(cDir, ch.archiveFile);
      const zip = new AdmZip(srcArchive);
      const existingXml = zip.getEntry('ComicInfo.xml');
      if (existingXml) zip.deleteFile(existingXml);
      const imageEntries = zip
        .getEntries()
        .filter((e) => !e.isDirectory && /\.(jpe?g|png|webp|gif|avif)$/i.test(e.entryName));
      const xml = buildComicInfoXml(meta, ch, imageEntries.length || undefined);
      zip.addFile('ComicInfo.xml', Buffer.from(xml, 'utf8'));
      zip.writeZip(outPath);
    } else if ((ch.kind === 'epub' || ch.kind === 'pdf') && ch.archiveFile) {
      await fs.copyFile(path.join(cDir, ch.archiveFile), outPath);
    }

    ch.published = true;
    ch.publishedFile = outFilename;
    ch.publishedAt = new Date().toISOString();
    publishedCount++;
  }

  // On full series publish, purge any stale/orphan files in targetDir to guarantee zero duplicates
  if (!onlyChapterId) {
    for (const existing of await fs.readdir(targetDir)) {
      if (!expectedFiles.has(existing)) {
        await fs.rm(path.join(targetDir, existing), { recursive: true, force: true });
      }
    }
  }

  meta.lastPublishedAt = new Date().toISOString();
  meta.updatedAt = meta.lastPublishedAt;
  await writeSeriesMeta(meta);
  return { series: meta, publishedCount, targetDir, coverPath };
}
