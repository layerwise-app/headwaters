import { createFileRoute } from '@tanstack/react-router';
import { photoFile } from '~/server/photos';
import { requestActor, requestContext } from '~/server/request';

// Private photos. The role, reader link, or question page is checked each time.
export const Route = createFileRoute('/api/photo/$familyId/$photoId')({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const query = new URL(request.url).searchParams;
        const file = await photoFile(requestContext(), await requestActor(), params.familyId, params.photoId, {
          reader: query.get('reader') ?? undefined,
          ask: query.get('ask') ?? undefined
        });
        if (!file) return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });
        return new Response(file.body, {
          headers: {
            'content-type': file.contentType,
            'cache-control': 'private, max-age=600',
            'x-content-type-options': 'nosniff',
            'x-robots-tag': 'noindex',
            'content-security-policy': "default-src 'none'"
          }
        });
      }
    }
  }
});
