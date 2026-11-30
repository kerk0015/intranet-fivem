import { Compass } from 'lucide-react';
import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center">
      <div className="flex size-14 items-center justify-center rounded-2xl bg-muted"><Compass className="size-6 text-muted-foreground" /></div>
      <div>
        <p className="font-mono text-sm text-primary">404</p>
        <h1 className="mt-1 text-2xl font-semibold">Página no encontrada</h1>
        <p className="mt-2 max-w-md text-sm text-muted-foreground">La sección que buscas no existe o no tienes permisos para verla.</p>
      </div>
      <Link href="/dashboard" className={buttonVariants()}>Volver al dashboard</Link>
    </div>
  );
}
