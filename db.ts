import type { KnowledgeBaseFile } from './types';

const DB_NAME = 'MavericksAI-KB';
const STORE_NAME = 'knowledgeBase';
const DB_VERSION = 1;

interface KBStoreObject {
    agentId: string;
    files: KnowledgeBaseFile[];
}

const openDB = (): Promise<IDBDatabase> => {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
        request.onupgradeneeded = (event) => {
            const db = (event.target as IDBOpenDBRequest).result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME, { keyPath: 'agentId' });
            }
        };
    });
};

export const saveKnowledgeBase = async (agentId: string, files: KnowledgeBaseFile[]): Promise<void> => {
    const db = await openDB();
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    store.put({ agentId, files });
    return new Promise((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
    });
};

export const getKnowledgeBase = async (agentId: string): Promise<KnowledgeBaseFile[] | null> => {
    const db = await openDB();
    const transaction = db.transaction(STORE_NAME, 'readonly');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get(agentId);
    return new Promise((resolve, reject) => {
        request.onsuccess = () => {
            resolve(request.result ? (request.result as KBStoreObject).files : null);
        };
        request.onerror = () => reject(request.error);
    });
};

export const deleteKnowledgeBase = async (agentId: string): Promise<void> => {
    const db = await openDB();
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    store.delete(agentId);
    return new Promise((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
    });
};
