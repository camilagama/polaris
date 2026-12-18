import { useIsMobile } from "../lib/use-mobile";

/**
 * The height of the plot of the Início and of the Resultado: 140 px on a phone, 200 from 760 px, one for every period
 * and every cost state, so the card of the chart never changes its box and the two screens draw the same area.
 */
export function usePlotHeight() {
  const still = useIsMobile();
  return { height: still ? 140 : 200, still };
}
