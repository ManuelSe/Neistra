import type { TrajectoryCell } from "./trajectoryBox";
import type { ClipAdjustment } from "./clipping";
import type { SurfaceChannel } from "./surface/protocol";
import type { SurfaceIdentity } from "./surface/objects";
import { INTERACTION_KINDS, type InteractionDisplayOptions, type InteractionDisplayState, type InteractionRecord } from "../interactions/types";
import type { SurfaceStatus } from "./surface/runtime";
import type { MovementView } from "../coordinates/interactiveTransform";
import type {
  MolecularProposalGeometry,
  AtomReference,
  CameraState,
  CoordinatePatch,
  SelectionGranularity,
  SurfaceAppearance,
} from "../api/types";
import type {
  MolecularViewer,
  MovementInteraction,
  ViewerSelectionEvent,
  ViewerHover,
  AtomPickLeaseRequest,
  ViewerMeasurementTarget,
  ViewerStructure,
  ViewerMeasurement,
} from "./MolecularViewer";

import { THEME_TOKENS } from "../theme";
import { surfaceIdentityKey } from "./surfaceReconciliation";
import type { SessionCamera } from "../workspacePresentation/types";
import { parseSessionCamera } from "../workspacePresentation/validation";

class LazyMolstarViewer implements MolecularViewer {
  capturePresentation() {
    if (!this.engine?.capturePresentation) throw new Error("The molecular viewer is not ready.");
    return this.engine.capturePresentation();
  }
  private engine: MolecularViewer | undefined;
  private disposed = false;
  private backgroundColor: string = THEME_TOKENS.light["viewer-background"];
  private selection: AtomReference[] = [];
  private pickingGranularity: SelectionGranularity = "atom";
  private movementInteraction: MovementInteraction = "inactive";
  private atomPickLease: { request: AtomPickLeaseRequest; release?: () => void } | undefined;
  private pendingMeasurementTargets: readonly ViewerMeasurementTarget[] = [];
  private modelPreview: MolecularProposalGeometry | null = null;
  private selectionListeners = new Set<(event: ViewerSelectionEvent) => void>();
  private hoverListeners = new Set<(event: ViewerHover | null) => void>();
  private hoverBindings = new Map<(event: ViewerHover | null) => void, () => void>();
  private cameraListeners = new Set<(camera: CameraState) => void>();
  private sessionCameraListeners = new Set<(camera: SessionCamera) => void>();
  private sessionCameraBindings = new Map<(camera: SessionCamera) => void, () => void>();
  private pendingSessionCamera: SessionCamera | null = null;
  private cameraFailureListeners = new Set<(camera: SessionCamera) => void>();
  private drawableListeners = new Set<(drawable: boolean) => void>();
  private drawableBindings = new Map<(drawable: boolean) => void, () => void>();
  private surfaceListeners = new Set<(statuses: SurfaceStatus[]) => void>();
  private interactionListeners = new Set<(state: InteractionDisplayState) => void>();
  private interactionBindings = new Map<(state: InteractionDisplayState) => void, () => void>();
  private pendingInteractions: { records: InteractionRecord[]; options?: InteractionDisplayOptions } | undefined;
  private interactionState: InteractionDisplayState = {
    displayKey: "", sceneGeneration: 0, status: "pending", installedRecordKeys: [],
    countsByKind: Object.fromEntries(INTERACTION_KINDS.map(kind => [kind, 0])) as InteractionDisplayState["countsByKind"],
  };
  private mounted = false;
  private pendingSurfacePreviews = new Map<string, { identity: SurfaceIdentity; appearance: SurfaceAppearance }>();
  private engineUnsubscribers: (() => void)[] = [];

