import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import localFont from 'next/font/local';
import Script from 'next/script';
import { HorsLigne } from './hors-ligne';
import { AMORCE } from './theme';
import './globals.css';

// Police servie par l'appli elle-même : disponible hors ligne, sans appel à un tiers.
const police = localFont({ src: '../../../node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2', weight: '100 900', variable: '--police', display: 'swap' });

export const metadata: Metadata = {
  title: 'Vote Control – Carte des bureaux de vote',
  description: 'Bureaux de vote du Cameroun par département, commune et site.',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="fr" className={police.variable} suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: AMORCE }} /></head><body><div className="fond-vivant" aria-hidden><i /><i /><i /></div><Script src="/file-envoi.js" strategy="beforeInteractive" /><HorsLigne />{process.env.NEXT_PUBLIC_DEMO && <p className="bandeau demo">Démonstration : les chiffres et les personnes sont fictifs.</p>}{children}</body></html>;
}
