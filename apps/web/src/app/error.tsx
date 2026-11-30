'use client';
import { TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function GlobalRouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-4 text-center" role="alert">
      <div className="flex size-14 items-center justify-center rounded-2xl bg-destructive/10"><TriangleAlert className="size-6 text-destructive" /></div>
      <div>
        <h1 className="text-xl font-semibold">Algo salió mal</h1>
        <p className="mt-2 max-w-md text-sm text-muted-foreground">Ocurrió un error inesperado al mostrar esta sección. El equipo técnico puede rastrearlo con el código indicado.</p>
        {error.digest && <p className="mt-2 font-mono text-xs text-muted-foreground">Código: {error.digest}</p>}
      </div>
      <Button onClick={reset}>Reintentar</Button>
    </div>
  );
}
