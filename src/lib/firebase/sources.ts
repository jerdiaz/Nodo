import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from './server';
import type { EventSource } from '../../types/source';

function mapSource(doc: FirebaseFirestore.DocumentSnapshot): EventSource {
  const data = doc.data() ?? {};
  return {
    id: doc.id,
    name: data.name,
    type: data.type,
    url: data.url,
    trustLevel: data.trustLevel,
    isActive: data.isActive === true,
    lastSyncedAt: data.lastSyncedAt instanceof Timestamp ? data.lastSyncedAt.toDate() : undefined,
    notes: typeof data.notes === 'string' ? data.notes : undefined,
    maxDetailFetches: typeof data.maxDetailFetches === 'number' ? data.maxDetailFetches : undefined,
  };
}

export async function getSources(): Promise<EventSource[]> {
  const snapshot = await getAdminDb().collection('event_sources').get();
  return snapshot.docs.map(mapSource);
}

export async function getActiveSources(): Promise<EventSource[]> {
  return (await getSources()).filter((source) => source.isActive);
}

export async function upsertSource(source: EventSource): Promise<void> {
  const { id, lastSyncedAt, ...rest } = source;
  await getAdminDb().collection('event_sources').doc(id).set({
    ...rest, ...(lastSyncedAt ? { lastSyncedAt: Timestamp.fromDate(lastSyncedAt) } : {}),
  }, { merge: true });
}

export async function markSourceSynced(id: string, date: Date): Promise<void> {
  await getAdminDb().collection('event_sources').doc(id).update({ lastSyncedAt: Timestamp.fromDate(date) });
}
