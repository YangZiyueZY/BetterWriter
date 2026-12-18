import { forwardRef } from 'react';
import type { ComponentPropsWithoutRef, ComponentRef, ReactNode, Ref } from 'react';
import * as ScrollAreaPrimitive from '@radix-ui/react-scroll-area';
import { cn } from '../../lib/utils';

export interface ScrollAreaProps extends ComponentPropsWithoutRef<typeof ScrollAreaPrimitive.Root> {
  viewportClassName?: string;
  viewportRef?: Ref<HTMLDivElement>;
  scrollbarClassName?: string;
  children?: ReactNode;
}

export const ScrollArea = forwardRef<ComponentRef<typeof ScrollAreaPrimitive.Root>, ScrollAreaProps>(
  function ScrollArea({ className, viewportClassName, viewportRef, scrollbarClassName, children, ...props }, ref) {
    return (
      <ScrollAreaPrimitive.Root ref={ref} className={cn('relative overflow-hidden', className)} {...props}>
        <ScrollAreaPrimitive.Viewport
          ref={viewportRef}
          className={cn('h-full w-full rounded-[inherit]', viewportClassName)}
        >
          {children}
        </ScrollAreaPrimitive.Viewport>
        <ScrollAreaPrimitive.Scrollbar
          orientation='vertical'
          className={cn(
            'flex w-2 touch-none select-none p-0.5 transition-colors duration-fast ease-paper data-[state=hidden]:opacity-0',
            scrollbarClassName,
          )}
        >
          <ScrollAreaPrimitive.Thumb className='relative flex-1 rounded-full bg-line-control transition-colors duration-fast ease-paper hover:bg-ink-2' />
        </ScrollAreaPrimitive.Scrollbar>
        <ScrollAreaPrimitive.Scrollbar
          orientation='horizontal'
          className={cn(
            'flex h-2 touch-none select-none flex-col p-0.5 transition-colors duration-fast ease-paper data-[state=hidden]:opacity-0',
            scrollbarClassName,
          )}
        >
          <ScrollAreaPrimitive.Thumb className='relative flex-1 rounded-full bg-line-control transition-colors duration-fast ease-paper hover:bg-ink-2' />
        </ScrollAreaPrimitive.Scrollbar>
        <ScrollAreaPrimitive.Corner />
      </ScrollAreaPrimitive.Root>
    );
  },
);
