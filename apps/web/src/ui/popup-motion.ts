/**
 * The motion of every popup that opens from a trigger (select, menu, popover, tooltip, suggestion list), once: 150 ms
 * on the soft curve of the theme, a fade, a scale from 0.95 and a slide of 8 px from the side of the trigger, and the
 * same on the way out. The zoom and the slide run only at the `full` level (the fade alone, at 140 ms, is what
 * `prefers-reduced-motion` keeps: theme.css). The animation classes are those of tw-animate-css, which reads the
 * duration and the curve out of the custom properties that `duration-*` and `ease-*` set here.
 */
export const POPUP_MOTION =
  "data-open:fade-in-0 data-closed:fade-out-0 motion-full:data-open:zoom-in-95 motion-full:data-closed:zoom-out-95 motion-full:data-[side=bottom]:slide-in-from-top-2 motion-full:data-[side=inline-end]:slide-in-from-left-2 motion-full:data-[side=inline-start]:slide-in-from-right-2 motion-full:data-[side=left]:slide-in-from-right-2 motion-full:data-[side=right]:slide-in-from-left-2 motion-full:data-[side=top]:slide-in-from-bottom-2 motion-full:duration-(--duration-pop) motion-full:ease-(--ease-soft) motion-full:data-closed:animate-out motion-full:data-open:animate-in";
