'use client';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="empty tall">
      <h1>This page can&rsquo;t load right now</h1>
      <p>Please try again in a few minutes.</p>
      <button type="button" className="button primary" onClick={reset}>Try again</button>
    </div>
  );
}
