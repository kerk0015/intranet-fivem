import { z } from 'zod';

export const rangeQuery = z.object({
  range: z.enum(['day', 'week', 'month', 'custom']).default('week'),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
});

export function resolveRange(q: z.infer<typeof rangeQuery>): { from: Date; to: Date; bucket: 'hour' | 'day' } {
  const to = q.range === 'custom' && q.to ? new Date(q.to) : new Date();
  let from: Date;
  switch (q.range) {
    case 'day': from = new Date(to.getTime() - 86400_000); break;
    case 'month': from = new Date(to.getTime() - 30 * 86400_000); break;
    case 'custom': from = q.from ? new Date(q.from) : new Date(to.getTime() - 7 * 86400_000); break;
    default: from = new Date(to.getTime() - 7 * 86400_000);
  }
  if (from > to) [from] = [new Date(to.getTime() - 86400_000)];
  const maxSpan = 366 * 86400_000;
  if (to.getTime() - from.getTime() > maxSpan) from = new Date(to.getTime() - maxSpan);
  return { from, to, bucket: to.getTime() - from.getTime() <= 2 * 86400_000 ? 'hour' : 'day' };
}
