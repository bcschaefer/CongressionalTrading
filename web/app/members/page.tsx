import type { Metadata } from 'next';
import type { MemberSummary } from '@ct/api/contract';
import { MemberList } from '@/components/member-list';
import { api } from '@/lib/api';

export const metadata: Metadata = { title: 'Members' };

export default async function Members() {
  return (
    <>
      <h1>Members of Congress</h1>
      <MemberList members={(await api<MemberSummary[]>('/members'))!} />
    </>
  );
}
