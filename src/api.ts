import type { AuthUser, LibraryType, SeriesMeta, SeriesStatus } from './types';

async function jsonReq<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(init?.headers || {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Error ${res.status}`);
  }
  return data;
}

export const api = {
  me: () => jsonReq<AuthUser>('/api/auth/me'),
  login: (username: string, password: string) =>
    jsonReq<AuthUser>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  logout: () => jsonReq<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  listSeries: () => jsonReq<{ series: SeriesMeta[] }>('/api/series'),
  syncFromKavita: () =>
    jsonReq<{ imported: number; series: SeriesMeta[] }>('/api/series/sync', { method: 'POST' }),
  wipeAll: () =>
    jsonReq<{ ok: boolean; deletedInKavita: number; series: SeriesMeta[] }>('/api/admin/wipe-all', {
      method: 'POST',
    }),

  createSeries: (payload: {
    title: string;
    library: LibraryType;
    author?: string;
    artist?: string;
    summary?: string;
    genres?: string[];
    status?: SeriesStatus;
    language?: string;
  }) =>
    jsonReq<{ series: SeriesMeta }>('/api/series', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateSeries: (id: string, patch: Partial<SeriesMeta>) =>
    jsonReq<{ series: SeriesMeta }>(`/api/series/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteSeries: (id: string) =>
    jsonReq<{ ok: boolean }>(`/api/series/${id}`, { method: 'DELETE' }),

  uploadCover: (id: string, file: File) => {
    const fd = new FormData();
    fd.append('cover', file);
    return jsonReq<{ series: SeriesMeta; coverSynced?: boolean }>(`/api/series/${id}/cover`, {
      method: 'POST',
      body: fd,
    });
  },

  uploadChapter: (
    id: string,
    payload: { number: string; volume: string; title: string; files: File[] },
  ) => {
    const fd = new FormData();
    fd.append('number', payload.number);
    fd.append('volume', payload.volume);
    fd.append('title', payload.title);
    for (const f of payload.files) {
      fd.append('files', f);
    }
    return jsonReq<{ series: SeriesMeta }>(`/api/series/${id}/chapters`, {
      method: 'POST',
      body: fd,
    });
  },

  unpackChapter: (id: string, chapterId: string) =>
    jsonReq<{ series: SeriesMeta }>(`/api/series/${id}/chapters/${chapterId}/unpack`, {
      method: 'POST',
    }),

  addChapterPages: (id: string, chapterId: string, files: File[]) => {
    const fd = new FormData();
    for (const f of files) {
      fd.append('files', f);
    }
    return jsonReq<{ series: SeriesMeta }>(`/api/series/${id}/chapters/${chapterId}/pages`, {
      method: 'POST',
      body: fd,
    });
  },

  deleteChapterPage: (id: string, chapterId: string, filename: string) =>
    jsonReq<{ series: SeriesMeta }>(
      `/api/series/${id}/chapters/${chapterId}/pages/${encodeURIComponent(filename)}`,
      { method: 'DELETE' },
    ),

  reorderChapters: (id: string, orderedIds: string[]) =>
    jsonReq<{ series: SeriesMeta }>(`/api/series/${id}/chapters/reorder`, {
      method: 'PATCH',
      body: JSON.stringify({ orderedIds }),
    }),

  updateChapter: (
    id: string,
    chapterId: string,
    patch: { number?: string; volume?: string; title?: string; pageOrder?: string[] },
  ) =>
    jsonReq<{ series: SeriesMeta }>(`/api/series/${id}/chapters/${chapterId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteChapter: (id: string, chapterId: string) =>
    jsonReq<{ series: SeriesMeta }>(`/api/series/${id}/chapters/${chapterId}`, {
      method: 'DELETE',
    }),

  publish: (id: string, chapterId?: string) =>
    jsonReq<{
      series: SeriesMeta;
      publishedCount: number;
      targetDir: string;
      coverSynced: boolean;
      scan: { scanned: boolean; message: string };
    }>(`/api/series/${id}/publish`, {
      method: 'POST',
      body: JSON.stringify(chapterId ? { chapterId } : {}),
    }),
};
