// The frame around pages that aren't the river itself.

import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { config } from '~/config';

export function Wordmark() {
  return (
    <Link to='/' className='flex items-center gap-2.5 font-heading text-[1.4375rem] leading-none'>
      <img src='/logo.svg' alt='' width={26} height={26} />
      {config.name}
    </Link>
  );
}

export function LayerwiseBadge() {
  return (
    <a href='https://layerwise.app' target='_blank' rel='noopener' className='inline-block'>
      <img src='https://layerwise.app/powered-by.png' alt='Powered by Layerwise' width={174} height={28} loading='lazy' />
    </a>
  );
}

export function SiteFooter({ children }: { children?: ReactNode }) {
  return (
    <footer className='flex flex-wrap items-center justify-between gap-x-8 gap-y-4 border-t border-border px-5 py-5 text-sm md:px-8'>
      <div className='max-w-[42rem]'>{children ?? `${config.name}. ${config.tagline}.`}</div>
      <LayerwiseBadge />
    </footer>
  );
}

/** 5 flat bands of water, the only ornament outside the map. */
export function WaterBands() {
  return (
    <svg viewBox='0 0 260 900' preserveAspectRatio='xMidYMid slice' aria-hidden='true' className='h-full w-full'>
      {[...config.colors.regions].map((color, n) => {
        const x = 18 + n * 45;
        const edge = (at: number) => `${at} -10C${at + 46} 140 ${at - 34} 260 ${at + 14} 420C${at + 58} 560 ${at - 30} 700 ${at + 20} 910`;
        const back = (at: number) => `${at + 20} 910C${at - 30} 700 ${at + 58} 560 ${at + 14} 420C${at - 34} 260 ${at + 46} 140 ${at} -10`;
        return <path key={color} d={`M${edge(x)}L${back(x + 45)}Z`} fill={color} stroke={config.colors.ink} strokeWidth='1' />;
      })}
    </svg>
  );
}

/** Sign-in, invitations, and other short pages: 1 column beside the water. */
export function QuietPage({ title, children, wide = false }: { title: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <div className='flex min-h-dvh flex-col'>
      <header className='flex h-14 shrink-0 items-center border-b border-border px-4'>
        <Wordmark />
      </header>
      <div className='flex flex-1'>
        <main className={`flex-1 px-5 py-10 md:px-16 md:py-20 ${wide ? '' : ''}`}>
          <div className={wide ? 'max-w-[44rem]' : 'max-w-[25rem]'}>
            <h1 className='font-heading text-[2.375rem] leading-[1.06] text-balance md:text-[2.875rem]'>{title}</h1>
            <div className='mt-6'>{children}</div>
          </div>
        </main>
        <div className='hidden w-[22rem] shrink-0 border-l border-border lg:block'>
          <WaterBands />
        </div>
      </div>
      <SiteFooter />
    </div>
  );
}
