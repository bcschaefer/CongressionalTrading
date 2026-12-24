export type DiscoveredFiling = {
  id: string;
  chamber: 'house' | 'senate';
  docId: string;
  kind: 'ptr' | 'annual';
  subtype: 'original' | 'amendment' | 'new_filer' | 'termination';
  title: string | null;
  coversYear: number | null;
  reportDate: string | null;
  amendmentNumber: number;
  filedOn: string | null;
  filerFirst: string;
  filerLast: string;
  filerSeat: string | null;
  format: 'electronic' | 'scanned';
  sourceUrl: string;
};
