import type { Metadata, Viewport } from 'next';
import './globals.css';
import { Providers } from './providers';

export const metadata: Metadata = {
  title: { default: 'Maleanteo RP - Intranet', template: '%s · Maleanteo RP - Intranet' },
  description: 'Intranet interna de administración del servidor Maleanteo RP.',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: '#09090B', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" suppressHydrationWarning>
      <body className="min-h-dvh">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
