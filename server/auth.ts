import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import type { LibraryType, SessionUser } from './types.js';

export const KAVITA_URL = (process.env.KAVITA_URL || 'https://kavita.salvathore.lat').replace(/\/+$/, '');
const JWT_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
export const COOKIE_NAME = 'kp_session';

export interface AuthenticatedRequest extends Request {
  user?: SessionUser;
}

interface KavitaLoginResponse {
  username?: string;
  token?: string;
  apiKey?: string;
  roles?: string[];
}

export interface KavitaSeriesSummary {
  id: number;
  name: string;
  originalName?: string;
  libraryId: number;
  folderPath?: string;
}

/** Authenticates against Kavita's /api/Account/login endpoint. */
export async function loginWithKavita(username: string, password: string): Promise<SessionUser> {
  const res = await fetch(`${KAVITA_URL}/api/Account/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(
      res.status === 401
        ? 'Usuario o contraseña incorrectos en Kavita'
        : `Error de Kavita (${res.status}): ${text || res.statusText}`,
    );
  }

  const data = (await res.json()) as KavitaLoginResponse;
  if (!data.username || !data.token) {
    throw new Error('Respuesta inválida de Kavita al iniciar sesión');
  }

  return {
    username: data.username,
    roles: Array.isArray(data.roles) ? data.roles : [],
    kavitaToken: data.token,
  };
}

export function signSessionCookie(user: SessionUser): string {
  return jwt.sign(user, JWT_SECRET, { expiresIn: '7d' });
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const raw = req.cookies?.[COOKIE_NAME] as string | undefined;
  if (!raw) {
    res.status(401).json({ error: 'No autenticado' });
    return;
  }
  try {
    req.user = jwt.verify(raw, JWT_SECRET) as SessionUser;
    next();
  } catch {
    res.status(401).json({ error: 'Sesión expirada, inicia sesión de nuevo' });
  }
}

interface KavitaLibrary {
  id: number;
  name: string;
  folders?: string[];
}

export async function listKavitaLibraries(kavitaToken: string): Promise<KavitaLibrary[]> {
  const res = await fetch(`${KAVITA_URL}/api/Library/libraries`, {
    headers: { Authorization: `Bearer ${kavitaToken}` },
  });
  if (!res.ok) return [];
  return (await res.json()) as KavitaLibrary[];
}

export async function listKavitaSeries(kavitaToken: string): Promise<KavitaSeriesSummary[]> {
  const res = await fetch(`${KAVITA_URL}/api/Series/all-v2?PageNumber=1&PageSize=200`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${kavitaToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      statements: [],
      combination: 0,
      limitTo: 0,
      sortOptions: { sortField: 1, isAscending: true },
    }),
  });
  if (res.ok) {
    const data = (await res.json()) as KavitaSeriesSummary[];
    if (Array.isArray(data)) return data;
  }
  return [];
}

async function searchKavitaSeries(
  kavitaToken: string,
  query: string,
): Promise<Array<{ seriesId: number; name: string; originalName?: string; libraryId: number }>> {
  const res = await fetch(
    `${KAVITA_URL}/api/Search/search?queryString=${encodeURIComponent(query)}`,
    { headers: { Authorization: `Bearer ${kavitaToken}` } },
  );
  if (!res.ok) return [];
  const data = (await res.json()) as {
    series?: Array<{ seriesId: number; name: string; originalName?: string; libraryId: number }>;
  };
  return Array.isArray(data.series) ? data.series : [];
}

export async function deleteKavitaSeries(kavitaToken: string, seriesId: number): Promise<boolean> {
  const res = await fetch(`${KAVITA_URL}/api/Series/${seriesId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${kavitaToken}` },
  });
  return res.ok;
}

export async function purgeAllKavitaSeries(kavitaToken: string): Promise<number> {
  const series = await listKavitaSeries(kavitaToken);
  let deleted = 0;
  for (const s of series) {
    if (await deleteKavitaSeries(kavitaToken, s.id)) {
      deleted++;
    }
  }
  await fetch(`${KAVITA_URL}/api/Library/scan-all?force=true`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${kavitaToken}` },
  }).catch(() => {});
  return deleted;
}

