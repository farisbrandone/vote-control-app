import type { Metadata } from 'next';
import type { ReactNode } from 'react';

const titre = 'Résultats par bureau de vote', description = "Chiffres non officiels, d'après les procès-verbaux. Comparez les sources, bureau par bureau.";
export const metadata: Metadata = { title: `${titre} – Vote Control`, description, openGraph: { title: titre, description, locale: 'fr_FR', type: 'website' } };

export default function Layout({ children }: { children: ReactNode }) { return children; }