  async mount(target: HTMLElement): Promise<void> {
    const { MolstarEngine } = await import("./MolstarEngine");
    if (this.disposed) return;
    const engine = new MolstarEngine();
    this.engine = engine;
    engine.setBackgroundColor(this.backgroundColor);
    await engine.mount(target);
    if (this.disposed || this.engine !== engine) { engine.dispose(); return; }
    let refusedCamera: SessionCamera | undefined;
    if (this.pendingSessionCamera) {
      try { engine.setSessionCamera(this.pendingSessionCamera); }
      catch { refusedCamera = this.pendingSessionCamera; this.pendingSessionCamera = null; }
    }
    this.engine.setPickingGranularity(this.pickingGranularity);
    this.engine.setSelection(this.selection);
    this.engine.setMovementMode(this.movementInteraction);
    this.engineUnsubscribers = [...this.selectionListeners].map((listener) =>
      this.engine!.subscribeSelection(listener),
    );
    this.engineUnsubscribers.push(...[...this.surfaceListeners].map((listener) => this.engine!.subscribeSurfaces(listener)));
    this.engineUnsubscribers.push(
      ...[...this.cameraListeners].map((listener) =>
        this.engine!.subscribeCamera(listener),
      ),
    );
    this.mounted = true;
    if (this.atomPickLease) this.bindAtomPickLease(this.atomPickLease, engine);
    const measurementTargets = this.pendingMeasurementTargets;
    this.pendingMeasurementTargets = [];
    if (measurementTargets.length) await engine.setMeasurementTargets?.(measurementTargets);
    if (this.disposed || this.engine !== engine) return;
    for (const listener of this.sessionCameraListeners) {
      this.sessionCameraBindings.set(listener, engine.subscribeSessionCamera(listener));
    }
    for (const listener of this.hoverListeners) this.bindHover(listener, engine);
    for (const listener of this.drawableListeners) this.drawableBindings.set(listener, engine.subscribeDrawable(listener));
    for (const listener of this.interactionListeners) this.bindInteractionDisplay(listener, engine);
    if (this.pendingInteractions) await engine.setInteractions(this.pendingInteractions.records, this.pendingInteractions.options);
    if (refusedCamera) for (const listener of this.cameraFailureListeners) listener(structuredClone(refusedCamera));
  }

  setBackgroundColor(cssColor: string): void {
    this.backgroundColor = cssColor;
    this.engine?.setBackgroundColor(cssColor);
  }

  async syncStructures(structures: ViewerStructure[]): Promise<void> {
    const identities = new Set(structures.flatMap(source => source.settings.surface_objects.map(surface =>
      surfaceIdentityKey({ entryId: source.entryId, surfaceId: surface.id }))));
    for (const key of this.pendingSurfacePreviews.keys()) if (!identities.has(key)) this.pendingSurfacePreviews.delete(key);
    const engine = this.engine;
    await engine?.syncStructures(structures);
    if (!engine || this.disposed || engine !== this.engine) return;
    const previews = [...this.pendingSurfacePreviews.values()]; this.pendingSurfacePreviews.clear();
    await Promise.all(previews.map(({ identity, appearance }) => engine.previewSurfaceAppearance(identity, appearance)));
  }

  async setTrajectoryPoints(entryId: string, artifactId: string, owner: AbortSignal, enabled: boolean) {
    const engine = this.engine;
    if (!engine?.setTrajectoryPoints || this.disposed) throw new Error("Viewer unavailable.");
    await engine.setTrajectoryPoints(entryId, artifactId, owner, enabled);
  }

  async presentTrajectoryFrame(entryId: string, artifactId: string, xyz: Float32Array, cell?: TrajectoryCell, signal?: AbortSignal): Promise<void> {
    const engine = this.engine;
    if (!engine?.presentTrajectoryFrame || this.disposed) throw new Error("Viewer unavailable.");
    await engine.presentTrajectoryFrame(entryId, artifactId, xyz, cell, signal);
  }

  replaceStructure(structure: ViewerStructure): Promise<void> {
    return this.engine?.replaceStructure(structure) ?? Promise.resolve();
  }

  applyCoordinatePatch(
    patch: CoordinatePatch,
    mode: "preview" | "commit",
  ): Promise<void> {
    this.retireAtomPickLease("source"); this.pendingMeasurementTargets = [];
    return this.engine?.applyCoordinatePatch(patch, mode) ?? Promise.resolve();
  }

  clearCoordinatePreview(entryId: string): Promise<void> {
    this.retireAtomPickLease("preview"); this.pendingMeasurementTargets = [];
    return this.engine?.clearCoordinatePreview(entryId) ?? Promise.resolve();
  }

  prepareCoordinatePreview(signal: AbortSignal): Promise<void> {
    return this.engine?.prepareCoordinatePreview?.(signal) ?? Promise.resolve();
  }

  setModelPreview(preview: MolecularProposalGeometry | null): Promise<void> {
    if (this.modelPreview !== preview) { this.retireAtomPickLease("preview"); this.pendingMeasurementTargets = []; }
    this.modelPreview = preview;
    return this.engine?.setModelPreview?.(preview) ?? Promise.resolve();
  }

