import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { normalizeCode } from '@/lib/names';
import { RoomClient } from './RoomClient';

export const metadata: Metadata = {
  title: 'Join my game · Not Really Strangers',
  description: 'You’re invited to a two-player question game.',
  robots: { index: false },
};

export default async function RoomPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const c = normalizeCode(code);
  if (!c) notFound();
  return <RoomClient key={c} code={c} />;
}
