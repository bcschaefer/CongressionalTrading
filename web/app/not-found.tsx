import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="empty tall">
      <h1>There is nothing at this address</h1>
      <p>Look for a <Link href="/members">member</Link> or a <Link href="/stocks">stock</Link> instead.</p>
    </div>
  );
}
