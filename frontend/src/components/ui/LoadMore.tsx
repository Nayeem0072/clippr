import { Button } from "./Button";

/** "Load more" under a paginated list (usePagedList / useInfiniteQuery); nothing at the end. */
export function LoadMore({
  hasNextPage,
  isFetchingNextPage,
  fetchNextPage,
  label = "Load more",
}: {
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => unknown;
  label?: string;
}) {
  if (!hasNextPage) return null;
  return (
    <div style={{ display: "flex", justifyContent: "center", paddingTop: 12 }}>
      <Button variant="ghost" size="sm" loading={isFetchingNextPage} onClick={() => fetchNextPage()}>
        {label}
      </Button>
    </div>
  );
}
