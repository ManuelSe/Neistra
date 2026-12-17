import { useQuery } from "@tanstack/react-query";
import { Atom, ChevronLeft, Dna } from "lucide-react";
import type { ReactNode } from "react";
import type { LigandEdit, LigandEditResult, Project, ProteinEdit, ProteinEditResult, Selection } from "../api/types";
import { isCompleteProjection, structureQueryOptions } from "../structures/query";
import { LigandEditorPanel } from "./LigandEditorPanel";
import { ProteinEditorPanel } from "./ProteinEditorPanel";
import type { MoreEditingDraft } from "./moreEditingDraft";
import "./more-editing-tools.css";

export interface MoreEditingToolsProps {
  project: Project;
  selection: Selection;
  draft: MoreEditingDraft;
  onDraftChange: (draft: MoreEditingDraft) => void;
  busy: boolean;
  onBack: () => void;
  onLigandEdit: (entryId: string, edit: LigandEdit) => Promise<LigandEditResult>;
  onProteinEdit: (entryId: string, edit: ProteinEdit) => Promise<ProteinEditResult>;
  isCurrent?: () => boolean;
  status?: ReactNode;
}

/** Body of the existing Edit container; no portal, independent drawer or API writer. */
export function MoreEditingTools(props: MoreEditingToolsProps) {
  const { project, draft } = props;
  const selected = draft.category === "molecule" ? draft.molecule : draft.protein;
  const entry = project.entries.find(value => value.visible && value.id === selected.entryId
    && (draft.category === "molecule" ? value.structure_type === "ligand" : value.structure_type === "protein" || value.structure_type === "complex"));
  const query = useQuery({ ...structureQueryOptions(project.id, entry?.id ?? "", entry?.current_artifact_id),
    enabled: Boolean(entry?.current_artifact_id) });
  const projection = !query.isError && !query.isPlaceholderData && isCompleteProjection(query.data, entry?.id ?? "", entry?.current_artifact_id) ? query.data : undefined;
  const structures = new Map(projection ? [[projection.entry_id, projection.structure]] : []);
  return <div className="more-editing-tools" role="region" aria-label="More editing tools">
    <button type="button" className="secondary-button" data-edit-back onClick={props.onBack}><ChevronLeft size={16} aria-hidden="true" />Back to Edit</button>
    {props.status}
    <div className="edit-sections" role="group" aria-label="More editing categories">
      <button type="button" aria-pressed={draft.category === "molecule"} onClick={() => props.onDraftChange({ ...draft, category: "molecule" })}><Atom size={15} aria-hidden="true" />Molecule</button>
      <button type="button" aria-pressed={draft.category === "protein"} onClick={() => props.onDraftChange({ ...draft, category: "protein" })}><Dna size={15} aria-hidden="true" />Protein</button>
    </div>
    {query.isError && entry ? <div><p className="inline-error" role="alert">The current target could not load.</p><button type="button" onClick={() => void query.refetch()}>Retry target loading</button></div> : null}
    {draft.category === "molecule" ? <LigandEditorPanel project={project} selection={props.selection} structures={structures}
      busy={props.busy} onEdit={props.onLigandEdit} draft={draft.molecule}
      onDraftChange={molecule => props.onDraftChange({ ...draft, molecule })} isCurrent={props.isCurrent} />
      : <ProteinEditorPanel project={project} selection={props.selection} structures={structures} busy={props.busy}
        onEdit={props.onProteinEdit} draft={draft.protein} onDraftChange={protein => props.onDraftChange({ ...draft, protein })}
        isCurrent={props.isCurrent} showMutation={false} />}
  </div>;
}
