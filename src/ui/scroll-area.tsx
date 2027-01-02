"use client";

import {
  ScrollArea as UiScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import {
  forwardRef,
  type HTMLAttributes,
  type ReactNode,
  type UIEventHandler,
} from "react";
import { cn } from "@/ui/cn";

export const ScrollArea = forwardRef<
  HTMLDivElement,
  {
    children: ReactNode;
    className?: string;
    viewportClassName?: string;
    testId?: string;
    scrollContainer?: string;
    role?: HTMLAttributes<HTMLDivElement>["role"];
    ariaLabel?: string;
    onScroll?: UIEventHandler<HTMLDivElement>;
  }
>(function ScrollArea(
  {
    children,
    className,
    viewportClassName,
    testId,
    scrollContainer = "page",
    role,
    ariaLabel,
    onScroll,
  },
  ref,
) {
  return (
    <UiScrollArea className={cn("scroll-area", className)} type="hover">
      <div className="scroll-area-fade" aria-hidden="true" />
      <ScrollAreaViewport
        ref={ref}
        className={cn("scroll-area-viewport", viewportClassName)}
        data-testid={testId}
        data-scroll-container={scrollContainer}
        role={role}
        aria-label={ariaLabel}
        onScroll={onScroll}
      >
        <ScrollAreaContent className="scroll-area-content">{children}</ScrollAreaContent>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar>
        <ScrollAreaThumb />
      </ScrollAreaScrollbar>
    </UiScrollArea>
  );
});
