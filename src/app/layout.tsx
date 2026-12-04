import type { Metadata, Viewport } from 'next';
import { Analytics } from '@vercel/analytics/next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Bužim 3D',
  description: 'Interaktivna 3D mapa Bužima: zgrade, saobraćaj i znamenitosti sa Wikipedije.',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="bs">
      <body>
        {children}
        <Analytics />
      </body>
    </html>
  );
}
