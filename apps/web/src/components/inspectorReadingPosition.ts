import { useLayoutEffect, type RefObject } from "react";
import type { InspectorPublications } from "./inspectorPublications";

interface Landmark {
  tag: string;
  text: string;
  occurrence: number;
  offset: number;
}
export interface ReadingPosition { top: number; width: number; height: number; landmark: Landmark | null }
type DisclosureKey = "chemistry" | "values-and-criteria" | "methods-and-limits";
const disclosureKeys = new Set<DisclosureKey>(["chemistry", "values-and-criteria", "methods-and-limits"]);

/** One current presentation visit, independent of molecular or persisted state. */
export class InspectorReadingSession {
  private scope: string | null = null;
  private position: ReadingPosition | null = null;
  private hold: symbol | null = null;
  private disclosureGeneration = 0;
  private disclosureValues = new Map<DisclosureKey, boolean>();

  enter(scope: string) {
    if (scope !== this.scope) {
      this.scope = scope; this.position = null; this.hold = null;
      this.disclosureGeneration++; this.disclosureValues.clear();
    }
  }
  read(scope: string) { return scope === this.scope ? this.position : null; }
  save(scope: string, position: ReadingPosition) {
    if (scope === this.scope && !this.hold) this.position = position;
  }
  retain(scope: string, token: symbol, position: ReadingPosition) {
    if (scope !== this.scope) return false;
    this.hold = token; this.position = position; return true;
  }
  transfer(from: string, to: string, token: symbol) {
    if (from !== this.scope || this.hold !== token) return false;
    if (from !== to) { this.disclosureGeneration++; this.disclosureValues.clear(); }
    this.scope = to; return true;
  }
  held(scope: string) { return scope === this.scope && this.hold !== null; }
  owns(token: symbol) { return this.hold === token; }
  release(token: symbol) { if (this.hold === token) this.hold = null; }
  cancel(scope: string) { if (scope === this.scope) this.hold = null; }
  disclosures(scope: string) {
    // Child layout effects may run just before their owner's next enter(scope).
    const generation = this.disclosureGeneration + (this.scope === scope ? 0 : 1);
    const current = () => this.scope === scope && this.disclosureGeneration === generation;
    return { current, read: () => current() ? new Map(this.disclosureValues) : new Map<DisclosureKey, boolean>(),
      save: (values: ReadonlyMap<DisclosureKey, boolean>) => {
        if (current()) for (const [key, value] of values) if (disclosureKeys.has(key)) this.disclosureValues.set(key, value);
      } };
  }
}

function informationDisclosures(owner: HTMLElement) {
  const found = new Map<DisclosureKey, HTMLDetailsElement>(), duplicate = new Set<DisclosureKey>();
  for (const element of owner.querySelectorAll<HTMLDetailsElement>("details[data-information-disclosure]")) {
    const key = element.dataset.informationDisclosure as DisclosureKey;
    if (!disclosureKeys.has(key) || readingScrollOwner(element) !== owner) continue;
    if (found.has(key)) duplicate.add(key);
    else found.set(key, element);
  }
  for (const key of duplicate) found.delete(key);
  return found;
}

export interface InspectorReadingContext {
  session: InspectorReadingSession;
  scope: string;
  /** Only a continuously mounted presenter may bridge an artifact-only change. */
  continuityKey?: string;
  isPending?: () => boolean;
  publications?: InspectorPublications;
}

/** Reading belongs only to the current information presenter. */
export function readingScrollOwner(node: Element): HTMLElement | null {
  return node.closest<HTMLElement>(".information-scroll");
}
export function readingBodySelector(owner: HTMLElement): string {
  return owner.matches(".information-scroll") ? ".information-body" : ":not(*)";
}
export function readingVisit(owner: HTMLElement): string | undefined {
  return owner.matches(".information-scroll") ? owner.dataset.informationVisit : undefined;
}
export function setReadingMarker(owner: HTMLElement, marker: "resume" | "resumed", value?: boolean): void {
  if (!owner.matches(".information-scroll")) return;
  const key = `informationReading${marker === "resume" ? "Resume" : "Resumed"}`;
  if (value === undefined) delete owner.dataset[key];
  else owner.dataset[key] = value ? "true" : "false";
}

