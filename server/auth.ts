import crypto from 'node:crypto';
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

/** Triggers a library scan in Kavita after publishing. Never throws; returns status info. */
export async function triggerKavitaScan(
  kavitaToken: string,
  libraryType: LibraryType,
): Promise<{ scanned: boolean; message: string }> {
  try {
    const libsRes = await fetch(`${KAVITA_URL}/api/Library/libraries`, {
      headers: { Authorization: `Bearer ${kavitaToken}` },
    });
    if (!libsRes.ok) {
      return { scanned: false, message: `Publicado en disco (escaneo automático HTTP ${libsRes.status})` };
    }
    const libraries = (await libsRes.json()) as KavitaLibrary[];
    const match = libraries.find(
      (lib) =>
        lib.folders?.some((f) => f.toLowerCase().includes(`/${libraryType}`)) ||
        lib.name.toLowerCase().includes(libraryType),
    );

    if (match) {
      const scanRes = await fetch(`${KAVITA_URL}/api/Library/scan?libraryId=${match.id}&force=false`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${kavitaToken}` },
      });
      if (scanRes.ok) {
        return { scanned: true, message: `Escaneo iniciado en biblioteca "${match.name}"` };
      }
    }

    const allRes = await fetch(`${KAVITA_URL}/api/Library/scan-all?force=false`, {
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
