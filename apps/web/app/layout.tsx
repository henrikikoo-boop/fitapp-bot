import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'FitApp — Painel do Coach',
  description: 'Acompanhamento de alunos, prescrições e gestão financeira.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