  setSelection(atoms: AtomReference[]): void {
    this.selection = atoms;
    this.engine?.setSelection(atoms);
  }

  setPickingGranularity(granularity: SelectionGranularity): void {
    if (this.pickingGranularity !== granularity) this.retireAtomPickLease("picking-mode");
    this.pickingGranularity = granularity;
    this.engine?.setPickingGranularity(granularity);
  }

  acquireAtomPickLease(request: AtomPickLeaseRequest): () => void {
    if (!request.isCurrent()) return () => {};
    if (this.disposed) { request.onRetire("disposed"); return () => {}; }
    this.retireAtomPickLease("replaced");
    if (this.atomPickLease) { request.onRetire("replaced"); return () => {}; }
    if (!request.isCurrent()) return () => {};
    const lease = { request };
    this.atomPickLease = lease;
    if (this.mounted && this.engine) this.bindAtomPickLease(lease, this.engine);
    return () => { if (this.atomPickLease === lease) this.retireAtomPickLease(); };
  }

  private retireAtomPickLease(reason?: string): void {
    const lease = this.atomPickLease;
    if (!lease) return;
    this.atomPickLease = undefined;
    this.pendingMeasurementTargets = [];
    lease.release?.();
    if (reason) lease.request.onRetire(reason);
  }

  private bindAtomPickLease(lease: { request: AtomPickLeaseRequest; release?: () => void }, engine: MolecularViewer): void {
    if (this.atomPickLease !== lease || this.disposed || !lease.request.isCurrent()) {
      if (this.atomPickLease === lease) this.retireAtomPickLease("stale");
      return;
    }
    if (!engine.acquireAtomPickLease) { this.retireAtomPickLease("unsupported"); return; }
    const isCurrent = () => !this.disposed && this.mounted && this.engine === engine
      && this.atomPickLease === lease && lease.request.isCurrent();
    const release = engine.acquireAtomPickLease({ owner: lease.request.owner, isCurrent,
      onPick: event => { if (isCurrent()) lease.request.onPick(event); },
      onRetire: reason => {
        if (this.atomPickLease === lease && this.engine === engine) this.retireAtomPickLease(reason);
      },
    });
    if (this.atomPickLease === lease) lease.release = release;
    else release();
  }

  setAlignmentTargets(targets: readonly ViewerMeasurementTarget[]): Promise<void> {
    // Only a mounted, current scene can supply alignment pick targets.
    if (this.disposed || !this.mounted || !this.engine?.setAlignmentTargets) return Promise.resolve();
    return this.engine.setAlignmentTargets(targets);
  }

  setMeasurementTargets(targets: readonly ViewerMeasurementTarget[]): Promise<void> {
    if (this.disposed) return Promise.resolve();
    if (targets.length > 4 || targets.some(target => !Number.isInteger(target.index) || target.index < 1 || target.index > 4)
      || new Set(targets.map(target => target.index)).size !== targets.length) return Promise.reject(new Error("Measurement targets require at most four distinct numbered slots."));
    const copied = targets.map(target => ({ ...target, reference: { ...target.reference } }));
    if (!this.mounted || !this.engine) { this.pendingMeasurementTargets = copied; return Promise.resolve(); }
    this.pendingMeasurementTargets = [];
    if (!this.engine.setMeasurementTargets) return targets.length ? Promise.reject(new Error("Measurement target markers are unavailable.")) : Promise.resolve();
    return this.engine.setMeasurementTargets(copied);
  }

  setMeasurements(measurements: ViewerMeasurement[]): Promise<void> {
    return this.engine?.setMeasurements(measurements) ?? Promise.resolve();
  }

  setInteractions(interactions: InteractionRecord[], options?: InteractionDisplayOptions): Promise<void> {
    if (this.disposed) return Promise.resolve();
    this.pendingInteractions = { records: interactions, options };
    this.interactionState = {
      displayKey: options?.displayKey ?? "", sceneGeneration: this.interactionState.sceneGeneration,
      status: "pending", installedRecordKeys: [],
      countsByKind: Object.fromEntries(INTERACTION_KINDS.map(kind => [kind, 0])) as InteractionDisplayState["countsByKind"],
    };
    for (const listener of this.interactionListeners) listener(structuredClone(this.interactionState));
    return this.engine?.setInteractions(interactions, options) ?? Promise.resolve();
  }

