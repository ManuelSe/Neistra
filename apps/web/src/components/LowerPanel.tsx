import { DockHeading } from "./WindowFrame";
import type { Notify } from "./ApplicationNotice";
import type { RunNavigation } from "../host/InstalledSetup";
import { basisLabel, displayPoint, usePresentedFrames } from "../trajectory/presented";
import { useQueries } from "@tanstack/react-query";
import { BriefcaseBusiness, ChevronDown, History, TableProperties } from "lucide-react";
import { useMemo } from "react";
import { isCompleteProjection, structureQueryOptions } from "../structures/query";
import type { Project, Selection } from "../api/types";
import { canonicalSelection } from "../selection/selection";
import { HistoryPanel } from "./HistoryPanel";
import { IconButton } from "./IconButton";
import { JobsPanel } from "./JobsPanel";
import { activateTabFromKeyboard } from "./tabKeyboard";
import { currentEntryIndex, selectedAtomRows } from "./selectedAtomRows";

export type LowerPanelTab = "properties" | "history" | "jobs";

interface LowerPanelProps {
  project: Project | undefined;
  selection: Selection;
  onSelection: (selection: Selection) => void;
  tab: LowerPanelTab;
  onTabChange: (tab: LowerPanelTab) => void;
  runs?: RunNavigation;
  onNewJob: () => void;
  onInspectMinimization?: (jobId: string) => void;
  onProjectUpdate: (project: Project) => void;
  onNotice: Notify;
  onCollapse?: () => void;
  assertWritable?: (projectId: string) => void;
  writeBlocked?: boolean;
}

export function LowerPanel({
  project,
  selection,
  onSelection,
  tab,
  onTabChange,
  onNewJob, runs,
  onInspectMinimization,
  onProjectUpdate,
  onNotice,
  onCollapse,
  assertWritable,
  writeBlocked,
}: LowerPanelProps) {
  const entries = useMemo(() => currentEntryIndex(project?.entries.filter(entry => entry.visible) ?? []), [project?.entries]);
  const entryIds = useMemo(
    () => [...new Set(selection.atoms.map(atom => atom.structure_id))].filter(id => entries.has(id)),
    [selection.atoms, entries],
  );
  // As in StructureViewer, a disabled last slot forces the pinned observer
  // to release trailing subscriptions when the selection shrinks.
  const display = usePresentedFrames(project?.id ?? "", project?.entries ?? [],
    tab === "properties" && entryIds.some(id => entries.get(id)?.trajectory));
  const queries = useQueries({
    queries: [
      ...entryIds.map(id => structureQueryOptions(project?.id ?? "", id, entries.get(id)?.current_artifact_id)),
      structureQueryOptions(project?.id ?? "", "", "properties-end"),
    ],
  }).slice(0, entryIds.length);
  const structures = new Map(
    queries.flatMap((query, index) => {
      const entry = entries.get(entryIds[index]);
      return isCompleteProjection(query.data, entryIds[index], entry?.current_artifact_id)
        ? [[query.data.entry_id, query.data.structure] as const] : [];
    }),
  );

  return (
    <section className="panel-content lower-panel" aria-label="Properties and history">
      <DockHeading className="lower-panel-header">
        <div
          className="lower-tabs"
          role="tablist"
          aria-label="Lower panel views"
          onKeyDown={activateTabFromKeyboard}
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "properties"}
            tabIndex={tab === "properties" ? 0 : -1}
            onClick={() => onTabChange("properties")}
          >
            <TableProperties size={15} /> Properties
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "history"}
            tabIndex={tab === "history" ? 0 : -1}
            onClick={() => onTabChange("history")}
          >
            <History size={15} /> History
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "jobs"}
            tabIndex={tab === "jobs" ? 0 : -1}
            onClick={() => onTabChange("jobs")}
          >
            <BriefcaseBusiness size={15} /> Jobs
          </button>
        </div>
        {onCollapse ? (
          <IconButton label="Collapse lower panel" onClick={onCollapse}>
            <ChevronDown size={17} />
          </IconButton>
        ) : null}
      </DockHeading>
      {tab === "jobs" ? (
        <JobsPanel
          project={project}
          assertWritable={assertWritable}
          writeBlocked={writeBlocked}
          runs={runs}
          onNewJob={onNewJob}
          onInspectMinimization={onInspectMinimization}
          onProjectUpdate={onProjectUpdate}
          onNotice={onNotice}
        />
      ) : tab === "history" ? (
        <HistoryPanel project={project} embedded />
      ) : (
        <div className="property-table-wrap" role="region" aria-label="Selected atom properties" tabIndex={0}>
          <table className="property-table">
            <thead>
              <tr>
                <th>Structure</th>
                <th>Index</th>
                <th>Atom</th>
                <th>Element</th>
                <th>Residue</th>
                <th>Chain</th>
                <th>Charge</th>
                <th>X</th>
                <th>Y</th>
                <th>Z</th>
              </tr>
            </thead>
            <tbody>
              {selectedAtomRows(selection, entries, structures).map(({ reference, entry, atom, residue, chain, missingCoordinates }) => {
                const point = displayPoint(display, entry.id, atom.source_index, atom.coordinates);
                return (
                  <tr
                    key={`${reference.structure_id}:${reference.atom_id}`}
                    onClick={() =>
                      onSelection(
                        canonicalSelection([reference], "atom", "inspector"),
                      )
                    }
                  >
                    <td>{entry.name}{point ? basisLabel(display, [reference]) : " · Frame unavailable"}</td>
                    <td>{atom.id}</td>
                    <td>{atom.name}</td>
                    <td>{atom.element}</td>
                    <td>{residue ? `${residue.name} ${residue.author_number ?? residue.label_number ?? residue.id}` : "-"}</td>
                    <td>{chain?.name || "-"}</td>
                    <td>{atom.formal_charge ?? "-"}</td>
                    {atom.coordinates.map((_, index) => (
                      <td key={index}>{missingCoordinates || !point ? "-" : point[index].toFixed(3)}</td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {entryIds.length === 0 ? (
            <p className="empty-label">Select atoms to inspect their properties.</p>
          ) : null}
        </div>
      )}
    </section>
  );
}
