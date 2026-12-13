export type LibraryType = 'manga' | 'comics' | 'books';

export type SeriesStatus = 'Ongoing' | 'Completed' | 'Hiatus' | 'Cancelled';

export interface ChapterPage {
  filename: string;
  originalName: string;
  size: number;
}

export type ChapterKind = 'images' | 'cbz' | 'epub' | 'pdf';

export interface ChapterMeta {
  id: string;
  number: string;
  volume: string;
  title: string;
  kind: ChapterKind;
  pages: ChapterPage[];
  archiveFile?: string;
  published: boolean;
  publishedFile?: string;
  publishedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SeriesMeta {
  id: string;
  title: string;
  library: LibraryType;
  author: string;
  artist: string;
  summary: string;
  genres: string[];
  status: SeriesStatus;
  language: string;
  coverFile?: string;
  chapters: ChapterMeta[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  lastPublishedAt?: string;
}

export interface SessionUser {
  username: string;
  roles: string[];
  kavitaToken: string;
}
