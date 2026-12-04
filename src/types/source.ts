export interface EventSource {
  id: string;
  name: string;
  type: 'ical' | 'json_ld' | 'api';
  url: string;
  trustLevel: 'trusted' | 'review_required';
  lastSyncedAt?: Date;
  isActive: boolean;
  notes?: string;
  maxDetailFetches?: number;
}
