'use client';
import { useState } from 'react';
export default function AccountBadge({ name, email, avatar, initial }: { name: string | null; email: string; avatar: string | null; initial: string }) {
  const [failedPhoto, setFailedPhoto] = useState<string | null>(null);
  return <div className="account-badge" title={email}>
    <span className="account-avatar">
      {avatar && failedPhoto !== avatar
        // Google avatar URLs are external account data; use the requested plain img.
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={avatar} alt="Zdjęcie konta" width={36} height={36} referrerPolicy="no-referrer" onError={() => setFailedPhoto(avatar)} />
        : <span aria-label="Inicjał konta">{initial}</span>}
    </span>
    <span className="account-name">{name || email}</span>
  </div>;
}