  private bindInteractionDisplay(listener: (state: InteractionDisplayState) => void, engine: MolecularViewer): void {
    const release = engine.subscribeInteractionDisplay?.(state => {
      if (this.disposed || this.engine !== engine) return;
      this.interactionState = state;
      listener(structuredClone(state));
    });
    if (release) this.interactionBindings.set(listener, release);
  }

  subscribeInteractionDisplay(listener: (state: InteractionDisplayState) => void): () => void {
    this.interactionListeners.add(listener);
    listener(structuredClone(this.interactionState));
    if (this.mounted && this.engine) this.bindInteractionDisplay(listener, this.engine);
    return () => {
      this.interactionListeners.delete(listener);
      this.interactionBindings.get(listener)?.();
      this.interactionBindings.delete(listener);
    };
  }

  setIsolation(atoms: AtomReference[] | null): Promise<void> {
    return this.engine?.setIsolation(atoms) ?? Promise.resolve();
  }

  getCamera(): CameraState | null {
    return this.engine?.getCamera() ?? null;
  }

  getSessionCamera(): SessionCamera | null {
    return this.engine?.getSessionCamera() ?? (this.pendingSessionCamera ? structuredClone(this.pendingSessionCamera) : null);
  }

  setSessionCamera(value: SessionCamera): void {
    const camera = parseSessionCamera(value);
    if (!camera) throw new Error("The saved camera pose is invalid.");
    if (this.disposed) return;
    this.engine?.setSessionCamera(camera);
    this.pendingSessionCamera = camera;
  }

  subscribeSessionCamera(listener: (camera: SessionCamera) => void): () => void {
    this.sessionCameraListeners.add(listener);
    if (this.mounted && this.engine) this.sessionCameraBindings.set(listener, this.engine.subscribeSessionCamera(listener));
    return () => {
      this.sessionCameraListeners.delete(listener);
      this.sessionCameraBindings.get(listener)?.();
      this.sessionCameraBindings.delete(listener);
    };
  }

  subscribeSessionCameraFailure(listener: (camera: SessionCamera) => void): () => void {
    this.cameraFailureListeners.add(listener);
    return () => this.cameraFailureListeners.delete(listener);
  }

  subscribeDrawable(listener: (drawable: boolean) => void): () => void {
    this.drawableListeners.add(listener);
    if (this.mounted && this.engine) this.drawableBindings.set(listener, this.engine.subscribeDrawable(listener));
    return () => { this.drawableListeners.delete(listener); this.drawableBindings.get(listener)?.(); this.drawableBindings.delete(listener); };
  }

  getMovementView(): MovementView | null {
    return this.engine?.getMovementView() ?? null;
  }
  getLiningOwners(identity: SurfaceIdentity, dependencyKey: string): AtomReference[] {
    if (!this.engine?.getLiningOwners) throw new Error("Wait for the viewer before inspecting a lining.");
    return this.engine.getLiningOwners(identity, dependencyKey);
  }

  getRenderedAtomReferences(): AtomReference[] {
    return this.engine?.getRenderedAtomReferences() ?? [];
  }

  setMovementMode(interaction: MovementInteraction): void {
    if (this.movementInteraction !== interaction) { this.retireAtomPickLease("movement"); this.pendingMeasurementTargets = []; }
    this.movementInteraction = interaction;
    this.engine?.setMovementMode(interaction);
  }

  setCamera(camera: CameraState): void {
    this.engine?.setCamera(camera);
  }

  setCameraMode(mode: CameraState["mode"]): void {
    this.engine?.setCameraMode(mode);
  }

  zoom(factor: number): void {
    this.engine?.zoom(factor);
  }

  focusAtoms(atoms: AtomReference[]): void {
    this.engine?.focusAtoms(atoms);
  }

  adjustClipping(change: ClipAdjustment) {
    return this.engine?.adjustClipping?.(change);
  }

  fitVisible(): void {
    this.engine?.fitVisible();
  }

  subscribeCamera(listener: (camera: CameraState) => void): () => void {
    this.cameraListeners.add(listener);
    const engineUnsubscribe = this.engine?.subscribeCamera(listener);
    return () => {
      this.cameraListeners.delete(listener);
      engineUnsubscribe?.();
    };
  }

