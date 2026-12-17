import Link from 'next/link';
import type { ReactNode } from 'react';

export function Shell({ children, right, footer = true, fanNotice = false }: { children: ReactNode; right?: ReactNode; footer?: boolean; fanNotice?: boolean }) {
  return (
    <div className="shell">
      <header className="shell-head">
        <Link href="/" className="wordmark">
          Not Really Strangers
        </Link>
        {right}
      </header>
      <main className="shell-main">{children}</main>
      {footer && (
        <footer className="shell-foot">
          <p>Take what you want from this game, and skip what you don’t.</p>
          {fanNotice && <p>This is an unofficial fan-made game, not affiliated with We’re Not Really Strangers.</p>}
        </footer>
      )}
    </div>
  );
}
