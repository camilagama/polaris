export type PagedStatus = "error" | "loading" | "ready";
export type PagedRefresh = "failed" | "idle" | "loading";

export interface PagedListState<Row, Next> {
  error: string | null;
  /** The filter the rows on screen were read for; `null` while no first page has arrived. */
  listKey: string | null;
  loadingMore: boolean;
  /** A failed "load more" while a list is already showing. */
  moreError: string | null;
  /** `null` means there is no next page. */
  next: Next | null;
  /** The first page being read again under a list that is already showing, or that read having failed for the same filter. */
  refresh: PagedRefresh;
  rows: readonly Row[];
  status: PagedStatus;
}

export interface PagedPage<Row, Next> {
  next: Next | null;
  rows: readonly Row[];
}

export function initialPagedList<Row, Next>(): PagedListState<Row, Next> {
  return {
    error: null,
    listKey: null,
    loadingMore: false,
    moreError: null,
    next: null,
    refresh: "idle",
    rows: [],
    status: "loading",
  };
}

/** Starts a (re)load of the first page; a showing list stays visible. */
export function pagedLoading<Row, Next>(
  state: PagedListState<Row, Next>
): PagedListState<Row, Next> {
  // Ao reler a 1ª página, a resposta da página seguinte em voo é descartada por ficar velha.
  return state.status === "ready"
    ? { ...state, loadingMore: false, moreError: null, refresh: "loading" }
    : { ...state, error: null, refresh: "idle", status: "loading" };
}

/** The first page replaces the rows, the filter they belong to and the cursor together. */
export function pagedLoaded<Row, Next>(
  state: PagedListState<Row, Next>,
  page: PagedPage<Row, Next>,
  listKey: string
): PagedListState<Row, Next> {
  return {
    ...state,
    error: null,
    listKey,
    loadingMore: false,
    moreError: null,
    next: page.next,
    refresh: "idle",
    rows: [...page.rows],
    status: "ready",
  };
}

/**
 * A first page that failed. For the same filter the rows stay (they are its
 * own) and say they may be out of date; for another filter they leave, since
 * the filters would show one search and the rows another.
 */
export function pagedLoadFailed<Row, Next>(
  state: PagedListState<Row, Next>,
  message: string,
  listKey: string
): PagedListState<Row, Next> {
  if (state.status === "ready" && state.listKey === listKey) {
    return { ...state, loadingMore: false, moreError: null, refresh: "failed" };
  }
  return {
    ...state,
    error: message,
    listKey: null,
    loadingMore: false,
    moreError: null,
    next: null,
    refresh: "idle",
    rows: [],
    status: "error",
  };
}

/** Only the next page of the list on screen, and only when that list was read for the filter in force. */
export function canLoadMorePaged<Row, Next>(
  state: PagedListState<Row, Next>,
  listKey: string
): boolean {
  return (
    state.status === "ready" &&
    state.listKey === listKey &&
    state.refresh === "idle" &&
    state.next !== null &&
    !state.loadingMore
  );
}

export function pagedMoreStarted<Row, Next>(
  state: PagedListState<Row, Next>,
  listKey: string
): PagedListState<Row, Next> {
  return canLoadMorePaged(state, listKey)
    ? { ...state, loadingMore: true, moreError: null }
    : state;
}

/** Appends a page, skipping rows whose key is already shown. */
export function pagedMoreLoaded<Row, Next>(
  state: PagedListState<Row, Next>,
  page: PagedPage<Row, Next>,
  keyOf: (row: Row) => string
): PagedListState<Row, Next> {
  const known = new Set(state.rows.map(keyOf));
  return {
    ...state,
    loadingMore: false,
    moreError: null,
    next: page.next,
    rows: [...state.rows, ...page.rows.filter((row) => !known.has(keyOf(row)))],
  };
}

export function pagedMoreFailed<Row, Next>(
  state: PagedListState<Row, Next>,
  message: string
): PagedListState<Row, Next> {
  return { ...state, loadingMore: false, moreError: message };
}