  private bindHover(listener: (event: ViewerHover | null) => void, engine: MolecularViewer): void {
    const release = engine.subscribeHover?.(event => {
      if (!this.disposed && this.mounted && this.engine === engine && this.hoverListeners.has(listener)
        && (!engine.getHover || engine.getHover() === event)) listener(event);
    });
    if (release) this.hoverBindings.set(listener, release);
  }

  getHover(): ViewerHover | null {
    return this.disposed || !this.mounted ? null : this.engine?.getHover?.() ?? null;
  }

  subscribeHover(listener: (event: ViewerHover | null) => void): () => void {
    if (this.disposed) { listener(null); return () => {}; }
    this.hoverListeners.add(listener);
    if (this.mounted && this.engine) this.bindHover(listener, this.engine);
    else listener(null);
    return () => {
      this.hoverListeners.delete(listener);
      this.hoverBindings.get(listener)?.(); this.hoverBindings.delete(listener);
    };
  }

  subscribeSelection(listener: (event: ViewerSelectionEvent) => void): () => void {
    this.selectionListeners.add(listener);
    const engineUnsubscribe = this.engine?.subscribeSelection(listener);
    return () => {
      this.selectionListeners.delete(listener);
      engineUnsubscribe?.();
    };
  }

  subscribeSurfaces(listener: (statuses: SurfaceStatus[]) => void): () => void {
    this.surfaceListeners.add(listener);
    const unsubscribe = this.engine?.subscribeSurfaces(listener);
    return () => { this.surfaceListeners.delete(listener); unsubscribe?.(); };
  }
  cancelSurface(entryId: string, channel: SurfaceChannel = "fragment", surfaceId?: string): void { if (surfaceId === undefined) this.engine?.cancelSurface(entryId, channel); else this.engine?.cancelSurface(entryId, channel, surfaceId); }
  retrySurface(entryId: string, channel: SurfaceChannel = "fragment", surfaceId?: string): void { if (surfaceId === undefined) this.engine?.retrySurface(entryId, channel); else this.engine?.retrySurface(entryId, channel, surfaceId); }

  previewSurfaceAppearance(identity: SurfaceIdentity, appearance: SurfaceAppearance | null): Promise<void> {
    if (this.disposed) return Promise.resolve();
    const key = surfaceIdentityKey(identity);
    if (this.engine && this.mounted) {
      this.pendingSurfacePreviews.delete(key);
      return this.engine.previewSurfaceAppearance(identity, appearance);
    }
    if (appearance) this.pendingSurfacePreviews.set(key, { identity: { ...identity }, appearance: { ...appearance } });
    else this.pendingSurfacePreviews.delete(key);
    return Promise.resolve();
  }

  resize(): void {
    this.engine?.resize();
  }

  dispose(): void {
    this.disposed = true;
    this.retireAtomPickLease("disposed"); this.pendingMeasurementTargets = [];
    this.mounted = false;
    for (const release of this.hoverBindings.values()) release();
    this.hoverBindings.clear();
    for (const listener of this.hoverListeners) listener(null);
    this.hoverListeners.clear();
    this.pendingSurfacePreviews.clear();
    this.pendingInteractions = undefined;
    this.interactionState = { ...this.interactionState, status: "pending", installedRecordKeys: [],
      countsByKind: Object.fromEntries(INTERACTION_KINDS.map(kind => [kind, 0])) as InteractionDisplayState["countsByKind"] };
    for (const listener of this.interactionListeners) listener(structuredClone(this.interactionState));
    for (const release of this.interactionBindings.values()) release();
    this.interactionBindings.clear(); this.interactionListeners.clear();
    for (const unsubscribe of this.engineUnsubscribers) unsubscribe();
    this.engineUnsubscribers = [];
    this.selectionListeners.clear();
    this.cameraListeners.clear();
    for (const release of this.sessionCameraBindings.values()) release();
    this.sessionCameraBindings.clear(); this.sessionCameraListeners.clear(); this.pendingSessionCamera = null;
    for (const release of this.drawableBindings.values()) release();
    this.drawableBindings.clear(); this.drawableListeners.clear(); this.cameraFailureListeners.clear();
    this.surfaceListeners.clear();
    this.engine?.dispose();
    this.engine = undefined;
  }
}

export function createMolstarViewer(): MolecularViewer {
  return new LazyMolstarViewer();
}
