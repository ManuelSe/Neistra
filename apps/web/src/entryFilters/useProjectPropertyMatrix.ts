import { useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { Project } from "../api/types";
import type { LigandInventoryOwner } from "../ligands/inventoryQualification";
import { PROPERTY_REGISTRY_KEY } from "../ligandProperties/context";
import type { DescriptorRegistry } from "../ligandProperties/types";
import { useWorkspaceStore } from "../store/workspace";
import { ProjectPropertyMatrix, type MatrixSnapshot } from "./matrix";

export interface ProjectPropertyMatrixBridge {
  readonly matrix: ProjectPropertyMatrix;
  readonly snapshot: MatrixSnapshot;
}

/** Connect the scientific owner to canonical application state, without acquiring work. */
export function useProjectPropertyMatrix(descriptorIds: readonly string[], inventory: LigandInventoryOwner): ProjectPropertyMatrixBridge {
  const client = useQueryClient();
  const requested = [...new Set(descriptorIds)].sort();
  const owned = useRef<readonly string[]>(Object.freeze(requested));
  if (owned.current.length !== requested.length || requested.some((id, index) => owned.current[index] !== id)) {
    owned.current = Object.freeze(requested);
  }
  const dependencies = owned.current;
  const binding = useMemo(() => {
    // Each client/inventory pair owns its mutable context; a retired pair cannot read a replacement's dependencies.
    const context = { descriptorIds: owned.current };
    const matrix = new ProjectPropertyMatrix(() => {
      const activeProjectId = useWorkspaceStore.getState().activeProjectId;
      return { activeProjectId,
        project: activeProjectId === null ? undefined : client.getQueryData<Project>(["project", activeProjectId]),
        registry: client.getQueryData<DescriptorRegistry>(PROPERTY_REGISTRY_KEY),
        descriptorIds: context.descriptorIds };
    }, proof => inventory.recordSourceFailure(proof));
    return { context, matrix };
  }, [client, inventory]);
  const { matrix } = binding;

  useLayoutEffect(() => {
    const releaseWorkspace = useWorkspaceStore.subscribe((next, previous) => {
      if (next.activeProjectId !== previous.activeProjectId) matrix.observeProjectTransition(next.activeProjectId);
    });
    const releaseCache = client.getQueryCache().subscribe(event => {
      if (event.type !== "added" && event.type !== "updated" && event.type !== "removed") return;
      const key = event.query.queryKey as readonly unknown[];
      const projectId = useWorkspaceStore.getState().activeProjectId;
      const projectChanged = projectId !== null && key.length === 2 && key[0] === "project" && key[1] === projectId;
      const registryChanged = key.length === PROPERTY_REGISTRY_KEY.length
        && PROPERTY_REGISTRY_KEY.every((part, index) => key[index] === part);
      // Removed events still carry their former data. Read canonical cache state through the owner instead.
      if (projectChanged || registryChanged) matrix.reconcile();
    });
    const releaseFailures = inventory.subscribeVerificationFailures(matrix.invalidateSource);
    matrix.activate();
    return () => {
      releaseWorkspace(); releaseCache(); releaseFailures();
      matrix.deactivate();
    };
  }, [client, inventory, matrix]);

  useLayoutEffect(() => {
    binding.context.descriptorIds = dependencies;
    matrix.reconcile();
  }, [binding, dependencies, matrix]);

  const snapshot = useSyncExternalStore(matrix.subscribe, matrix.getSnapshot);
  return useMemo(() => ({ matrix, snapshot }), [matrix, snapshot]);
}
