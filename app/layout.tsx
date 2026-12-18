import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'PowerBatch — Today’s work',
  description:
    'Plan your shop’s work around power availability, customer deadlines and estimated energy costs.',
};

export const viewport: Viewport = {
  themeColor: '#203c32',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-NG">
      <body>{children}</body>
    </html>
  );
}
