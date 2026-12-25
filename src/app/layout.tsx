import type { Metadata, Viewport } from 'next';
import { Anek_Devanagari, Anek_Latin } from 'next/font/google';
import type { ReactNode } from 'react';
import './globals.css';

const latin = Anek_Latin({ subsets: ['latin'], variable: '--font-anek-latin' });
const devanagari = Anek_Devanagari({ subsets: ['devanagari'], variable: '--font-anek-devanagari' });

export const metadata: Metadata = {
  title: 'Farewise: which cab is really cheaper?',
  description: 'Say two outstation cab quotes in Hindi or English. Farewise asks the one question that changes the answer.',
};

export const viewport: Viewport = { themeColor: '#ffffff' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${latin.variable} ${devanagari.variable}`}>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
