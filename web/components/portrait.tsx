'use client';

import Image from 'next/image';
import { useState } from 'react';

/** Official portrait, or initials when there is none. */
export function Portrait({ id, name, size }: { id: string; name: string; size: number }) {
  const [missing, setMissing] = useState(false);
  const initials = name.split(' ').filter((part) => /^[A-Z]/.test(part)).map((part) => part[0]).filter((_, index, all) => index === 0 || index === all.length - 1).join('');
  if (missing) return <span className="portrait" style={{ width: size, height: size * 1.2 }} aria-hidden="true">{initials}</span>;
  return <Image className="portrait" src={`https://unitedstates.github.io/images/congress/225x275/${id}.jpg`} alt="" width={size} height={Math.round(size * 1.2)} unoptimized loading="lazy" onError={() => setMissing(true)} />;
}