/** Triggers a library scan in Kavita after publishing. Never throws; returns status info. */
export async function triggerKavitaScan(
  kavitaToken: string,
  libraryType: LibraryType,
  force = true,
): Promise<{ scanned: boolean; message: string; libraryId?: number }> {
  try {
    const libraries = await listKavitaLibraries(kavitaToken);
    if (libraries.length === 0) {
      return { scanned: false, message: 'Publicado en disco (no se pudieron leer bibliotecas de Kavita)' };
    }
    const match = libraries.find(
      (lib) =>
        lib.folders?.some((f) => f.toLowerCase().includes(`/${libraryType}`)) ||
        lib.name.toLowerCase().includes(libraryType),
    );

    if (match) {
      const scanRes = await fetch(
        `${KAVITA_URL}/api/Library/scan?libraryId=${match.id}&force=${force ? 'true' : 'false'}`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${kavitaToken}` },
        },
      );
      if (scanRes.ok) {
        return {
          scanned: true,
          libraryId: match.id,
          message: `Escaneo iniciado en biblioteca "${match.name}"`,
        };
      }
    }

    const allRes = await fetch(`${KAVITA_URL}/api/Library/scan-all?force=${force ? 'true' : 'false'}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${kavitaToken}` },
    });
    return allRes.ok
      ? { scanned: true, message: 'Escaneo general iniciado en Kavita' }
      : { scanned: false, message: `Publicado en disco (Kavita scan HTTP ${allRes.status})` };
  } catch (err) {
    return {
      scanned: false,
      message: `Publicado en disco (no se pudo notificar a Kavita: ${err instanceof Error ? err.message : 'error'})`,
    };
  }
}

async function findKavitaSeriesId(
  kavitaToken: string,
  libraryId: number | undefined,
  seriesTitle: string,
): Promise<number | null> {
  const normalized = seriesTitle.trim().toLowerCase();
  const all = await listKavitaSeries(kavitaToken);
  const exact = all.find(
    (s) =>
      (libraryId === undefined || s.libraryId === libraryId) &&
      (s.name.trim().toLowerCase() === normalized ||
        s.originalName?.trim().toLowerCase() === normalized),
  );
  if (exact) return exact.id;

  const searched = await searchKavitaSeries(kavitaToken, seriesTitle);
  const sMatch = searched.find(
    (s) =>
      (libraryId === undefined || s.libraryId === libraryId) &&
      (s.name.trim().toLowerCase() === normalized ||
        s.originalName?.trim().toLowerCase() === normalized),
  );
  return sMatch ? sMatch.seriesId : null;
}

/** Uploads the cover via Kavita's 2-step upload API (upload-by-file -> upload/series) and locks it. */
export async function syncCoverToKavita(
  kavitaToken: string,
  libraryId: number | undefined,
  seriesTitle: string,
  coverFilePath: string,
): Promise<boolean> {
  try {
    const buf = await fs.readFile(coverFilePath);
    const ext = path.extname(coverFilePath).toLowerCase() || '.jpg';
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';

    let seriesId: number | null = null;
    for (let attempt = 0; attempt < 8; attempt++) {
      seriesId = await findKavitaSeriesId(kavitaToken, libraryId, seriesTitle);
      if (seriesId !== null) break;
      await new Promise((r) => setTimeout(r, 1500));
    }
    if (seriesId === null) return false;

    const form = new FormData();
    form.append('file', new Blob([buf], { type: mime }), `cover${ext}`);

    const uploadRes = await fetch(`${KAVITA_URL}/api/upload/upload-by-file`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${kavitaToken}` },
      body: form,
    });
    if (!uploadRes.ok) return false;

    const rawBody = await uploadRes.text();
    let fileName = rawBody.trim().replace(/^"|"$/g, '');
    try {
      const parsed = JSON.parse(rawBody) as { fileName?: string; filename?: string };
      if (typeof parsed === 'string') fileName = parsed;
      else if (parsed.fileName) fileName = parsed.fileName;
      else if (parsed.filename) fileName = parsed.filename;
    } catch {
      // Plain text response already handled above
    }
    if (!fileName) return false;

    const applyRes = await fetch(`${KAVITA_URL}/api/upload/series`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${kavitaToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        id: seriesId,
        fileName,
        lockCover: true,
      }),
    });
    return applyRes.ok;
  } catch {
    return false;
  }
}
