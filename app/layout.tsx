import type { Metadata, Viewport } from 'next';
import { SWRegister } from '@/components/SWRegister';
import './globals.css';

export const metadata: Metadata = {
  title: 'Not Really Strangers',
  description: 'A two-player question game for getting closer. Each on your own phone, or pass one phone.',
  applicationName: 'Not Really Strangers',
  icons: { icon: '/icon.svg' },
  manifest: '/manifest.webmanifest',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#f4efe6',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <SWRegister />
      </body>
    </html>
  );
}
