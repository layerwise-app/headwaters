import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { QuietPage } from '~/app/Frame';
import { Button } from '~/components/ui/button';

export function NotFound({ children }: { children?: ReactNode }) {
  return (
    <QuietPage title='The river doesn’t run here'>
      <div className='leading-relaxed'>{children || <p>This page isn’t on the map. The link may be old, or a letter may be missing.</p>}</div>
      <Button asChild className='mt-6'>
        <Link to='/'>Back to the river</Link>
      </Button>
    </QuietPage>
  );
}
