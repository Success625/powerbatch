import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'PowerBatch — Today’s work',
    short_name: 'PowerBatch',
    description:
      'Plan your shop’s work around power availability, customer deadlines and estimated energy costs.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#f6f4ed',
    theme_color: '#203c32',
    lang: 'en-NG',
    categories: ['business', 'productivity'],
    icons: [
      {
        src: '/icons/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
