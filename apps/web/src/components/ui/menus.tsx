'use client';
import { ContextMenu as CM, DropdownMenu as DM, Popover as PP, Tooltip as TT } from 'radix-ui';
import * as React from 'react';
import { cn } from '@/lib/utils';

const menuContent = 'z-50 min-w-44 overflow-hidden rounded-lg border border-border bg-popover p-1 text-sm shadow-lg data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95';
const menuItem = 'relative flex cursor-pointer select-none items-center gap-2 rounded-md px-2 py-1.5 outline-none data-[highlighted]:bg-muted data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:size-4';

export const DropdownMenu = DM.Root;
export const DropdownMenuTrigger = DM.Trigger;
export function DropdownMenuContent({ className, sideOffset = 6, ...p }: React.ComponentProps<typeof DM.Content>) {
  return <DM.Portal><DM.Content sideOffset={sideOffset} className={cn(menuContent, className)} {...p} /></DM.Portal>;
}
export function DropdownMenuItem({ className, destructive, ...p }: React.ComponentProps<typeof DM.Item> & { destructive?: boolean }) {
  return <DM.Item className={cn(menuItem, destructive && 'text-destructive', className)} {...p} />;
}
export function DropdownMenuLabel({ className, ...p }: React.ComponentProps<typeof DM.Label>) {
  return <DM.Label className={cn('px-2 py-1.5 text-xs font-semibold text-muted-foreground', className)} {...p} />;
}
export function DropdownMenuSeparator() { return <DM.Separator className="my-1 h-px bg-border" />; }

export const ContextMenu = CM.Root;
export const ContextMenuTrigger = CM.Trigger;
export function ContextMenuContent({ className, ...p }: React.ComponentProps<typeof CM.Content>) {
  return <CM.Portal><CM.Content className={cn(menuContent, className)} {...p} /></CM.Portal>;
}
export function ContextMenuItem({ className, ...p }: React.ComponentProps<typeof CM.Item>) {
  return <CM.Item className={cn(menuItem, className)} {...p} />;
}

export const TooltipProvider = TT.Provider;
export function Tooltip({ content, children, side = 'top' }: { content: React.ReactNode; children: React.ReactNode; side?: 'top' | 'right' | 'bottom' | 'left' }) {
  return (
    <TT.Root delayDuration={250}>
      <TT.Trigger asChild>{children}</TT.Trigger>
      <TT.Portal>
        <TT.Content side={side} sideOffset={6} className="z-50 max-w-xs rounded-md bg-foreground px-2 py-1 text-xs text-background shadow data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0">
          {content}
        </TT.Content>
      </TT.Portal>
    </TT.Root>
  );
}

export const Popover = PP.Root;
export const PopoverTrigger = PP.Trigger;
export function PopoverContent({ className, align = 'end', sideOffset = 8, ...p }: React.ComponentProps<typeof PP.Content>) {
  return <PP.Portal><PP.Content align={align} sideOffset={sideOffset} className={cn('z-50 w-80 rounded-xl border border-border bg-popover p-0 shadow-xl data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95', className)} {...p} /></PP.Portal>;
}