function landmarks(owner: HTMLElement) {
  const counts = new Map<string, number>();
  return Array.from(owner.querySelectorAll<HTMLElement>("h3, h4, dt, legend, label, summary")).flatMap(node => {
    if (node.closest("[hidden], [inert]") || !node.getClientRects().length) return [];
    // A label's first text node excludes option/value text and generated IDs.
    const text = (node.tagName === "LABEL" ? node.firstChild?.textContent : node.textContent)?.trim();
    if (!text) return [];
    const key = JSON.stringify([node.tagName, text]);
    const occurrence = counts.get(key) ?? 0;
    counts.set(key, occurrence + 1);
    return [{ node, tag: node.tagName, text, occurrence }];
  });
}

export function captureInspectorReadingPosition(owner: HTMLElement, preferred?: Landmark | null): ReadingPosition {
  const bounds = owner.getBoundingClientRect();
  const items = landmarks(owner);
  const visible = items.filter(({ node }) => {
    const rect = node.getBoundingClientRect();
    return rect.bottom > bounds.top && rect.top < bounds.bottom;
  });
  // A disclosure can show only its padded edge above the drawing. Prefer
  // the next readable landmark when the summary's center has scrolled out.
  const readable = visible.find(({ node }) => {
    if (node.tagName !== "SUMMARY") return true;
    const rect = node.getBoundingClientRect();
    const center = (rect.top + rect.bottom) / 2;
    return center >= bounds.top && center < bounds.bottom;
  });
  // A zoomed viewport can contain only the ligand drawing. If the previous
  // landmark still has its exact restored offset and no visible text can
  // replace it, preserve its identity for the return to the wider layout.
  const previous = preferred && items.find(item => item.tag === preferred.tag
    && item.text === preferred.text && item.occurrence === preferred.occurrence);
  const stationary = preferred && previous && !visible.length
    && Math.abs(previous.node.getBoundingClientRect().top - bounds.top - preferred.offset) <= 1;
  const anchor = previous && (visible.includes(previous) || stationary) ? previous : readable || visible[0];
  return { top: owner.scrollTop, width: owner.clientWidth, height: owner.clientHeight, landmark: anchor ? {
    tag: anchor.tag, text: anchor.text, occurrence: anchor.occurrence,
    offset: anchor.node.getBoundingClientRect().top - bounds.top,
  } : null };
}

export function inspectorReadingTarget(owner: HTMLElement, bookmark: ReadingPosition) {
  const landmark = bookmark.landmark;
  const anchor = landmark ? landmarks(owner).find(item => item.tag === landmark.tag
    && item.text === landmark.text && item.occurrence === landmark.occurrence) : undefined;
  return { found: !landmark || !!anchor, top: anchor && landmark
    ? owner.scrollTop + anchor.node.getBoundingClientRect().top - owner.getBoundingClientRect().top - landmark.offset
    : bookmark.top };
}

