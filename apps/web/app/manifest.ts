import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Vote Control', short_name: 'Vote Control', lang: 'fr', start_url: '/espace', display: 'standalone', background_color: '#171c24', theme_color: '#171c24',
    icons: [{ src: '/icone-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icone-512.png', sizes: '512x512', type: 'image/png' }, { src: '/icone-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }],
  };
}
