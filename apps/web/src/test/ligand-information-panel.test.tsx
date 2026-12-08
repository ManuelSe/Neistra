import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode, useLayoutEffect, useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LigandInformationPanel } from "../components/LigandInformationPanel";
import { InspectorContentAnchor } from "../components/InspectorContentAnchor";
import { InspectorPublications } from "../components/inspectorPublications";
import { InspectorReadingSession } from "../components/inspectorReadingPosition";
import { molecularEntry, molecularProject } from "./molecular-fixtures";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const project = molecularProject([molecularEntry("entry", "Ligand", "ligand")]);
function rect(top: number, height = 24): DOMRect {
  return { top, bottom: top + height, left: 0, right: 300, width: 300, height, x: 0, y: top, toJSON: () => ({}) };
}
interface Frame {
  visible: boolean; scope: string; continuityKey: string; pending: boolean; section: boolean; sectionTop: number; controlTop: number;
}
/** Synthetic DOM geometry tests actual commit ownership, not browser layout. */
function setup(strict = false, nested = false) {
  const session = new InspectorReadingSession(), publications = new InspectorPublications();
  let frame: Frame = { visible: true, scope: "project/entry/source1", continuityKey: "project/entry/instance", pending: false, section: true, sectionTop: 450, controlTop: 600 };
  const geometry = { width: 300, height: 400, content: 1200 };
  const initialized = new WeakSet<HTMLElement>();
  function Content(props: Frame) {
    const section = useRef<HTMLElement>(null);
    useLayoutEffect(() => {
      const owner = section.current?.closest<HTMLElement>(".information-scroll");
      if (!owner || initialized.has(owner)) return;
      initialized.add(owner); let top = 0;
      const maximum = () => owner.querySelector("h3") ? Math.max(0, geometry.content - geometry.height) : 76;
      Object.defineProperty(owner, "scrollTop", { configurable: true, get: () => { top = Math.min(top, maximum()); return top; }, set: (value: number) => { top = Math.max(0, Math.min(value, maximum())); } });
      Object.defineProperty(owner, "clientWidth", { configurable: true, get: () => geometry.width });
      Object.defineProperty(owner, "clientHeight", { configurable: true, get: () => geometry.height });
      owner.getBoundingClientRect = () => rect(20, geometry.height);
    }, []);
    const position = (node: HTMLElement | null, top: number, landmark = false) => {
      if (!node) return;
      node.getBoundingClientRect = () => rect(20 + top - (node.closest<HTMLElement>(".information-scroll")?.scrollTop ?? 0));
      if (landmark) node.getClientRects = () => [node.getBoundingClientRect()] as unknown as DOMRectList;
    };
    return <section ref={section}>
      <InspectorContentAnchor scope={props.continuityKey} includeDescendants publications={publications}>
        {props.section ? <><h3 ref={node => position(node, props.sectionTop, true)}>Polarity</h3><p>Current property presentation</p></> : <p>Current information loading</p>}
        <input aria-label="Information control" ref={node => position(node, props.controlTop)} />
        <details><summary>Methods</summary><p>Current details</p></details>
      </InspectorContentAnchor>
    </section>;
  }
  function Host(props: Frame) {
    useLayoutEffect(() => { session.enter(props.scope); }, [props.scope]);
    return <>{props.visible ? <LigandInformationPanel project={project} readingPosition={{ session, scope: props.scope, continuityKey: props.continuityKey,
      isPending: () => props.pending, publications }}><Content {...props} /></LigandInformationPanel> : null}</>;
  }
  const tree = () => {
    const body = <><input aria-label="External control" /><Host {...frame} /></>;
    const wrapped = nested ? <div className="inspector-scroll" data-inspector-visit="outer-legacy">{body}</div> : body;
    return strict ? <StrictMode>{wrapped}</StrictMode> : wrapped;
  };
  const view = render(tree());
  const owner = () => screen.getByRole("region", { name: "Ligand information panel" }).querySelector<HTMLElement>(".information-scroll")!;
  return { ...view, owner, session, publications, geometry, scope: () => frame.scope,
    update: (patch: Partial<Frame>) => { frame = { ...frame, ...patch }; view.rerender(tree()); } };
}

