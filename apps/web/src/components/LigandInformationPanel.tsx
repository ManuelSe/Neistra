import { DockHeading } from "./WindowFrame";
import { ChevronRight, Hexagon, X } from "lucide-react";
import { useRef, useState, type ReactNode, type Ref } from "react";
import type { Project } from "../api/types";
import { InspectorReadingBoundary } from "./InspectorReadingBoundary";
import { useInspectorReadingPosition, type InspectorReadingContext } from "./inspectorReadingPosition";
import "./ligand-information-panel.css";

export interface LigandInformationPanelProps {
  project: Project | undefined;
  readingPosition?: InspectorReadingContext;
  children: ReactNode;
  collapseRef?: Ref<HTMLButtonElement>;
  onCollapse?: () => void;
  onClose?: () => void;
}

/** Sole information presenter; scientific controls and their sources remain App-owned. */
export function LigandInformationPanel({ project, readingPosition, children, collapseRef, onCollapse, onClose }: LigandInformationPanelProps) {
  const scrollOwner = useRef<HTMLDivElement>(null);
  const [presentationVisit, changePresentationVisit] = useState(0);
  useInspectorReadingPosition(scrollOwner, readingPosition);
  return <section className="panel-content ligand-information-panel" aria-label="Ligand information panel">
    <DockHeading className="panel-header information-header">
      <div className="information-heading"><Hexagon size={17} aria-hidden="true" /><h2 tabIndex={-1}>Ligand information</h2></div>
      {onClose ? <button type="button" className="information-collapse" aria-label="Close ligand information" title="Close ligand information" onClick={onClose}><X size={18} aria-hidden="true" /></button>
        : onCollapse ? <button ref={collapseRef} type="button" className="information-collapse" aria-label="Collapse ligand information" title="Collapse ligand information" onClick={onCollapse}><ChevronRight size={18} aria-hidden="true" /></button> : null}
    </DockHeading>
    <div className="information-scroll" ref={scrollOwner} data-information-visit={JSON.stringify([project?.id ?? "", presentationVisit])}>
      <InspectorReadingBoundary owner={scrollOwner} context={readingPosition}>
        <div className="information-body"
          onChangeCapture={() => changePresentationVisit(value => value + 1)}
          onClickCapture={event => { if (event.target instanceof Element && event.target.closest("summary")) changePresentationVisit(value => value + 1); }}
          onKeyDownCapture={event => { if ((event.key === "Enter" || event.key === " ") && event.target instanceof Element && event.target.closest("summary")) changePresentationVisit(value => value + 1); }}>
          {!project ? <p className="information-empty">Open a project to view ligand information.</p>
            : project.entries.length === 0 ? <p className="information-empty">Import a structure to view ligand information.</p> : children}
        </div>
      </InspectorReadingBoundary>
    </div>
  </section>;
}
