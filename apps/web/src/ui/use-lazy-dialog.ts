import type { ComponentType } from "react";
import { useCallback, useRef, useState } from "react";

/**
 * A dialog whose code is a chunk of its own, downloaded the first time the person opens it. One download at a time:
 * `loading` is true from the tap until the dialog arrives, so the button that opened it can say it is working and a
 * second tap does not ask again. A failed download closes it and calls `onLoadFailed`; the next tap tries again.
 * `closeImport` also gives up a download on its way: nothing opens when it arrives, and its failure is not said.
 */
export function useLazyDialog<Props>(
  load: () => Promise<ComponentType<Props>>,
  onLoadFailed: () => void
) {
  const [open, setOpen] = useState(false);
  const [Dialog, setDialog] = useState<ComponentType<Props> | null>(null);
  const downloading = useRef<boolean>(false);
  const wanted = useRef<boolean>(false);
  const loadRef = useRef(load);
  loadRef.current = load;
  const failedRef = useRef(onLoadFailed);
  failedRef.current = onLoadFailed;
  const openImport = useCallback(() => {
    wanted.current = true;
    setOpen(true);
    if (downloading.current) {
      return;
    }
    downloading.current = true;
    loadRef
      .current()
      .then((component) => setDialog(() => component))
      .catch(() => {
        downloading.current = false;
        setOpen(false);
        if (wanted.current) {
          failedRef.current();
        }
      });
  }, []);
  const closeImport = useCallback(() => {
    wanted.current = false;
    setOpen(false);
  }, []);
  const loading = open && Dialog === null;
  return { closeImport, Dialog, loading, open, openImport };
}
