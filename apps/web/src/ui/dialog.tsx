"use client";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import XIcon from "lucide-react/dist/esm/icons/x";
import type * as React from "react";
import {
  createContext,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { PHONE_QUERY } from "@/lib/breakpoints";
import { cn } from "@/lib/utils";
import { Button } from "@/ui/button";
import { dialogEntries, holdOpenDialog } from "@/ui/dialog-history";
import {
  FORM_BODY_CLASS,
  FORM_CLOSE_CLASS,
  FORM_DESCRIPTION_CLASS,
  FORM_ELEMENT_CLASS,
  FORM_FOOTER_CLASS,
  FORM_HEADER_CLASS,
  FORM_POPUP_CLASS,
  followVisualViewport,
  SMALL_FOOTER_CLASS,
  SMALL_POPUP_CLASS,
} from "@/ui/dialog-layout";
import { SUPPORT_CLASS } from "@/ui/title-class";

/**
 * The two layouts of the content: the small centred dialog (a question, a confirmation) and the form, which is the
 * whole screen below 760 px and a wider centred dialog from there (DESIGN.md, "Diálogo de formulário").
 */
type DialogLayout = "dialog" | "form";
const DialogLayoutContext = createContext<DialogLayout>("dialog");

// an entry a reload left behind is stepped over as the screen loads, before any dialog opens or the screen is ready
if (typeof window !== "undefined") {
  dialogEntries();
}

/** What the content needs from its root to close itself on a step back: whether it is open, and the way to close it. */
interface DialogRootState {
  actionsRef: RefObject<DialogPrimitive.Root.Actions | null>;
  open: boolean;
}
const DialogRootStateContext = createContext<DialogRootState | null>(null);

/**
 * Below 760 px the form dialog has an entry of its own in the history (`dialog-history.ts`): the step back of the phone
 * closes it as Esc does, through the root (so a form that keeps its draft on Esc keeps it here too, and one busy saving
 * stays open and gets its entry back), and the focus goes back to what opened it. Closed by itself, it takes its entry
 * out. The small dialog (a question, a confirmation) and the desktop never touch the history.
 */
function useStepBackCloses(state: DialogRootState | null, enabled: boolean) {
  const open = enabled && state?.open === true;
  const actionsRef = state?.actionsRef;
  // a step back that the root did not follow (a save on its way): the entry goes back on top
  const [refused, setRefused] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a refused close (a new `refused`) pushes a new entry
  useEffect(() => {
    if (!(open && actionsRef && window.matchMedia(PHONE_QUERY).matches)) {
      return;
    }
    const entries = dialogEntries();
    const entry = entries.push();
    let taken = false;
    const handlePopState = () => {
      if (taken || !entries.taken(entry)) {
        return;
      }
      taken = true;
      entries.release(entry);
      setRefused((count) => count + 1);
      actionsRef.current?.close();
    };
    window.addEventListener("popstate", handlePopState);
    return () => {
      window.removeEventListener("popstate", handlePopState);
      if (!taken) {
        entries.remove(entry);
      }
    };
  }, [actionsRef, open, refused]);
}

function Dialog({
  actionsRef,
  defaultOpen = false,
  onOpenChange,
  open,
  ...props
}: DialogPrimitive.Root.Props) {
  const ownActionsRef = useRef<DialogPrimitive.Root.Actions>(null);
  const actions = actionsRef ?? ownActionsRef;
  // the open state of a dialog that keeps its own (opened by a trigger), for the content to know when it closes
  const [ownOpen, setOwnOpen] = useState(defaultOpen);
  const handleOpenChange = useCallback(
    (next: boolean, details: DialogPrimitive.Root.ChangeEventDetails): void => {
      onOpenChange?.(next, details);
      if (!details.isCanceled) {
        setOwnOpen(next);
      }
    },
    [onOpenChange]
  );
  const state = useMemo(
    () => ({ actionsRef: actions, open: open ?? ownOpen }),
    [actions, open, ownOpen]
  );
  // an open dialog holds the swap of the build (pwa/swap-guard.ts)
  useEffect(() => (state.open ? holdOpenDialog() : undefined), [state.open]);
  return (
    <DialogRootStateContext.Provider value={state}>
      <DialogPrimitive.Root
        actionsRef={actions}
        data-slot="dialog"
        defaultOpen={defaultOpen}
        onOpenChange={handleOpenChange}
        open={open}
        {...props}
      />
    </DialogRootStateContext.Provider>
  );
}

function DialogTrigger({ ...props }: DialogPrimitive.Trigger.Props) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({ ...props }: DialogPrimitive.Portal.Props) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({ ...props }: DialogPrimitive.Close.Props) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({
  className,
  ...props
}: DialogPrimitive.Backdrop.Props) {
  return (
    <DialogPrimitive.Backdrop
      className={cn(
        "data-open:fade-in-0 data-closed:fade-out-0 fixed inset-0 isolate z-50 bg-overlay motion-full:duration-(--duration-panel) motion-full:ease-(--ease-soft) motion-full:data-closed:animate-out motion-full:data-open:animate-in motion-full:data-closed:duration-(--duration-quick) supports-backdrop-filter:backdrop-blur-xs",
        className
      )}
      data-slot="dialog-overlay"
      {...props}
    />
  );
}

function DialogContent({
  className,
  children,
  layout = "dialog",
  showCloseButton = true,
  ...props
}: DialogPrimitive.Popup.Props & {
  /** `"form"`: the whole screen below 760 px, header and footer fixed, only the body scrolling. */
  layout?: DialogLayout;
  showCloseButton?: boolean;
}) {
  const isForm = layout === "form";
  const rootState = useContext(DialogRootStateContext);
  useStepBackCloses(rootState, isForm);
  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Popup
        aria-modal="true"
        className={cn(
          "data-open:fade-in-0 data-closed:fade-out-0 motion-full:duration-(--duration-panel) motion-full:ease-(--ease-soft) motion-full:data-closed:animate-out motion-full:data-open:animate-in motion-full:data-closed:duration-(--duration-quick)",
          isForm ? FORM_POPUP_CLASS : SMALL_POPUP_CLASS,
          !isForm && "motion-full:data-open:zoom-in-[0.97]",
          className
        )}
        data-layout={layout}
        data-slot="dialog-content"
        ref={followVisualViewport}
        {...props}
      >
        <DialogLayoutContext.Provider value={layout}>
          {children}
        </DialogLayoutContext.Provider>
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            render={
              <Button
                className={cn(
                  "absolute top-2 right-2",
                  isForm && FORM_CLOSE_CLASS
                )}
                size="icon-sm"
                variant="ghost"
              />
            }
          >
            <XIcon />
            <span className="sr-only">Fechar</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Popup>
    </DialogPortal>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  const isForm = useContext(DialogLayoutContext) === "form";
  return (
    <div
      className={cn(
        "flex flex-col gap-2",
        isForm && FORM_HEADER_CLASS,
        className
      )}
      data-slot="dialog-header"
      {...props}
    />
  );
}

/** The `<form>` of a form dialog: the body that scrolls and the footer that stays, in one submit scope. */
function DialogForm({ className, ...props }: React.ComponentProps<"form">) {
  return (
    <form
      className={cn(FORM_ELEMENT_CLASS, className)}
      data-slot="dialog-form"
      noValidate
      {...props}
    />
  );
}

/** The middle of a form dialog: the only part that scrolls. */
function DialogBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn("grid content-start gap-4", FORM_BODY_CLASS, className)}
      data-slot="dialog-body"
      {...props}
    />
  );
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean;
}) {
  const isForm = useContext(DialogLayoutContext) === "form";
  return (
    <div
      className={cn(
        "flex",
        isForm ? FORM_FOOTER_CLASS : SMALL_FOOTER_CLASS,
        className
      )}
      data-slot="dialog-footer"
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close render={<Button variant="outline" />}>
          Fechar
        </DialogPrimitive.Close>
      )}
    </div>
  );
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      className={cn("text-section", className)}
      data-slot="dialog-title"
      {...props}
    />
  );
}

function DialogDescription({
  className,
  ref,
  ...props
}: DialogPrimitive.Description.Props) {
  const isForm = useContext(DialogLayoutContext) === "form";
  const element = useRef<HTMLParagraphElement | null>(null);
  const [scrolls, setScrolls] = useState(false);
  const setRef = useCallback(
    (node: HTMLParagraphElement | null) => {
      element.current = node;
      if (typeof ref === "function") {
        ref(node);
      } else if (ref) {
        ref.current = node;
      }
    },
    [ref]
  );
  useEffect(() => {
    const node = element.current;
    if (!(isForm && node)) {
      return;
    }
    const measure = () => setScrolls(node.scrollHeight > node.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [isForm]);
  return (
    <DialogPrimitive.Description
      className={cn(
        SUPPORT_CLASS,
        "*:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
        isForm && FORM_DESCRIPTION_CLASS,
        className
      )}
      data-slot="dialog-description"
      ref={setRef}
      {...props}
      {...(scrolls
        ? { "aria-label": "Texto de apoio", role: "region", tabIndex: 0 }
        : {})}
    />
  );
}

export {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogForm,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
};
