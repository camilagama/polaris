"use client";

import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";
import { createContext, useContext } from "react";
import { cn } from "@/lib/utils";
import { TABS_PILL_CLASS } from "@/ui/tabs-pill";

/* The shadcn Tabs of the base-nova registry over Base UI, once, with the three rules of the project: the list is
   `h-ctl-md` (32 px with a mouse, 36 px with touch), each tab has a 44 px touch area (`touch-hit`) and the keyboard
   focus is the 3 px outline (`focus-ring`). Horizontal only, in two styles: the segmented list on the muted strip (a
   filter of a list) and the `line` (the tab of a screen: text, a 1 px rule across the list and a 2 px stroke in ink
   under the open tab, never in the brand color; the list keeps 6 px at each end, so the 5 px of the focus outline of the first and last
   tab is not cut by the scroll box). The tab reads the style from its own list, so a segmented filter
   inside the panel of a line tab stays a strip. The vertical layout of the registry comes back with the first screen
   that needs it. A tab does not point at its panel (`aria-controls`): the panel is already named by its tab
   (`aria-labelledby`), and a reader that follows the pointer says that name again after the tab's.
   The `line` tab changes with no movement: color and the stroke fade, nothing slides or scales. The segmented strip,
   at the `full` level of motion only (a phone and `prefers-reduced-motion` keep the fill on the tab itself), draws the
   open tab's fill as a pill of the list (`TABS_PILL_CLASS`, `tabs-pill.ts`) that slides to the tab in 220 ms. The open
   panel is a tab stop (Base UI gives it `tabIndex` 0), so it draws the same focus outline; it also draws it while the
   screen title that its tab hides holds the keyboard focus (`hidden-screen-title`, `app-shell/screen-title.tsx`), since
   an outline on an `sr-only` element does not show. The stroke is a background
   of a pseudo-element, which forced colors would drop, so it has its own system color there. */
function Tabs({ className, ...props }: TabsPrimitive.Root.Props) {
  return (
    <TabsPrimitive.Root
      className={cn("group/tabs flex flex-col gap-2", className)}
      data-slot="tabs"
      {...props}
    />
  );
}

type TabsVariant = "segmented" | "line";

const ListVariant = createContext<TabsVariant>("segmented");

// below 360 px the gap closes so three words of 20 px stay on the strip and the page does not widen
const LIST_STYLE: Record<TabsVariant, string> = {
  segmented: "relative isolate w-fit justify-center rounded-lg bg-muted p-0.75",
  line: "w-max min-w-full justify-start gap-4 border-border border-b px-1.5 max-[22.5rem]:gap-1",
};

const TRIGGER_STYLE: Record<TabsVariant, string> = {
  segmented:
    "flex-1 rounded-md border border-transparent px-2.5 motion-full:transition-[background-color,color,box-shadow] data-active:bg-card data-active:text-foreground data-active:shadow-xs motion-full:data-active:bg-transparent! motion-full:data-active:shadow-none! dark:data-active:border-input dark:data-active:bg-secondary motion-full:data-active:border-transparent!",
  line: "rounded-sm px-1.5 motion-full:transition-colors after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-foreground forced-colors:after:bg-[CanvasText] after:opacity-0 motion-full:after:transition-opacity data-active:text-foreground data-active:after:opacity-100",
};

function TabsList({
  children,
  className,
  variant = "segmented",
  ...props
}: TabsPrimitive.List.Props & { variant?: TabsVariant }) {
  return (
    <ListVariant.Provider value={variant}>
      <TabsPrimitive.List
        className={cn(
          "inline-flex h-ctl-md items-center text-muted-foreground",
          LIST_STYLE[variant],
          className
        )}
        data-slot="tabs-list"
        data-variant={variant}
        {...props}
      >
        {children}
        {variant === "segmented" && (
          <TabsPrimitive.Indicator
            className={TABS_PILL_CLASS}
            data-slot="tabs-indicator"
          />
        )}
      </TabsPrimitive.List>
    </ListVariant.Provider>
  );
}

function TabsTrigger({ className, ...props }: TabsPrimitive.Tab.Props) {
  const variant = useContext(ListVariant);
  return (
    <TabsPrimitive.Tab
      aria-controls={undefined}
      className={cn(
        "touch-hit focus-ring relative inline-flex h-full items-center justify-center gap-1.5 whitespace-nowrap font-medium text-muted-foreground text-sm hover:text-foreground disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        TRIGGER_STYLE[variant],
        className
      )}
      data-slot="tabs-trigger"
      {...props}
    />
  );
}

function TabsContent({ className, ...props }: TabsPrimitive.Panel.Props) {
  return (
    <TabsPrimitive.Panel
      className={cn(
        "focus-ring flex-1 rounded-md text-sm has-[[data-slot=hidden-screen-title]:focus-visible]:outline-3 has-[[data-slot=hidden-screen-title]:focus-visible]:outline-ring has-[[data-slot=hidden-screen-title]:focus-visible]:outline-offset-2",
        className
      )}
      data-slot="tabs-content"
      {...props}
    />
  );
}

export { Tabs, TabsContent, TabsList, TabsTrigger };
