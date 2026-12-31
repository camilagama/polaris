/**
 * The fill of the open tab of the segmented strip, as a pill of the list that slides to the tab in 220 ms on the soft
 * curve. Only at the `full` level of motion (`motion-full:block`): on a phone and with `prefers-reduced-motion` the
 * pill is not drawn and the tab keeps its own fill (`tabs.tsx`). It sits under the tabs (`-z-10` in the `isolate` list)
 * and follows the box that Base UI measures for the open tab (`--active-tab-*`). In the dark `--secondary` is the color
 * of the strip, so whoever draws the fill also draws the 1 px `--input` outline: the pill here, or the tab without it.
 */
export const TABS_PILL_CLASS =
  "-z-10 pointer-events-none absolute top-(--active-tab-top) left-0 hidden h-(--active-tab-height) w-(--active-tab-width) translate-x-(--active-tab-left) rounded-md bg-card shadow-xs motion-full:block motion-full:transition-[translate,width] motion-full:duration-(--duration-panel) motion-full:ease-(--ease-soft) dark:border dark:border-input dark:bg-secondary";
