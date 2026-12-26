import { Skeleton } from "@/components/ui/skeleton";
import {
  StopDetailsShell,
  type StopDetailsVariant,
} from "@/components/map/stop-details/shell";

const StopDetailsSkeleton = ({ variant }: { variant: StopDetailsVariant }) =>
  variant === "sheet" ? (
    // The pinned header's own rows, so nothing moves when the
    // stop arrives.
    <StopDetailsShell variant={variant} className="p-0">
      <div className="flex h-11 items-center px-4">
        <Skeleton className="h-5 w-48" />
      </div>
      <div className="flex gap-1 px-4 pt-1.5 pb-2.5">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-[39px] max-w-14 flex-1" />
        ))}
      </div>
      <div className="space-y-4 px-4 pt-4">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    </StopDetailsShell>
  ) : (
    <StopDetailsShell variant={variant} className="gap-4">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-24 w-full" />
    </StopDetailsShell>
  );

export default StopDetailsSkeleton;
