import { TextLink } from "@/ui/text-link";

/** The way from a refused record to where it is resolved: the one link every row with a rejected send draws. */
export function ResolveInAttentionLink({ className }: { className?: string }) {
  return (
    <TextLink className={className ?? "text-support"} href="/attention">
      Resolver em Pendências
    </TextLink>
  );
}
