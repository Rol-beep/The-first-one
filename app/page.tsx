import { connection } from 'next/server';
import Image from 'next/image';
import Link from 'next/link';
import { redirect, notFound } from 'next/navigation';
import { Suspense } from 'react';

import { z } from 'zod';
import { loadConversation, ConversationNotFoundError } from '@/lib/supabase';
import AccountBadge from './account-badge';
import { accountDisplay } from '@/lib/auth/account-display';
import { createServerAuthClient } from '@/lib/auth/server';
import LogoutButton from './logout-button';
import ActionIcon from './action-icon';
import Chat from './workshop-chat';
import ThemeSwitch from './theme-switch';
import { getVerifiedUser } from '@/lib/auth';

function BrandHeading({ compact = false }: { compact?: boolean }) {
  return (
    <div className="brand-heading">
      <Image
        src="/stan-naturalny-logo.svg"
        alt={compact ? "Stan Naturalny" : ""}
        width={500}
        height={150}
        className="brand-logo"
        unoptimized
      />
      <h1>{compact ? "Asystent" : "Asystent Stan Naturalny"}</h1>
    </div>
  );
}

async function WorkshopPage({ searchParams }: { searchParams: Promise<{ conversation?: string }> }) {
  await connection();
  const user = await getVerifiedUser();
  if (!user) redirect('/login');
  const { data, error } = await (await createServerAuthClient()).auth.getUser();
  if (error || !data.user || data.user.id !== user.id) redirect('/login');
  const display = accountDisplay(data.user);
  const { conversation } = await searchParams;
  if (conversation !== undefined) {
    const id = z.uuid().safeParse(conversation);
    if (!id.success) notFound();
    try { await loadConversation(id.data); }
    catch (error) { if (error instanceof ConversationNotFoundError) notFound(); throw error; }
  }

  return (
    <main className="stan-naturalny-shell">
      <header className="stan-naturalny-header chat-header">
        <BrandHeading compact />
        <div className="stan-naturalny-header-actions">
          <Link href="/briefings" className="stan-naturalny-button">Briefingi</Link>
          <Link href="/misje" className="stan-naturalny-button">Misje</Link>
          <Link href="/email-triage" className="stan-naturalny-button">Triage</Link>
          <Link href="/upload" className="stan-naturalny-button">Baza wiedzy</Link>
          <Link href="/profile" className="stan-naturalny-button" title="Twój profil">Profil</Link>
          <Link href="/history" className="stan-naturalny-button" title="Historia rozmów">Historia</Link>
          <Link href="/dashboard" className="stan-naturalny-button icon-control" aria-label="Asystent podróży">
            <ActionIcon name="travel" />
          </Link>
          <ThemeSwitch />
          <AccountBadge key={user.id} {...display} email={user.email} />
          <LogoutButton />
        </div>
      </header>
      <Chat />
    </main>
  );
}

export default function Home({ searchParams }: { searchParams: Promise<{ conversation?: string }> }) {
  return (
    <Suspense fallback={<p className="p-6">Ładowanie…</p>}>
      <WorkshopPage searchParams={searchParams} />
    </Suspense>
  );
}
