'use client';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { EmptyState, PageHeader, QueryState } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { fmtDate, fmtRelative } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { getSocket } from '@/lib/socket';

interface Row { uuid: string; actor_label: string | null; action: string; module: string; entity_type: string | null; entity_id: string | null; status: string; created_at: string }

export default function ActivityPage() {
  const qc = useQueryClient();
  const q = useApi<Row[]>(['dashboard', 'activity'], '/dashboard/activity');
  useEffect(() => {
    const s = getSocket();
    const h = () => void qc.invalidateQueries({ queryKey: ['dashboard', 'activity'] });
    s.on('activity:new', h);
    return () => { s.off('activity:new', h); };
  }, [qc]);
  return (
    <>
      <PageHeader title="Centro de actividad" description="Últimas acciones administrativas de la intranet y de FiveM, en tiempo real." />
      <QueryState query={q}>
        {(rows) => rows.length === 0 ? <EmptyState title="Sin actividad todavía" /> : (
          <Card className="divide-y divide-border">
            {rows.map((a) => (
              <div key={a.uuid} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                <Badge variant="secondary" className="w-24 justify-center">{a.module}</Badge>
                <span className="font-medium">{a.actor_label ?? 'Sistema'}</span>
                <span className="font-mono text-xs">{a.action}</span>
                {a.entity_id && <span className="truncate text-xs text-muted-foreground">{a.entity_type}: {a.entity_id}</span>}
                {a.status !== 'success' && <Badge variant="destructive">{a.status}</Badge>}
                <span className="ml-auto text-xs text-muted-foreground" title={fmtDate(a.created_at)}>{fmtRelative(a.created_at)}</span>
              </div>
            ))}
          </Card>
        )}
      </QueryState>
    </>
  );
}
