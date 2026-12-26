import { useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import { QuietPage } from '~/app/Frame';
import { Button } from '~/components/ui/button';

export function DefaultCatchBoundary({ error }: ErrorComponentProps) {
  const router = useRouter();
  console.error(error);
  return (
    <QuietPage title='Something blocked the water'>
      <p className='leading-relaxed'>This page could not be shown. Nothing you saved is lost.</p>
      <div className='mt-6 flex gap-2'>
        <Button onClick={() => void router.invalidate()}>Try again</Button>
        <Button asChild variant='outline'>
          <a href='/'>Start page</a>
        </Button>
      </div>
    </QuietPage>
  );
}
