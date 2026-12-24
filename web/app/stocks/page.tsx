import type { Metadata } from 'next';
import type { TickerFlow } from '@ct/api/contract';
import { StockList } from '@/components/stock-list';
import { api } from '@/lib/api';

export const metadata: Metadata = { title: 'Stocks' };

export default async function Stocks() {
  return (
    <>
      <h1>Stocks and funds</h1>
      <StockList stocks={(await api<TickerFlow[]>('/stocks'))!} />
    </>
  );
}