describe("dedicated ligand information presenter", () => {
  it("has one clean heading and no general tool routes or source owner", async () => {
    const collapse = vi.fn(), user = userEvent.setup();
    render(<LigandInformationPanel project={project} onCollapse={collapse}><label>Information field<input /></label></LigandInformationPanel>);
    expect(screen.getByRole("heading", { name: "Ligand information" })).toHaveAttribute("tabindex", "-1");
    expect(screen.getByLabelText("Information field")).toBeVisible();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Inspector|Tools/i })).not.toBeInTheDocument();
    const owner = screen.getByRole("region", { name: "Ligand information panel" }).querySelector(".information-scroll");
    expect(owner).toHaveAttribute("data-information-visit"); expect(owner).not.toHaveAttribute("data-inspector-visit");
    await user.click(screen.getByRole("button", { name: "Collapse ligand information" })); expect(collapse).toHaveBeenCalledOnce();
  });

  it("distinguishes absent project and empty project without restoring project metadata tools", () => {
    const view = render(<LigandInformationPanel project={undefined}><input aria-label="Unexpected child" /></LigandInformationPanel>);
    expect(screen.getByText("Open a project to view ligand information.")).toBeVisible();
    expect(screen.queryByLabelText("Unexpected child")).not.toBeInTheDocument();
    view.rerender(<LigandInformationPanel project={molecularProject([])}><input aria-label="Unexpected child" /></LigandInformationPanel>);
    expect(screen.getByText("Import a structure to view ligand information.")).toBeVisible();
    expect(screen.queryByLabelText("Unexpected child")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it.each([false, true])("restores the actual information owner on responsive remount (StrictMode=%s)", strict => {
    const f = setup(strict); f.owner().scrollTop = 300; fireEvent.scroll(f.owner());
    f.update({ visible: false }); f.update({ visible: true, sectionTop: 700 });
    expect(f.owner().scrollTop).toBe(550);
    expect(f.owner()).toHaveAttribute("data-information-reading-resume", "true");
    expect(f.owner()).toHaveAttribute("data-information-reading-resumed", "true");
    expect(f.owner()).not.toHaveAttribute("data-inspector-reading-resume");
    expect(f.owner()).not.toHaveAttribute("data-inspector-reading-resumed");
  });

  it("observes the information body during a delayed remount and releases its bounded observers", async () => {
    const observed = vi.spyOn(ResizeObserver.prototype, "observe"), disconnected = vi.spyOn(ResizeObserver.prototype, "disconnect");
    const f = setup(); f.owner().scrollTop = 300; fireEvent.scroll(f.owner()); f.update({ visible: false });
    f.update({ visible: true, section: false, pending: true });
    const body = f.owner().querySelector(".information-body");
    expect(observed.mock.calls.some(([node]) => node === body)).toBe(true);
    f.update({ section: true, sectionTop: 650, pending: false });
    await waitFor(() => expect(f.owner().scrollTop).toBe(500));
    const count = disconnected.mock.calls.length; f.update({ visible: false });
    expect(disconnected.mock.calls.length).toBeGreaterThan(count);
  });

  it("keeps connected pre-withholding reading intent through actual information publication", () => {
    const f = setup(); f.owner().scrollTop = 300; fireEvent.scroll(f.owner());
    f.update({ pending: true, section: false }); expect(f.owner().scrollTop).toBe(76); expect(f.session.held(f.scope())).toBe(true);
    f.update({ scope: "project/entry/source2" });
    f.update({ pending: false, section: true, sectionTop: 650 });
    expect(f.owner().scrollTop).toBe(500); expect(f.session.held(f.scope())).toBe(false);
    expect(f.owner()).toHaveAttribute("data-information-reading-resumed", "true");
  });

  it.each(["wheel", "touchStart", "pointerDown", "keyDown", "focusIn"] as const)("yields a pending information hold to %s", event => {
    const f = setup(); f.owner().scrollTop = 300; fireEvent.scroll(f.owner()); f.update({ pending: true, section: false });
    fireEvent[event](f.owner()); expect(f.session.held(f.scope())).toBe(false);
    f.update({ scope: "project/entry/source2", pending: false, section: true, sectionTop: 650 });
    expect(f.owner().scrollTop).toBe(76);
  });

  it("anchors the exact focused information control across source publication without moving external focus", () => {
    const f = setup(); const control = screen.getByLabelText("Information control");
    f.owner().scrollTop = 300; fireEvent.scroll(f.owner()); control.focus();
    const offset = control.getBoundingClientRect().top - f.owner().getBoundingClientRect().top;
    f.update({ scope: "project/entry/source2", sectionTop: 650, controlTop: 850 });
    expect(control).toHaveFocus(); expect(f.owner().scrollTop).toBe(550);
    expect(control.getBoundingClientRect().top - f.owner().getBoundingClientRect().top).toBe(offset);
    const external = screen.getByLabelText("External control"); external.focus();
    act(() => f.publications.publish()); expect(external).toHaveFocus();
  });

  it("does not borrow a legacy visit or outer owner when the information visit is absent", () => {
    const f = setup(false, true), owner = f.owner(), control = screen.getByLabelText("Information control");
    owner.scrollTop = 300; fireEvent.scroll(owner); control.focus();
    delete owner.dataset.informationVisit; owner.dataset.inspectorVisit = "not-an-information-visit";
    f.update({ sectionTop: 650, controlTop: 850 }); expect(owner.scrollTop).toBe(300);
    expect(control).toHaveFocus();
  });

  it("retires the prior presentation visit on deliberate content changes and summary activation", async () => {
    const f = setup(), user = userEvent.setup(); let visit = f.owner().dataset.informationVisit;
    await user.type(screen.getByLabelText("Information control"), "new choice");
    expect(f.owner().dataset.informationVisit).not.toBe(visit); visit = f.owner().dataset.informationVisit;
    await user.click(screen.getByText("Methods")); expect(f.owner().dataset.informationVisit).not.toBe(visit);
  });

  it("does not revive hidden target ABA or change another target's reading position", () => {
    const f = setup(); f.owner().scrollTop = 300; fireEvent.scroll(f.owner()); f.update({ visible: false });
    f.update({ scope: "project/other/source1", continuityKey: "project/other/instance" });
    f.update({ scope: "project/entry/source1", continuityKey: "project/entry/instance", visible: true });
    expect(f.owner().scrollTop).toBe(0); expect(f.owner()).not.toHaveAttribute("data-information-reading-resumed", "true");
  });
});