/** Restore only the initial remount; connected updates retain their D190 owner. */
export function useInspectorReadingPosition(
  ref: RefObject<HTMLDivElement | null>, context: InspectorReadingContext | undefined,
) {
  const session = context?.session, scope = context?.scope;
  useLayoutEffect(() => {
    const owner = ref.current;
    if (!owner || !session || scope === undefined) return;
    const bookmark = session.read(scope);
    const disclosures = session.disclosures(scope), waitingDisclosures = disclosures.read();
    const connectedHold = session.held(scope);
    let alive = true;
    let pending = !connectedHold && !!bookmark && bookmark.top > 0;
    let resize: ResizeObserver | undefined, mutations: MutationObserver | undefined, disclosureMutations: MutationObserver | undefined;
    const rememberDisclosures = () => {
      if (alive && owner.isConnected) disclosures.save(new Map(Array.from(informationDisclosures(owner), ([key, element]) => [key, element.open])));
    };
    const stopDisclosures = () => { waitingDisclosures.clear(); disclosureMutations?.disconnect(); };
    const stop = () => { pending = false; resize?.disconnect(); mutations?.disconnect(); };
    const restoreDisclosures = () => {
      if (!alive || !owner.isConnected || !disclosures.current()) { stopDisclosures(); return; }
      for (const [key, element] of informationDisclosures(owner)) if (waitingDisclosures.has(key)) {
        element.open = waitingDisclosures.get(key)!; waitingDisclosures.delete(key);
      }
      if (!waitingDisclosures.size) disclosureMutations?.disconnect();
    };
    const attempt = () => {
      if (!alive || !pending || !bookmark || !owner.isConnected) return;
      if (!disclosures.current()) { stop(); stopDisclosures(); return; }
      restoreDisclosures();
      const { top: target, found } = inspectorReadingTarget(owner, bookmark);
      owner.scrollTop = Math.max(0, target);
      setReadingMarker(owner, "resumed", owner.scrollTop > 0);
      // A disclosure can be absent for the rest of this visit. Restore the
      // available landmark now and retain its offset if that content arrives.
      if (!waitingDisclosures.size && found && Math.abs(owner.scrollTop - Math.max(0, target)) <= 1) {
        stop(); session.save(scope, captureInspectorReadingPosition(owner, bookmark.landmark));
      }
    };
    setReadingMarker(owner, "resumed");
    // Resume intent also covers short loading content that cannot scroll yet.
    // Compact opening focus must remain visible when that content later grows.
    setReadingMarker(owner, "resume", pending);
    // Native uncontrolled disclosures affect landmark geometry, including at top0.
    restoreDisclosures();
    if (waitingDisclosures.size) {
      disclosureMutations = new MutationObserver(() => { restoreDisclosures(); attempt(); });
      disclosureMutations.observe(owner, { childList: true, subtree: true });
    }
    if (pending) {
      attempt();
      if (pending) {
        resize = new ResizeObserver(attempt);
        resize.observe(owner);
        for (const body of owner.querySelectorAll(readingBodySelector(owner))) resize.observe(body);
        mutations = new MutationObserver(attempt);
        mutations.observe(owner, { childList: true, characterData: true, subtree: true });
      }
    } else if (!connectedHold) owner.scrollTop = 0;
    const save = () => {
      if (!alive || !owner.isConnected || !disclosures.current() || pending || session.held(scope)) return;
      const last = session.read(scope);
      // Resizing can emit browser scroll anchoring before the presenter retires.
      // Keep its previous reading point until restoration or deliberate input.
      if (last && (last.width !== owner.clientWidth || last.height !== owner.clientHeight)) return;
      session.save(scope, captureInspectorReadingPosition(owner, last?.top === owner.scrollTop ? last.landmark : undefined));
    };
    const userIntent = () => {
      stop(); stopDisclosures();
      if (!alive || !owner.isConnected || !disclosures.current()) return;
      session.cancel(scope); session.save(scope, captureInspectorReadingPosition(owner)); rememberDisclosures();
    };
    owner.addEventListener("scroll", save);
    owner.addEventListener("toggle", rememberDisclosures, true);
    owner.addEventListener("focusin", userIntent);
    for (const name of ["wheel", "touchstart", "pointerdown", "keydown"] as const) {
      owner.addEventListener(name, userIntent, { capture: true, passive: true });
    }
    return () => {
      const last = session.read(scope);
      // A collapsing host can resize this DOM before React removes its child.
      // Retain the last measured reading geometry instead of that transient reflow.
      const hostChanged = last && (last.width !== owner.clientWidth || last.height !== owner.clientHeight);
      if (disclosures.current()) {
        rememberDisclosures();
        session.save(scope, pending && bookmark ? bookmark : hostChanged ? last
          : captureInspectorReadingPosition(owner, last?.top === owner.scrollTop ? last.landmark : undefined));
      }
      alive = false;
      stop(); stopDisclosures(); owner.removeEventListener("scroll", save);
      owner.removeEventListener("toggle", rememberDisclosures, true);
      owner.removeEventListener("focusin", userIntent);
      for (const name of ["wheel", "touchstart", "pointerdown", "keydown"] as const) {
        owner.removeEventListener(name, userIntent, true);
      }
    };
  }, [ref, session, scope]);
}
