import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import Script from 'next/script';
import { HorsLigne } from './hors-ligne';
import './globals.css';

export const metadata: Metadata = {
  title: 'Vote Control – Carte des bureaux de vote',
  description: 'Bureaux de vote du Cameroun par département, commune et site.',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="fr"><body><Script src="/file-envoi.js" strategy="beforeInteractive" /><HorsLigne />{process.env.NEXT_PUBLIC_DEMO && <p className="bandeau demo">Démonstration : les chiffres et les personnes sont fictifs.</p>}{children}</body></html>;
}
