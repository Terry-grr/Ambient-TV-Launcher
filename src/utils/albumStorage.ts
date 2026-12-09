import { WallpaperItem } from '../types/launcher';
import {
  buildPolyHavenTonemappedUrl,
  cropEquirectangularTo1080p,
  isPolyHavenCropRef,
  makePolyHavenCropRef,
  parsePolyHavenCropSlug,
} from './equirectCrop';

const DB_NAME = 'ambient_tv_launcher_albums';
const STORE_NAME = 'local_photos';
const CROPS_STORE_NAME = 'panorama_crops';
const DB_VERSION = 2;

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/bmp',
  'image/heic',
  'image/heif',
]);

const activeBlobUrls = new Map<string, string>();
const activeCropBlobUrls = new Map<string, string>();
const activeCropPreviewUrls = new Map<string, string>();
const inFlightCropJobs = new Map<string, Promise<string | null>>();
const cropListeners = new Set<() => void>();

function notifyCropListeners(): void {
  for (const listener of cropListeners) {
    listener();
  }
}

export function subscribePolyHavenCrops(listener: () => void): () => void {
  cropListeners.add(listener);
  return () => {
    cropListeners.delete(listener);
  };
}

interface StoredPhotoRecord {
  id: string;
  title: string;
  creator: string;
  album?: string;
  blob: Blob;
  createdAt: number;
}

interface StoredCropRecord {
  slug: string;
  tonemappedUrl: string;
  blob: Blob;
  width: number;
  height: number;
  createdAt: number;
}

export interface LocalAlbumUploadMeta {
  title?: string;
  author?: string;
  album?: string;
}

export function sanitizeWallpaperText(raw?: string, maxLen = 80): string {
  if (typeof raw !== 'string') return '';
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (code >= 32 && code !== 127) {
      out += raw[i];
    } else if (code === 9 || code === 10 || code === 13) {
      out += ' ';
    }
  }
  const collapsed = out.replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';
  return collapsed.slice(0, maxLen).trim();
}

export function normalizeAlbumName(raw?: string): string {
  return sanitizeWallpaperText(raw, 48);
}

export function getAlbumPoolKey(album?: string): string | null {
  const normalized = normalizeAlbumName(album);
  return normalized ? normalized.toLowerCase() : null;
}

function registerBlobUrl(id: string, blob: Blob): string {
  const existing = activeBlobUrls.get(id);
  if (existing) {
    URL.revokeObjectURL(existing);
  }
  const url = URL.createObjectURL(blob);
  activeBlobUrls.set(id, url);
  return url;
}

function registerCropBlobUrl(slug: string, blob: Blob): string {
  const existing = activeCropBlobUrls.get(slug);
  if (existing) {
    URL.revokeObjectURL(existing);
  }
  const url = URL.createObjectURL(blob);
  activeCropBlobUrls.set(slug, url);
  return url;
}

function openAlbumDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(CROPS_STORE_NAME)) {
        db.createObjectStore(CROPS_STORE_NAME, { keyPath: 'slug' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function cleanFileName(name: string): string {
  return name
    .replace(/\.[^/.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'Local Album Photo';
}

export async function savePolyHavenCrop(
  slug: string,
  blob: Blob,
  previewDataUrl?: string,
  tonemappedUrl?: string
): Promise<string> {
  const cleanSlug = slug.trim().toLowerCase();
  const ref = makePolyHavenCropRef(cleanSlug);
  registerCropBlobUrl(cleanSlug, blob);
  if (previewDataUrl) {
    activeCropPreviewUrls.set(cleanSlug, previewDataUrl);
  }
  try {
    const db = await openAlbumDb();
    const tx = db.transaction(CROPS_STORE_NAME, 'readwrite');
    const store = tx.objectStore(CROPS_STORE_NAME);
    const rec: StoredCropRecord = {
      slug: cleanSlug,
      tonemappedUrl: tonemappedUrl || buildPolyHavenTonemappedUrl(cleanSlug),
      blob,
      width: 1920,
      height: 1080,
      createdAt: Date.now(),
    };
    store.put(rec);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Keep runtime blob URL even if IndexedDB storage quota is constrained
  }
  notifyCropListeners();
  return ref;
}

export async function hydratePolyHavenCrops(): Promise<void> {
  try {
    const db = await openAlbumDb();
    const tx = db.transaction(CROPS_STORE_NAME, 'readonly');
    const store = tx.objectStore(CROPS_STORE_NAME);
    const records: StoredCropRecord[] = await new Promise((resolve, reject) => {
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as StoredCropRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    let changed = false;
    for (const rec of records) {
      if (rec?.slug && rec?.blob && !activeCropBlobUrls.has(rec.slug)) {
        registerCropBlobUrl(rec.slug, rec.blob);
        changed = true;
      }
    }
    if (changed) {
      notifyCropListeners();
    }
  } catch {
    // Ignore IndexedDB unavailability
  }
}

export function getPolyHavenCropPreviewUrl(slug: string): string | null {
  const clean = slug.trim().toLowerCase();
  return activeCropPreviewUrls.get(clean) ?? activeCropBlobUrls.get(clean) ?? null;
}

export function getPolyHavenCropBlobUrl(slug: string): string | null {
  return activeCropBlobUrls.get(slug.trim().toLowerCase()) ?? null;
}

export function resolveWallpaperDisplayUrl(imageUrl?: string | null): string {
  if (!imageUrl) return '';
  if (!isPolyHavenCropRef(imageUrl)) return imageUrl;
  const slug = parsePolyHavenCropSlug(imageUrl);
  if (!slug) return '';
  return activeCropBlobUrls.get(slug.toLowerCase()) ?? '';
}

export async function ensurePolyHavenCropResolved(
  slug: string,
  tonemappedUrl?: string
): Promise<string | null> {
  const cleanSlug = slug.trim().toLowerCase();
  const ref = makePolyHavenCropRef(cleanSlug);
  if (activeCropBlobUrls.has(cleanSlug)) {
    return ref;
  }

  const existingJob = inFlightCropJobs.get(cleanSlug);
  if (existingJob) {
    return existingJob;
  }

  const job = (async (): Promise<string | null> => {
    try {
      const db = await openAlbumDb();
      const tx = db.transaction(CROPS_STORE_NAME, 'readonly');
      const store = tx.objectStore(CROPS_STORE_NAME);
      const cached = await new Promise<StoredCropRecord | undefined>((resolve, reject) => {
        const req = store.get(cleanSlug);
        req.onsuccess = () => resolve(req.result as StoredCropRecord | undefined);
        req.onerror = () => reject(req.error);
      });
      if (cached?.blob) {
        registerCropBlobUrl(cleanSlug, cached.blob);
        notifyCropListeners();
        return ref;
      }
    } catch {
      // Fall through to remote fetch + crop
    }

    const sourceUrl = tonemappedUrl || buildPolyHavenTonemappedUrl(cleanSlug);
    const result = await cropEquirectangularTo1080p(sourceUrl);
    if (!result) {
      return null;
    }
    return savePolyHavenCrop(cleanSlug, result.blob, result.previewDataUrl, sourceUrl);
  })().finally(() => {
    inFlightCropJobs.delete(cleanSlug);
  });

  inFlightCropJobs.set(cleanSlug, job);
  return job;
}

export async function deletePolyHavenCrop(slugOrRef: string): Promise<void> {
  const parsed = isPolyHavenCropRef(slugOrRef)
    ? parsePolyHavenCropSlug(slugOrRef)
    : slugOrRef.trim().toLowerCase();
  if (!parsed) return;
  const existing = activeCropBlobUrls.get(parsed);
  if (existing) {
    URL.revokeObjectURL(existing);
    activeCropBlobUrls.delete(parsed);
  }
  activeCropPreviewUrls.delete(parsed);
  notifyCropListeners();
  try {
    const db = await openAlbumDb();
    const tx = db.transaction(CROPS_STORE_NAME, 'readwrite');
    tx.objectStore(CROPS_STORE_NAME).delete(parsed);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore storage cleanup errors
  }
}

export async function saveLocalAlbumFiles(
  files: FileList | File[],
  meta?: LocalAlbumUploadMeta
): Promise<WallpaperItem[]> {
  const imageFiles = Array.from(files).filter((file) =>
    ALLOWED_IMAGE_MIME_TYPES.has(file.type.toLowerCase())
  );
  if (imageFiles.length === 0) return [];

  const db = await openAlbumDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  const store = tx.objectStore(STORE_NAME);
  const createdItems: WallpaperItem[] = [];

  const metaTitle = sanitizeWallpaperText(meta?.title, 80);
  const metaAuthor = sanitizeWallpaperText(meta?.author, 64);
  const metaAlbum = normalizeAlbumName(meta?.album);

  for (let idx = 0; idx < imageFiles.length; idx += 1) {
    const file = imageFiles[idx];
    const id = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const relativeFolder =
      'webkitRelativePath' in file &&
      typeof file.webkitRelativePath === 'string' &&
      file.webkitRelativePath.includes('/')
        ? sanitizeWallpaperText(file.webkitRelativePath.split('/')[0], 64) || 'Device Album'
        : 'Device Album';

    const title = metaTitle
      ? imageFiles.length === 1
        ? metaTitle
        : `${metaTitle} (${idx + 1})`
      : sanitizeWallpaperText(cleanFileName(file.name), 80) || 'Local Album Photo';
    const creator = metaAuthor || relativeFolder;
    const record: StoredPhotoRecord = {
      id,
      title,
      creator,
      ...(metaAlbum ? { album: metaAlbum } : {}),
      blob: file,
      createdAt: Date.now() + idx,
    };
    store.put(record);
    createdItems.push({
      id,
      title,
      creator,
      ...(metaAlbum ? { album: metaAlbum } : {}),
      sourceUrl: `local-album://${encodeURIComponent(relativeFolder)}/${encodeURIComponent(file.name)}`,
      imageUrl: registerBlobUrl(id, file),
      sourceType: 'local-album',
    });
  }

  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  return createdItems;
}

export async function loadLocalAlbumWallpapers(): Promise<WallpaperItem[]> {
  try {
    const db = await openAlbumDb();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const records: StoredPhotoRecord[] = await new Promise((resolve, reject) => {
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as StoredPhotoRecord[]) || []);
      req.onerror = () => reject(req.error);
    });

    records.sort((a, b) => a.createdAt - b.createdAt);
    return records.map((rec) => {
      const album = normalizeAlbumName(rec.album);
      return {
        id: rec.id,
        title: rec.title,
        creator: rec.creator,
        ...(album ? { album } : {}),
        sourceUrl: `local-album://${encodeURIComponent(rec.creator)}/${encodeURIComponent(rec.title)}`,
        imageUrl: registerBlobUrl(rec.id, rec.blob),
        sourceType: 'local-album' as const,
      };
    });
  } catch {
    return [];
  }
}

export async function removeLocalAlbumPhoto(id: string): Promise<void> {
  const existingUrl = activeBlobUrls.get(id);
  if (existingUrl) {
    URL.revokeObjectURL(existingUrl);
    activeBlobUrls.delete(id);
  }
  const db = await openAlbumDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  tx.objectStore(STORE_NAME).delete(id);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function updateLocalAlbumMetadata(
  id: string,
  title: string,
  creator: string,
  album?: string
): Promise<void> {
  const cleanTitle = sanitizeWallpaperText(title, 80) || 'Local Album Photo';
  const cleanCreator = sanitizeWallpaperText(creator, 64) || 'Device Album';
  const cleanAlbum = normalizeAlbumName(album);

  const db = await openAlbumDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  const store = tx.objectStore(STORE_NAME);
  const existing = await new Promise<StoredPhotoRecord | undefined>((resolve, reject) => {
    const req = store.get(id);
    req.onsuccess = () => resolve(req.result as StoredPhotoRecord | undefined);
    req.onerror = () => reject(req.error);
  });
  if (existing) {
    const updated: StoredPhotoRecord = {
      ...existing,
      title: cleanTitle,
      creator: cleanCreator,
    };
    if (cleanAlbum) {
      updated.album = cleanAlbum;
    } else {
      delete updated.album;
    }
    store.put(updated);
  }
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearLocalAlbumPhotos(): Promise<void> {
  for (const url of activeBlobUrls.values()) {
    URL.revokeObjectURL(url);
  }
  activeBlobUrls.clear();
  const db = await openAlbumDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  tx.objectStore(STORE_NAME).clear();
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
