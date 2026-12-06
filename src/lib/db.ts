import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { AssetRecord, NoteRecord } from '../types/note';

interface VimNoteDB extends DBSchema {
  notes: {
    key: string;
    value: NoteRecord;
  };
  assets: {
    key: string;
    value: AssetRecord;
  };
}

const DB_NAME = 'vimnote-workspace-v1';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<VimNoteDB>> | null = null;

function getDb(): Promise<IDBPDatabase<VimNoteDB>> {
  if (!dbPromise) {
    dbPromise = openDB<VimNoteDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('notes')) {
          db.createObjectStore('notes', { keyPath: 'path' });
        }
        if (!db.objectStoreNames.contains('assets')) {
          db.createObjectStore('assets', { keyPath: 'path' });
        }
      }
    });
  }
  return dbPromise;
}

export async function getAllNotes(): Promise<NoteRecord[]> {
  const db = await getDb();
  return db.getAll('notes');
}

export async function getNote(path: string): Promise<NoteRecord | undefined> {
  const db = await getDb();
  return db.get('notes', path);
}

export async function putNote(note: NoteRecord): Promise<void> {
  const db = await getDb();
  await db.put('notes', note);
}

export async function deleteNote(path: string): Promise<void> {
  const db = await getDb();
  await db.delete('notes', path);
}

export async function getAsset(path: string): Promise<AssetRecord | undefined> {
  const db = await getDb();
  return db.get('assets', path);
}

export async function putAsset(asset: AssetRecord): Promise<void> {
  const db = await getDb();
  await db.put('assets', asset);
}

export async function getAllAssets(): Promise<AssetRecord[]> {
  const db = await getDb();
  return db.getAll('assets');
}

export async function clearAllLocalData(): Promise<void> {
  const db = await getDb();
  await Promise.all([db.clear('notes'), db.clear('assets')]);
}
