import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

export type NoticeLifetime = "transient" | "persistent";
export interface ApplicationNoticeValue {
  kind: "success" | "error";
  text: string;
  lifetime?: NoticeLifetime;
}

export type Notify = (kind: ApplicationNoticeValue["kind"], text: string, lifetime?: NoticeLifetime) => void;

/** One application-owned notice; molecular and vendor status displays stay separate. */
export function ApplicationNotice({ notice, setNotice, reserveSelectionSpace = false }: {
  notice: ApplicationNoticeValue | null;
  setNotice: Dispatch<SetStateAction<ApplicationNoticeValue | null>>;
  reserveSelectionSpace?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const message = useRef<HTMLDivElement>(null);
  const [scrollable, setScrollable] = useState(false);
  const expired = useRef<ApplicationNoticeValue | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const element = root.current;
    if (!notice || !element || !reserveSelectionSpace) {
      element?.style.removeProperty("--notice-available-height");
      return;
    }
    const observed = new Set<Element>();
    const measure = () => {
      const viewport = window.visualViewport;
      const top = viewport?.offsetTop ?? 0, height = viewport?.height ?? window.innerHeight;
      const panel = document.querySelector<HTMLElement>('.selection-tools[role="dialog"][data-state="open"]');
      const heading = panel?.querySelector<HTMLElement>(".selection-tools-heading");
      const feedback = panel?.querySelector<HTMLElement>(".selection-tools-feedback");
      for (const target of observed) if (target !== heading && target !== feedback) {
        observer?.unobserve(target); observed.delete(target);
      }
      for (const target of [heading, feedback]) if (target && !observed.has(target)) {
        observed.add(target); observer?.observe(target);
      }
      const reserve = Math.max(180, (heading?.getBoundingClientRect().height ?? 0)
        + (feedback?.getBoundingClientRect().height ?? 0) + 44 + 20);
      const available = Math.max(60, top + height - Math.max(top, element.getBoundingClientRect().top) - reserve - 16);
      const next = `${available}px`;
      if (element.style.getPropertyValue("--notice-available-height") !== next) element.style.setProperty("--notice-available-height", next);
    };
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(element);
    measure();
    const layoutChanged = (event: Event) => {
      const panel = event.target;
      if (!(panel instanceof HTMLElement) || !panel.isConnected || panel !== document.querySelector('.selection-tools[role="dialog"][data-state="open"]')) return;
      measure();
    };
    document.addEventListener("neistra:selection-tools-layout", layoutChanged);
    window.addEventListener("resize", measure);
    window.visualViewport?.addEventListener("resize", measure);
    window.visualViewport?.addEventListener("scroll", measure);
    return () => {
      observer?.disconnect();
      document.removeEventListener("neistra:selection-tools-layout", layoutChanged);
      window.removeEventListener("resize", measure);
      window.visualViewport?.removeEventListener("resize", measure);
      window.visualViewport?.removeEventListener("scroll", measure);
      element.style.removeProperty("--notice-available-height");
    };
  }, [notice, reserveSelectionSpace]);

  useLayoutEffect(() => {
    const element = message.current;
    const refit = () => window.dispatchEvent(new Event("neistra:notice-layout"));
    if (!element) { refit(); return; }
    element.scrollTop = 0;
    const bounds = new ResizeObserver(refit);
    if (root.current) bounds.observe(root.current);
    refit();
    const measure = () => setScrollable(element.scrollHeight > element.clientHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => { observer.disconnect(); bounds.disconnect(); };
  }, [notice]);

  useEffect(() => {
    expired.current = null;
    if (!notice) returnFocus.current = null;
    if (!notice || notice.kind === "error" || notice.lifetime === "persistent") return;
    let active = true;
    const timer = window.setTimeout(() => {
      if (!active) return;
      expired.current = notice;
      if (!root.current?.contains(document.activeElement)) {
        setNotice(current => current === notice ? null : current);
      }
    }, 10_000);
    return () => {
      active = false;
      window.clearTimeout(timer);
      expired.current = null;
    };
  }, [notice, setNotice]);

  if (!notice) return null;
  return <div
    ref={root}
    data-application-notice=""
    className={`notice ${notice.kind}`}
    role={notice.kind === "error" ? "alert" : "status"}
    onFocus={event => {
      if (event.relatedTarget instanceof HTMLElement && !event.currentTarget.contains(event.relatedTarget)) {
        returnFocus.current = event.relatedTarget;
      }
    }}
    onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget) && expired.current === notice) {
        setNotice(current => current === notice ? null : current);
      }
    }}
  >
    <div ref={message} className={`notice-message${scrollable ? " is-scrollable" : ""}`} role={scrollable ? "region" : undefined}
      aria-label={scrollable ? "Message details" : undefined} tabIndex={scrollable ? 0 : undefined}>
      {notice.text}
    </div>
    <button type="button" aria-label="Dismiss message" onClick={() => {
      if (root.current?.contains(document.activeElement)) {
        const previous = returnFocus.current;
        // A modal owns focus while open. Never restore focus behind it.
        const hidden = '[inert], [hidden], [aria-hidden="true"]';
        const dialog = Array.from(document.querySelectorAll<HTMLElement>(
          ':is([role="dialog"], [role="alertdialog"])[aria-modal="true"]:not([data-state="closed"])',
        )).reverse().find(element => !element.closest(hidden));
        const usable = previous?.isConnected && previous !== document.body && !previous.closest(hidden)
          && !previous.matches(":disabled") && (!dialog || dialog.contains(previous));
        const fallback = (dialog ?? document.querySelector(".topbar"))
          ?.querySelector<HTMLElement>('button:not(:disabled):not([aria-disabled="true"])');
        (usable ? previous : fallback)?.focus();
      }
      setNotice(current => current === notice ? null : current);
    }}>Close</button>
  </div>;
}
