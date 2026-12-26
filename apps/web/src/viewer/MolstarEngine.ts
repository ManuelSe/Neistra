import { TrajectoryBoxes, type TrajectoryCell } from "./trajectoryBox";
import { adjustSlab, type ClipAdjustment, type Slab } from "./clipping";
import { withoutPickingKeys } from "./pickingShortcuts";
import { DoubleClickSequence, doubleClickExpansion, gestureIndex, proteinResidueTarget } from "../selection/gestures";
import { resolvePickingTarget, type PickingTarget } from "./pickingTargets";
import { applicationHoverBehaviors, markMolecularHover } from "./hover";
import { PluginStateObject } from "molstar/lib/mol-plugin-state/objects";
import { ButtonsType } from "molstar/lib/mol-util/input/input-observer";
import { PluginBehaviors } from "molstar/lib/mol-plugin/behavior";
import { DefaultSelectLociBindings } from "molstar/lib/mol-plugin/behavior/dynamic/representation";
import type { PluginSpec } from "molstar/lib/mol-plugin/spec";
import type { Representation } from "molstar/lib/mol-repr/representation";
import type { InteractivityManager } from "molstar/lib/mol-plugin-state/manager/interactivity";
import { preparePreviewGpu } from "./previewGpu";
import { createModelPreviewRepresentation, modelPreviewColor } from "./modelPreviewGeometry";
import type { MolecularProposalGeometry } from "../api/types";
import { receptorIds } from "../selection/surfaceSources";
import { componentAtomIds } from "../selection/components";
import { canonicalSelection } from "../selection/selection";
import { INTERACTION_KINDS, type InteractionDisplayOptions, type InteractionDisplayState, type InteractionRecord } from "../interactions/types";
import { defaultInteractionAppearance, interactionHasDisplayGeometry, normalizeInteractionAppearance } from "../interactions/styles";
import { interactionRecordKey } from "../interactions/presentation";
import { createInteractionRepresentation } from "./interactionGeometry";
import { SavedMeasurementBatch, savedMeasurementData } from "./savedMeasurementGeometry";
import { InteractionGeometryLimitError, preflightInteractionGeometry } from "./interactionGeometryBudget";
import { filterInteractions } from "../interactions/filter";
import { displayedPocket, movingSurfaceSources } from "./surface/trajectory";
import { createPocketCrop, isolatePocketSurface } from "./surface/pocket";
import { surfaceWireframe } from "./surface/wireframe";
import { SurfaceRuntime, type SurfaceStatus } from "./surface/runtime";
import { SurfaceVisualRegistry, makeSurfacePassive, type SurfaceIdentity } from "./surface/objects";
import { attachSurfaceGeometry, detachSurfaceGeometry, SelectionSurfaceProvider, SelectionSurfaceWireframeProvider, attachSurfaceWireframe, surfaceInput, surfaceDisplayGeometry } from "./surface/visual";
import { SURFACE_PROFILE, surfaceKey, type SurfaceChannel, type SurfaceGeometry } from "./surface/protocol";
import { isHydrogen } from "molstar/lib/mol-repr/structure/visual/util/common";
import { OrderedSet } from "molstar/lib/mol-data/int";
import { Loci } from "molstar/lib/mol-model/loci";
import {
  StructureElement,
  Unit,
  type Model,
  type Structure,
} from "molstar/lib/mol-model/structure";
import {
  Time,
  type Frame,
} from "molstar/lib/mol-model/structure/coordinates/coordinates";
import { Color } from "molstar/lib/mol-util/color";
import { Task } from "molstar/lib/mol-task";
import type { UnitIndex } from "molstar/lib/mol-model/structure/structure/element/util";
import type { PluginUIContext } from "molstar/lib/mol-plugin-ui/context";
import { trajectoryDraw, trajectoryFrame } from "./trajectoryDraw";
import { NeistraViewport } from "./viewport";
import { mountViewerPlugin } from "./mountPlugin";
import { DefaultPluginUISpec } from "molstar/lib/mol-plugin-ui/spec";
import { StateTransforms } from "molstar/lib/mol-plugin-state/transforms";
import { createStructureRepresentationParams } from "molstar/lib/mol-plugin-state/helpers/structure-representation-params";
import { captureSurfaceSync, localChannelSyncChanges, surfaceDefinitionKey, surfaceIdentityKey, surfaceSyncChanges, SurfaceUpdateQueue, type SurfaceSyncSnapshot } from "./surfaceReconciliation";
import type {
  AtomReference,
  CameraState,
  ColorScheme,
  CoordinatePatch,
  Point3D,
  SelectionGranularity,
  SurfaceAppearance,
  SurfaceObject,
} from "../api/types";
import type {
  MolecularViewer,
  MovementInteraction,
  ViewerSelectionEvent,
  ViewerHover,
  ViewerAtomPick,
  AtomPickLeaseRequest,
  ViewerMeasurementTarget,
  ViewerStructure,
  ViewerMeasurement,
  PresentationPointer,
} from "./MolecularViewer";
import {
  isPrimarySelectionActivation,
  selectionModeForModifiers,
  shouldClearSelectionForEmptyPick,
  withCameraNeutralPrimarySelection,
} from "./interaction";
import { selectionColorLayers } from "./selectionColors";
import { nativeChannelAppearance, nativeColorTheme } from "./channelAppearance";
import { representationChannel, representationLayers, visibleRepresentationAtomIds } from "./representationProjection";
import { appendOutline, hiddenDetailAtoms, type OutlineBond, outlineResidues, ResidueOutline, selectedOutlineResidues, type OutlineResidue } from "./residueOutlines";
import { LineRepresentationProvider } from "molstar/lib/mol-repr/structure/representation/line";
import { LineSize } from "./lineSize";
import { THEME_TOKENS } from "../theme";
import type { SessionCamera } from "../workspacePresentation/types";
import { parseSessionCamera, sameSessionCamera } from "../workspacePresentation/validation";
import { drawableRenderObject, nativeCameraState, portableCamera, renderedSceneBounds, sessionCamera } from "./sessionCamera";
import { DefaultCameraFocusOptions } from "molstar/lib/mol-plugin-state/manager/camera";
import type { MovementView } from "../coordinates/interactiveTransform";
import { Binding } from "molstar/lib/mol-util/binding";
import type { Canvas3D, Canvas3DAttribs, Canvas3DProps } from "molstar/lib/mol-canvas3d/canvas3d";
import { authoredBondInput, AuthoredModelBonds, CanonicalStructureBonds } from "./authoredBonds";
import {
  hydrogenDisplayMode,
  molstarRepresentationProfile,
} from "./settings";

// Small mesh spheres reuse the ordinary mesh shader instead of compiling a new
// sphere-impostor pipeline on the first movement of a cartoon/surface-only view.
const movementCueParams = { sizeFactor: 0.3, tryUseImpostor: false, quality: "custom" as const, detail: 0 };

interface LoadedStructure {
  entryId: string;
  structure: Structure;
  atomIds: number[];
  coordinateRef: string;
  structureRef: string;
  baseCoordinates: Map<number, Point3D>;
}

interface MeasurementSourceOwner { generation: number; operation: number }

interface ResidueDisplay {
  representations: Set<Representation.Any>;
  traces: Set<number>;
  outlines: ReadonlyMap<number, OutlineResidue>;
}

interface SurfaceBinding {
  controller: AbortController;
  unregister?: () => void;
  entryId: string;
  surfaceId: string;
  channel: SurfaceChannel;
  definition: string;
  componentRef: string;
  structure: Structure;
  atomIds: number[];
  ids: number[];
  visible: Set<number>;
  isolated: Set<number> | null;
  received: boolean;
  geometry?: SurfaceGeometry;
  mapped?: SurfaceGeometry;
  mappingBytes: number;
  representationRef?: string;
  overpaintRef?: string;
  mode?: SurfaceAppearance["mode"];
  appearance?: SurfaceAppearance;
  installedGeometry?: SurfaceGeometry;
  displayGeometry?: SurfaceGeometry;
  renderedAtoms?: AtomReference[];
  failureMessage?: string;
}

export class MolstarEngine implements MolecularViewer {
  capturePresentation() {
    const canvas = this.mountTarget?.querySelector("canvas");
    if (!canvas?.captureStream || this.disposed) throw new Error("Presentation capture is unavailable.");
    const gl = this.plugin?.canvas3d?.webgl.gl;
    const preserved = gl?.getContextAttributes()?.preserveDrawingBuffer;
    return {
      republish: () => {
        if (!preserved || !gl || this.disposed || gl.canvas !== canvas ||
          this.plugin?.canvas3d?.webgl.gl !== gl || gl.isContextLost()) return;
        // Chromium can mute an unchanged canvas. An empty mask marks a paint
        // without clearing any pixels or requesting another molecular draw.
        gl.clear(0);
      },
      stream: canvas.captureStream(30), refresh: () => this.plugin?.canvas3d?.requestDraw(),
      subscribePointer: (listener: (point: PresentationPointer | null) => void) => {
        const root = this.mountTarget?.parentElement ?? canvas;
        const clear = () => listener(null);
        const move = (event: PointerEvent) => {
          if (!(event.target instanceof Element) || (event.target !== canvas && !event.target.closest("[data-movement-canvas]"))) {
            clear(); return;
          }
          const bounds = canvas.getBoundingClientRect();
          const x = (event.clientX - bounds.left) / bounds.width;
          const y = (event.clientY - bounds.top) / bounds.height;
          listener(Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null);
        };
        const up = (event: PointerEvent) => { if (event.pointerType === "touch") clear(); };
        root.addEventListener("pointermove", move, { passive: true });
        root.addEventListener("pointerleave", clear);
        root.addEventListener("pointerup", up);
        window.addEventListener("blur", clear);
        return () => {
          root.removeEventListener("pointermove", move);
          root.removeEventListener("pointerleave", clear);
          root.removeEventListener("pointerup", up);
          window.removeEventListener("blur", clear);
        };
      },
      subscribeAvailability: (listener: (available: boolean) => void) => {
        const lost = () => listener(false);
        const restored = () => listener(true);
        canvas.addEventListener("webglcontextlost", lost);
        canvas.addEventListener("webglcontextrestored", restored);
        return () => {
          canvas.removeEventListener("webglcontextlost", lost);
          canvas.removeEventListener("webglcontextrestored", restored);
        };
      },
    };
  }
  private disposePlugin: (() => void) | undefined;
  private disposed = false;
  private plugin: PluginUIContext | undefined;
  private backgroundColor: string = THEME_TOKENS.light["viewer-background"];
  // Each caller observes its rejection; later restoration commands must still run.
  private readonly pointOwners = new Map<string, { owner: AbortSignal; enabled: boolean }>();
  private readonly trajectoryBoxes = new TrajectoryBoxes();
  private readonly trajectoryFrames = new Map<string, { artifactId: string; xyz: Float32Array; cell?: TrajectoryCell }>();
  private readonly drawLifetime = new AbortController();
  private syncQueue: Promise<void> = Promise.resolve();
  private generation = 0;
  private boundGeneration = 0;
  private pickingGranularity: SelectionGranularity = "atom";
  private atomPickLease: { request: AtomPickLeaseRequest; generation: number; operation: number } | undefined;
  private consumedAtomPickDispatch = 0;
  private atomPickDispatchSerial = 0;
  private measurementTargets: readonly ViewerMeasurementTarget[] = [];
  private targetOwner: "measurement" | "alignment" = "measurement";
  private measurementTargetEpoch = 0;
  private measurementTargetRefs = new Map<string, { setState(state: { visible: boolean; pickable: boolean }): void }>();
  private pendingSelection: AtomReference[] = [];
  private loaded = new Map<string, LoadedStructure>();
  private models = new Map<Model, { entryId: string; atomIds: number[] }>();
  private listeners = new Set<(event: ViewerSelectionEvent) => void>();
  private cameraListeners = new Set<(camera: CameraState) => void>();
  private retainedSessionCamera: SessionCamera | null = null;
  private nativeRadius = 0.01;
  private sessionCameraListeners = new Set<(camera: SessionCamera) => void>();
  private drawableListeners = new Set<(drawable: boolean) => void>();
  private drawable = false;
  private movementInteraction: MovementInteraction = "inactive";
  private stopInputBoundary: (() => void) | undefined;
  private heldPointers = new Set<number>();
  private ignoredPointers = new Set<number>();
  private ignoredMouseRelease = false;
  private movementCamera: CameraState | null = null;
  private movementBindings: Canvas3DAttribs["trackball"] | null = null;
  private movementTrackball: Canvas3DProps["trackball"] | null = null;
  private mountTarget: HTMLElement | null = null;
  private rebuilding = false;
  private doubleClicks = new DoubleClickSequence();
  private clickSubscription: { unsubscribe(): void } | undefined;
  private hoverSubscription: { unsubscribe(): void } | undefined;
  private stopHoverMarking: (() => void) | undefined;
  private hoverTarget: PickingTarget | null = null;
  private hover: ViewerHover | null = null;
  private hoverListeners = new Set<(event: ViewerHover | null) => void>();
  private hoverSources: { sources: ViewerStructure[]; byEntry: Map<string, ViewerStructure> } | undefined;
  private molecularRepresentationRefs = new WeakMap<Representation.Any, string>();
  private lineEntries = new WeakMap<Representation.Any, string>();
  private cartoonEntries = new WeakMap<Representation.Any, string>();
  private residueDisplay = new Map<string, ResidueDisplay>();
  private selectedResidues = new Map<string, Set<number>>();
  private selectedOutline = new ResidueOutline("Selected residue atoms");
  private hoveredOutline = new ResidueOutline("Hovered residue atoms");
  private hoverNativeLoci: Loci | null = null;
  private hoverCamera: CameraState | null = null;
  private cameraSubscription: { unsubscribe(): void } | undefined;
  private sceneFrameSubscription: { unsubscribe(): void } | undefined;
  private restoreCameraReset: (() => void) | undefined;
  // Installed record IDs; saved representations are canvas-owned, not state cells.
  private measurementRefs: string[] = [];
  private savedMeasurementBatch: SavedMeasurementBatch | undefined;
  private stagedMeasurementBatches = new Set<SavedMeasurementBatch>();
  private measurementEpoch = 0;
  private labelRefs = new Map<string, string[]>();
  private representationComponentRefs = new Map<string, string[]>();
  private structures: ViewerStructure[] = [];
  private pocketPreviewEntries = new Set<string>();
  private coordinatePreviews = new Map<string, Map<number, Point3D>>();
  private measurements: ViewerMeasurement[] = [];
  private interactions: InteractionRecord[] = [];
  private interactionAppearance = defaultInteractionAppearance();
  private interactionDisplayKey = "";
  private interactionGeneration = 0;
  private interactionSourceGeneration = 0;
  private interactionSourceOperation = 0;
  private interactionSourceCompleted = 0;
  private interactionSourceError: string | undefined;
  private interactionPreviewEntries = new Set<string>();
  private interactionDisplayListeners = new Set<(state: InteractionDisplayState) => void>();
  private interactionDisplayState: InteractionDisplayState = {
    displayKey: "", sceneGeneration: 0, status: "pending", installedRecordKeys: [],
    countsByKind: Object.fromEntries(INTERACTION_KINDS.map(kind => [kind, 0])) as InteractionDisplayState["countsByKind"],
  };
  private modelPreview: MolecularProposalGeometry | null = null;
  private modelPreviewRepresentation = createModelPreviewRepresentation(() => modelPreviewColor(this.backgroundColor));
  private interactionRepresentation = createInteractionRepresentation(() => this.interactionAppearance);
  private nonpolarHydrogenIds = new Map<string, Set<number>>();
  private isolation: AtomReference[] | null = null;
  private readonly frameSurfaces = new Map<string, SurfaceIdentity & { sources: string[]; revision: number; definition: string }>();
  private frameSurfaceRevision = 0;
  private surfaces = new SurfaceRuntime();
  private surfaceVisuals = new SurfaceVisualRegistry();
  private surfaceSourceRevisions = new WeakMap<ViewerStructure["normalized"], number>();
  private nextSurfaceSourceRevision = 0;
  private surfaceRefs = new Map<string, string>();
  private movementCueRefs = new Map<string, string>();
  private renderedAtomReferences = new Map<string, AtomReference[]>();
  private surfaceRenderedAtoms = new Map<string, AtomReference[]>();
  private previewRenderedAtoms = new Map<string, AtomReference[]>();
  private previewTargetIds = new Map<string, Set<number>>();
  private surfaceBindings = new Map<string, SurfaceBinding>();
  private surfaceSyncSnapshot: SurfaceSyncSnapshot | undefined;
  private surfaceDefinitions = new Map<string, string>();
  private surfaceUpdates = new SurfaceUpdateQueue();
  private surfacePreviews = new Map<string, { appearance: SurfaceAppearance; canonical: string; definition: string; normalized: ViewerStructure["normalized"] }>();

  async mount(target: HTMLElement): Promise<void> {
    const defaultSpec = DefaultPluginUISpec();
    const mounted = await mountViewerPlugin(target, {
      ...defaultSpec,
      behaviors: this.atomPickBehaviors(applicationHoverBehaviors(withCameraNeutralPrimarySelection(defaultSpec.behaviors, () => this.movementInteraction === "inactive"))),
      canvas3d: {
        ...defaultSpec.canvas3d,
        camera: { ...defaultSpec.canvas3d?.camera, manualReset: true },
        trackball: { ...defaultSpec.canvas3d?.trackball, minDistance: 0, maxDistance: Number.MAX_VALUE,
          autoAdjustMinMaxDistance: { name: "off", params: {} } },
        renderer: {
          ...defaultSpec.canvas3d?.renderer,
          backgroundColor: Color.fromHexStyle(this.backgroundColor),
        },
        transparentBackground: false,
      },
      layout: {
        initial: {
          isExpanded: false,
          showControls: false,
        },
      },
      components: {
        controls: {
          top: "none",
          left: "none",
          right: "none",
          bottom: "none",
        },
        remoteState: "none",
        disableDragOverlay: true,
        hideTaskOverlay: true,
        viewport: { view: NeistraViewport },
      },
    });
    if (this.disposed) {
      mounted.dispose();
      return;
    }
    const plugin = mounted.plugin;
    if (!plugin.canvas3d) { mounted.dispose(); throw new Error("The molecular canvas could not start."); }
    this.disposePlugin = mounted.dispose;
    this.plugin = plugin;
    this.mountTarget = target;
    const surface = target.querySelector("canvas");
    if (surface) {
      surface.tabIndex = 0;
      surface.setAttribute("aria-label", "Molecular viewport");
      surface.setAttribute("aria-keyshortcuts", "A R C S");
    }
    const bindings = plugin.canvas3d.attribs.trackball.bindings;
    plugin.canvas3d.setAttribs({ trackball: { bindings: withoutPickingKeys(bindings) } });
    const initialCamera = plugin.canvas3d?.camera.getSnapshot();
    if (initialCamera) {
      if (this.retainedSessionCamera) this.setSessionCamera(this.retainedSessionCamera);
      else {
        this.retainedSessionCamera = sessionCamera(initialCamera, Math.max(initialCamera.radius, 0.01));
        this.updateCameraBounds();
      }
    }
    if (plugin.canvas3d) {
      const canvas = plugin.canvas3d, requestReset = canvas.requestCameraReset.bind(canvas);
      // Public native navigation (axis helper and Reset key) uses the same
      // immediate ownership as application Fit/Focus. No queued reset may win
      // over navigation made while an asynchronous scene is being installed.
      canvas.requestCameraReset = options => {
        if (this.disposed || this.movementInteraction !== "inactive") return;
        const previous = this.retainedSessionCamera;
        requestReset({ ...options, durationMs: 0 });
        canvas.commit(true);
        const camera = sessionCamera(canvas.camera.getSnapshot());
        if (camera) {
          // The commit observer may already have published this exact reset.
          if (!sameSessionCamera(previous, camera) && sameSessionCamera(this.retainedSessionCamera, camera)) this.setSessionCamera(camera);
          else this.acceptCamera(camera);
        }
      };
      this.restoreCameraReset = () => { canvas.requestCameraReset = requestReset; };
    }
    const inputRoot = target.parentElement ?? target;
    const down = (event: PointerEvent) => {
      if (event.target instanceof Element && (event.target instanceof HTMLCanvasElement
        || event.target.closest(".movement-pointer-surface"))) {
        this.heldPointers.add(event.pointerId);
        this.clearHover();
        if (this.ignoredPointers.size) this.ignoredPointers.add(event.pointerId);
      }
    };
    const up = (event: PointerEvent) => {
      this.heldPointers.delete(event.pointerId);
      const ignored = this.ignoredPointers.delete(event.pointerId);
      // Pointer-up precedes its compatibility mouse-up. Keep that final native
      // click suppressed even when the transaction has already exited.
      if (ignored && event.type === "pointerup" && event.pointerType !== "touch") this.ignoredMouseRelease = true;
    };
    const freshDown = () => {
      // preventDefault on an app-owned pointer can suppress compatibility mouse
      // events entirely. A fresh pointer starts a new sequence, anywhere in UI.
      if (!this.ignoredPointers.size) this.ignoredMouseRelease = false;
    };
    const mouseUp = (event: MouseEvent) => {
      if (!this.ignoredMouseRelease) return;
      this.ignoredMouseRelease = false;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const blockContinuation = (event: Event) => {
      if (!this.ignoredPointers.size) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const blur = () => { this.clearHover(); this.doubleClicks.clear(); this.heldPointers.clear(); this.ignoredPointers.clear(); this.ignoredMouseRelease = false; };
    const doubleClick = (event: MouseEvent) => this.handleDoubleClick(event);
    const resetGesture = () => { this.clearHover(); this.doubleClicks.clear(); };
    const leave = () => this.clearHover();
    const dragSubscription = plugin.canvas3d.input.drag.subscribe(resetGesture);
    const wheelSubscription = plugin.canvas3d.input.wheel.subscribe(resetGesture);
    target.addEventListener("dblclick", doubleClick);
    target.addEventListener("pointerleave", leave);
    inputRoot.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerdown", freshDown, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    window.addEventListener("mouseup", mouseUp, true);
    target.addEventListener("touchmove", blockContinuation, { capture: true, passive: false });
    target.addEventListener("touchstart", blockContinuation, { capture: true, passive: false });
    target.addEventListener("mousedown", blockContinuation, true);
    window.addEventListener("blur", blur);
    this.stopInputBoundary = () => {
      dragSubscription.unsubscribe();
      wheelSubscription.unsubscribe();
      target.removeEventListener("dblclick", doubleClick);
      target.removeEventListener("pointerleave", leave);
      inputRoot.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerdown", freshDown, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      window.removeEventListener("mouseup", mouseUp, true);
      target.removeEventListener("touchmove", blockContinuation, true);
      target.removeEventListener("touchstart", blockContinuation, true);
      target.removeEventListener("mousedown", blockContinuation, true);
      window.removeEventListener("blur", blur);
      blur();
    };
    plugin.representation.structure.themes.sizeThemeRegistry.add(LineSize);
    plugin.representation.structure.registry.add(SelectionSurfaceProvider);
    plugin.representation.structure.registry.add(SelectionSurfaceWireframeProvider);
    this.setBackgroundColor(this.backgroundColor);
    const highlightManager = plugin.managers.interactivity.lociHighlights;
    const markHover: Parameters<typeof highlightManager.addProvider>[0] = ({ loci }, action) => {
      const representations = [...plugin.state.data.cells.values()].flatMap(cell =>
        PluginStateObject.Molecule.Structure.Representation3D.is(cell.obj) ? [cell.obj.data.repr] : []);
      markMolecularHover(representations, this.surfaceVisuals, loci, action, (target, marker) => plugin.canvas3d?.mark(target, marker));
    };
    highlightManager.addProvider(markHover);
    this.stopHoverMarking = () => highlightManager.removeProvider(markHover);
    this.hoverSubscription = plugin.behaviors.interaction.hover.subscribe(({ current, buttons }) => {
      if (buttons !== ButtonsType.Flag.None || this.heldPointers.size || plugin.isBusy || this.rebuilding
        || this.boundGeneration !== this.generation || this.movementInteraction !== "inactive"
        || this.surfaceVisuals.isManaged(current.repr) || Loci.isEmpty(current.loci)) {
        this.clearHover(); return;
      }
      // Modifier changes can replay a cached hit after its representation was
      // replaced while the canonical model remained bound.
      const ref = current.repr && this.molecularRepresentationRefs.get(current.repr);
      if (ref !== undefined) {
        const owner = plugin.state.data.cells.get(ref)?.obj;
        if (!PluginStateObject.Molecule.Structure.Representation3D.is(owner) || owner.data.repr !== current.repr) {
          this.clearHover(); return;
        }
      }
      // Raw atom feedback is independent of the expanded highlighting target.
      // It must update within a chain without rematerializing chain membership.
      this.updateHover(current.loci, current.repr);
      const granularity = this.effectivePickingGranularity;
      const nativeLoci = granularity === "residue" ? null : Loci.normalize(current.loci,
        granularity === "atom" ? "element" : granularity, true);
      // Compare native membership before materializing canonical reference sets
      // for repeated Atom/Chain/Structure hits. Residues use indexed app targets.
      if (nativeLoci && this.hoverNativeLoci && Loci.areEqual(nativeLoci, this.hoverNativeLoci)) return;
      const target = this.pickingTarget(current.loci);
      if (!target.atoms.length) { this.clearHover(); return; }
      this.hoverNativeLoci = nativeLoci;
      if (this.hoverTarget?.key === target.key) return;
      const loci = this.lociFor(target.atoms);
      if (!loci) { this.clearHover(); return; }
      this.hoverTarget = target;
      this.hoverCamera = this.getCamera();
      highlightManager.highlightOnly({ loci }, false);
    });
    this.clickSubscription = plugin.behaviors.interaction.click.subscribe(event => this.handleClick(event));
    let gestureCamera = JSON.stringify(plugin.canvas3d.camera.getSnapshot());
    let publishedCamera: CameraState | null = null;
    this.cameraSubscription = plugin.canvas3d.camera.changed.subscribe(() => {
      const snapshot = plugin.canvas3d!.camera.getSnapshot();
      const nextGestureCamera = JSON.stringify(snapshot);
      // Projection jitter emits native camera events without moving the camera.
      if (nextGestureCamera !== gestureCamera) {
        this.doubleClicks.clear();
        gestureCamera = nextGestureCamera;
      }
      if (this.movementCamera && ["position", "target", "up"].some(key =>
        (snapshot[key as "position"] as number[]).some((value, axis) => value !== this.movementCamera![key as "position"][axis]))) {
        const locked = parseSessionCamera({ ...this.movementCamera, fov: this.retainedSessionCamera?.fov ?? snapshot.fov });
        if (locked) this.setSessionCamera(locked);
      }
      const camera = this.getCamera();
      this.captureSessionCamera();
      // Mol* multisampling changes projection jitter on every marked frame.
      // Only application camera changes invalidate a stable molecular hover.
      if (this.hoverCamera && camera && JSON.stringify(this.hoverCamera) !== JSON.stringify(camera)) this.clearHover();
      if (camera && JSON.stringify(publishedCamera) !== JSON.stringify(camera)) {
        publishedCamera = camera;
        for (const listener of this.cameraListeners) listener(camera);
      }
    });
    // The native commit cadence runs even when sub-epsilon control changes do
    // not redraw. Sampling it retains the exact final pose without another loop.
    this.sceneFrameSubscription = plugin.canvas3d.commited.subscribe(() => this.observeCameraFrame());
  }

  private handleDoubleClick(event: MouseEvent): void {
    if (this.atomPickLease) { this.doubleClicks.clear(); return; }
    if (!(event.target instanceof HTMLCanvasElement) || this.boundGeneration !== this.generation
      || this.rebuilding || this.movementInteraction !== "inactive" || this.pickingGranularity !== "atom"
      || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) {
      this.doubleClicks.clear(); return;
    }
    const expanded = this.doubleClicks.take();
    if (expanded) this.emit({ atoms: expanded.selection.atoms, granularity: expanded.selection.granularity,
      mode: "replace", pick: { atoms: expanded.pick, kind: "double", shift: false } });
  }

  private handleClick({ current, button, modifiers }: InteractivityManager.ClickEvent): void {
    if (isPrimarySelectionActivation(button) && this.consumeAtomPick(current)) return;
    if (this.boundGeneration !== this.generation || this.rebuilding || this.movementInteraction !== "inactive" || !isPrimarySelectionActivation(button)) { this.doubleClicks.clear(); return; }
    const mode = selectionModeForModifiers(modifiers);
    if (this.surfaceHitIgnored(current.repr)) {
      this.doubleClicks.clear(); return;
    }
    if (Loci.isEmpty(current.loci)) {
      this.doubleClicks.clear();
      if (shouldClearSelectionForEmptyPick(mode)) {
        this.pendingSelection = [];
        this.emit({
          atoms: [],
          granularity: this.pickingGranularity,
          mode: "replace",
        });
      }
      return;
    }
    const references = this.pickingTarget(current.loci).atoms;
    if (!references.length) { this.doubleClicks.clear(); return; }
    const pickedAtoms = this.referencesFromLoci(current.loci);
    this.doubleClicks.record(mode === "replace" && this.pickingGranularity === "atom"
      ? doubleClickExpansion(pickedAtoms, this.structures) : null);
    this.emit({
      atoms: references,
      granularity: this.pickingGranularity,
      mode,
      pick: { atoms: pickedAtoms, kind: "single", shift: modifiers.shift },
    });
  }

  private get effectivePickingGranularity(): SelectionGranularity {
    return this.atomPickLease ? "atom" : this.pickingGranularity;
  }

  private atomPickBehaviors(behaviors: PluginSpec.Behavior[]): PluginSpec.Behavior[] {
    return behaviors.map(behavior => {
      if (behavior.transformer !== PluginBehaviors.Representation.SelectLoci) return behavior;
      const existing: unknown = behavior.defaultParams;
      const defaults = existing && typeof existing === "object" ? existing : {};
      const supplied = (defaults as { bindings?: Partial<typeof DefaultSelectLociBindings> }).bindings;
      const selectionBindings = { ...DefaultSelectLociBindings, ...supplied };
      const bindings = Object.fromEntries(Object.entries(selectionBindings).map(([key, binding]) => [key, {
        action: binding.action, description: binding.description,
        // The pinned PD.Value retains these objects; guard the actual event,
        // retaining the selection marking provider and all navigation bindings.
        get triggers() { return guarded() ? [] : binding.triggers; },
      }]));
      const guarded = () => this.atomPickLease !== undefined || this.consumedAtomPickDispatch !== 0;
      return { ...behavior, defaultParams: { ...defaults, bindings } };
    });
  }

  acquireAtomPickLease(request: AtomPickLeaseRequest): () => void {
    if (!request.isCurrent()) return () => {};
    if (this.disposed || !this.plugin) {
      request.onRetire(this.disposed ? "disposed" : "not-ready"); return () => {};
    }
    this.retireAtomPickLease("replaced");
    if (this.atomPickLease) { request.onRetire("replaced"); return () => {}; }
    if (!request.isCurrent()) return () => {};
    const lease = { request, generation: this.generation, operation: this.interactionSourceOperation };
    this.atomPickLease = lease;
    this.doubleClicks.clear(); this.clearHover();
    return () => {
      if (this.atomPickLease !== lease) return;
      this.atomPickLease = undefined;
      this.doubleClicks.clear(); this.clearHover();
    };
  }

  private retireAtomPickLease(reason: string): void {
    const lease = this.atomPickLease;
    if (!lease) return;
    this.atomPickLease = undefined;
    this.doubleClicks.clear(); this.clearHover();
    lease.request.onRetire(reason);
  }

  private sourceReadyForAtomPicking(): boolean {
    return !this.disposed && Boolean(this.plugin) && !this.plugin?.isBusy && !this.rebuilding
      && this.boundGeneration === this.generation && this.interactionSourceGeneration === this.generation
      && !this.interactionSourceError && this.interactionSourceCompleted === this.interactionSourceOperation
      && this.movementInteraction === "inactive" && !this.modelPreview && !this.coordinatePreviews.size
      && !this.interactionPreviewEntries.size;
  }

  private drawableReference(reference: AtomReference, source: ViewerStructure): boolean {
    return source.entryId === reference.structure_id
      && source.normalized.atoms.some(atom => atom.id === reference.atom_id)
      && (this.renderedAtomReferences.get(source.entryId)?.some(atom => atom.atom_id === reference.atom_id) ?? false);
  }

  private rawAtomPick(loci: Loci): ViewerAtomPick | null {
    if (!this.sourceReadyForAtomPicking() || !StructureElement.Loci.is(loci) || loci.elements.length !== 1) return null;
    const element = loci.elements[0];
    if (!Unit.isAtomic(element.unit) || OrderedSet.size(element.indices) !== 1) return null;
    const mapping = this.models.get(element.unit.model);
    const unitIndex = OrderedSet.getAt(element.indices, 0);
    const sourceIndex = element.unit.model.atomicHierarchy.atomSourceIndex.value(element.unit.elements[unitIndex]);
    const atomId = mapping?.atomIds[sourceIndex];
    if (!mapping || atomId === undefined) return null;
    const source = this.structures.find(item => item.entryId === mapping.entryId);
    const reference = { structure_id: mapping.entryId, atom_id: atomId };
    if (!source?.artifactId || source.atomIds[sourceIndex] !== atomId || !this.drawableReference(reference, source)) return null;
    return { reference, source, sceneGeneration: this.generation, sourceOperation: this.interactionSourceOperation };
  }

  private consumeAtomPick(current: InteractivityManager.ClickEvent["current"]): boolean {
    const lease = this.atomPickLease;
    if (!lease) return false;
    // Keep later native subscribers blocked for this same synchronous dispatch,
    // even if rejecting the pick retires its lease before their turn.
    const dispatch = ++this.atomPickDispatchSerial;
    this.consumedAtomPickDispatch = dispatch;
    queueMicrotask(() => { if (this.consumedAtomPickDispatch === dispatch) this.consumedAtomPickDispatch = 0; });
    this.doubleClicks.clear();
    if (!lease.request.isCurrent() || lease.generation !== this.generation || lease.operation !== this.interactionSourceOperation) {
      this.retireAtomPickLease("stale"); return true;
    }
    if (this.surfaceHitIgnored(current.repr)) return true;
    const event = this.rawAtomPick(current.loci);
    if (event && this.atomPickLease === lease && lease.request.isCurrent()) lease.request.onPick(event);
    return true;
  }

  setMeasurementTargets(targets: readonly ViewerMeasurementTarget[]): Promise<void> {
    if (targets.length > 4 || targets.some(target => !Number.isInteger(target.index) || target.index < 1 || target.index > 4)
      || new Set(targets.map(target => target.index)).size !== targets.length) return Promise.reject(new Error("Measurement targets require at most four distinct numbered slots."));
    return this.setNumberedTargets("measurement", targets);
  }

  setAlignmentTargets(targets: readonly ViewerMeasurementTarget[]): Promise<void> {
    if (targets.length > 256 || targets.some(target => !Number.isInteger(target.index) || target.index < 1 || target.index > 128)
      || new Set(targets.map(t => JSON.stringify([t.reference.structure_id, t.index]))).size !== targets.length)
      return Promise.reject(new Error("Alignment markers require distinct pair numbers per entry."));
    return this.setNumberedTargets("alignment", targets);
  }

  private setNumberedTargets(owner: "measurement" | "alignment", targets: readonly ViewerMeasurementTarget[]): Promise<void> {
    // A retiring draft must never erase a different tool's newly acquired labels.
    if (!targets.length && this.targetOwner !== owner) return Promise.resolve();
    this.targetOwner = owner;
    const qualified = this.sourceReadyForAtomPicking() ? targets.filter(target => {
      const source = this.structures.find(item => item.entryId === target.reference.structure_id);
      return source?.artifactId && source.artifactId === target.source.artifactId && source.normalized === target.source.normalized
        && source.settings === target.source.settings && this.drawableReference(target.reference, source);
    }) : [];
    if (qualified.length === this.measurementTargets.length && qualified.every((target, index) => {
      const old = this.measurementTargets[index];
      return old.index === target.index && old.reference.structure_id === target.reference.structure_id
        && old.reference.atom_id === target.reference.atom_id && old.source.artifactId === target.source.artifactId
        && old.source.normalized === target.source.normalized && old.source.settings === target.source.settings;
    })) return this.syncQueue;
    this.retireMeasurementTargets();
    this.measurementTargets = qualified.map(target => ({ ...target, reference: { ...target.reference } }));
    const epoch = this.measurementTargetEpoch;
    this.syncQueue = this.syncQueue.catch(() => undefined).then(() => this.applyMeasurementTargets(epoch));
    return this.syncQueue;
  }

  private retireMeasurementTargets(): void {
    this.measurementTargetEpoch++;
    this.measurementTargets = [];
    const refs = [...this.measurementTargetRefs.keys()];
    for (const representation of this.measurementTargetRefs.values()) representation.setState({ visible: false, pickable: false });
    this.measurementTargetRefs.clear();
    if (refs.length) this.plugin?.canvas3d?.requestDraw();
    if (!refs.length || this.disposed) return;
    this.syncQueue = this.syncQueue.catch(() => undefined).then(() => this.removeMeasurementTargetRefs(refs));
  }

  private async removeMeasurementTargetRefs(refs: readonly string[]): Promise<void> {
    const plugin = this.plugin;
    if (!plugin || this.disposed) return;
    const present = refs.filter(ref => plugin.state.data.cells.has(ref));
    if (!present.length) return;
    const update = plugin.state.data.build();
    for (const ref of present) update.delete(ref);
    await update.commit();
  }

  private async applyMeasurementTargets(epoch: number): Promise<void> {
    const plugin = this.plugin;
    const generation = this.generation, operation = this.interactionSourceOperation;
    const current = () => this.plugin === plugin && epoch === this.measurementTargetEpoch
      && generation === this.generation && operation === this.interactionSourceOperation && this.sourceReadyForAtomPicking();
    if (!plugin || !current()) return;
    for (const target of this.measurementTargets) {
      if (!current()) return;
      const source = this.structures.find(item => item.entryId === target.reference.structure_id);
      if (!source || source.artifactId !== target.source.artifactId || source.normalized !== target.source.normalized
        || source.settings !== target.source.settings || !this.drawableReference(target.reference, source)) continue;
      const loci = this.lociFor([target.reference]);
      if (!loci) continue;
      const result = await plugin.managers.structure.measurement.addLabel(loci, { visualParams: { customText: String(target.index) } });
      if (!result) continue;
      const representation = result.representation.obj?.data.repr;
      if (!current()) {
        representation?.setState({ visible: false, pickable: false });
        if (!this.disposed && this.plugin === plugin) plugin.canvas3d?.requestDraw();
        await this.removeMeasurementTargetRefs([result.selection.ref]);
        return;
      }
      if (!representation) { await this.removeMeasurementTargetRefs([result.selection.ref]); continue; }
      representation.setState({ pickable: false });
      this.measurementTargetRefs.set(result.selection.ref, representation);
    }
    plugin.canvas3d?.requestDraw();
  }

  private retireMeasurementAcquisition(reason: string): void {
    this.retireMeasurementTargets();
    this.retireAtomPickLease(reason);
  }

  setBackgroundColor(cssColor: string): void {
    this.backgroundColor = cssColor;
    if (this.modelPreview) void this.setModelPreview(this.modelPreview).catch(() => undefined);
    this.plugin?.canvas3d?.setProps({
      renderer: { backgroundColor: Color.fromHexStyle(cssColor) },
      transparentBackground: false,
    });
    this.refreshSelectedOutline();
  }

  syncStructures(structures: ViewerStructure[]): Promise<void> {
    const snapshot = captureSurfaceSync(structures, this.isolation);
    const currentScene = this.plugin && !this.rebuilding && this.boundGeneration === this.generation
      && this.interactionSourceGeneration === this.generation && !this.interactionSourceError
      && this.interactionSourceCompleted === this.interactionSourceOperation;
    const changes = currentScene ? surfaceSyncChanges(this.surfaceSyncSnapshot, snapshot) : undefined;
    const artifactChanged = structures.some((source, index) => source.artifactId !== this.structures[index]?.artifactId);
    const localChanges = changes === undefined && currentScene && !artifactChanged && !this.modelPreview
      && !this.coordinatePreviews.size && !this.interactionPreviewEntries.size && !this.pocketPreviewEntries.size
      ? localChannelSyncChanges(this.surfaceSyncSnapshot, snapshot) : undefined;
    if (changes === undefined || changes.length || artifactChanged) {
      this.retireMeasurementAcquisition("source");
    }
    if (changes === undefined || artifactChanged) this.retireSavedMeasurements();
    this.pruneSurfacePreviews(structures);
    this.surfaceSyncSnapshot = snapshot;
    this.surfaceDefinitions = new Map(snapshot.entries.flatMap(entry => [...entry.surfaces].map(([surfaceId, state]) =>
      [surfaceIdentityKey({ entryId: entry.entryId, surfaceId }), state.definition] as const)));
    for (const [id, frame] of this.trajectoryFrames) {
      if (!structures.some(item => item.entryId === id && item.artifactId === frame.artifactId)) {
        this.pointOwners.delete(id);
        this.trajectoryFrames.delete(id);
        this.trajectoryBoxes.remove(this.plugin?.canvas3d, id);
      }
    }
    for (const [key, surface] of this.frameSurfaces) {
      if (this.surfaceDefinitions.get(key) !== surface.definition || surface.sources.some(id => !this.trajectoryFrames.has(id))) {
        this.frameSurfaces.delete(key);
      }
    }
    this.structures = structures;
    if (changes !== undefined) {
      for (const identity of changes) {
        const binding = this.findSurfaceBinding(identity);
        const current = this.surfaceObject(identity);
        if (binding && (!current || !current.surface.visible || binding.definition !== this.surfaceDefinitions.get(surfaceIdentityKey(identity)))) {
          binding.controller.abort(); binding.unregister?.();
          this.surfaces.remove(identity.entryId, binding.channel, identity.surfaceId);
        }
      }
      return Promise.all(changes.map(identity => this.scheduleSurfaceUpdate(identity))).then(async () => {
        if (!artifactChanged) return;
        this.syncQueue = this.syncQueue.catch(() => undefined).then(() => this.applyMeasurements());
        await this.syncQueue;
      });
    }
    this.clearHover();
    this.doubleClicks.clear();
    // The generation invalidates retired visual hits immediately, even if the
    // serialized rebuild waits. Camera navigation retains its existing owner.
    if (!localChanges) {
      this.surfaces.retain(new Set(structures.flatMap(item => item.settings.surface_objects
        .map(surface => surfaceKey(item.entryId, surface.source.kind, surface.id)))));
      for (const binding of this.surfaceBindings.values()) { binding.controller.abort(); binding.unregister?.(); }
      this.surfaceBindings.clear();
      this.surfaceVisuals.clearVisuals();
      this.movementCueRefs.clear();
      this.renderedAtomReferences.clear();
      this.surfaceRenderedAtoms.clear();
    }
    const generation = ++this.generation;
    const sourceOperation = this.beginInteractionSourceUpdate("pending");
    this.syncQueue = this.syncQueue.catch(() => undefined).then(async () => {
      const plugin = this.plugin;
      if (!plugin || generation !== this.generation) return;
      const current = () => !this.disposed && this.plugin === plugin && generation === this.generation;
      let sourceInstalled = false;
      let publishMeasurements: void | (() => void) = undefined;
      this.rebuilding = true;
      try {
        if (localChanges) {
          const refs = [...localChanges].flatMap(id => [
            ...(this.representationComponentRefs.get(id) ?? []), ...(this.labelRefs.get(id) ?? []),
          ]).filter(ref => plugin.state.data.cells.has(ref));
          if (refs.length) {
            const update = plugin.state.data.build();
            for (const ref of refs) update.delete(ref);
            await update.commit({ revertOnError: true });
          }
          if (!current()) return;
        } else {
          this.trajectoryBoxes.clear(plugin.canvas3d);
          await plugin.clear();
          if (!current()) return;
          this.surfaceRefs.clear();
          this.measurementRefs = [];
          this.labelRefs.clear();
          this.representationComponentRefs.clear();
          this.loaded.clear();
          this.nonpolarHydrogenIds.clear();
          this.models.clear();
          this.residueDisplay.clear();
        }
        for (const structure of structures) {
          if (!current()) return;
          if (structure.normalized.atoms.length === 0) continue;
          if (localChanges) {
            if (!localChanges.has(structure.entryId)) continue;
            const loaded = this.loaded.get(structure.entryId);
            if (!loaded) throw new Error(`Missing display source for ${structure.label}.`);
            await this.addRepresentations(structure, loaded.structureRef, loaded.structure);
          } else {
            await this.loadStructure(structure);
          }
          if (!current()) return;
          await this.addStructureLabels(structure);
          if (!current()) return;
        }
        this.applySelection();
        if (!current()) return;
        await this.applyModelPreview();
        if (!current()) return;
        publishMeasurements = await this.applyMeasurements({ generation, operation: sourceOperation });
        if (!current()) { publishMeasurements?.(); return; }
        this.commitScene();
        if (!current()) { publishMeasurements?.(); return; }
        this.boundGeneration = generation;
        this.interactionSourceGeneration = generation;
        this.interactionSourceError = undefined;
        this.completeInteractionSourceUpdate(sourceOperation);
        publishMeasurements?.();
        sourceInstalled = true;
        if (!current()) return;
        await this.applyInteractions();
      } catch (error: unknown) {
        if (!sourceInstalled) this.failInteractionSourceUpdate(sourceOperation, generation, plugin, error);
        throw error;
      } finally {
        // Also release a prepared off-canvas batch if scene finalization throws.
        publishMeasurements?.();
        this.rebuilding = false;
      }
    });
    return this.syncQueue;
  }

  replaceStructure(structure: ViewerStructure): Promise<void> {
    const structures = this.structures.map((current) =>
      current.entryId === structure.entryId ? structure : current,
    );
    if (!structures.some((current) => current.entryId === structure.entryId)) {
      structures.push(structure);
    }
    return this.syncStructures(structures);
  }

  setSelection(atoms: AtomReference[]): void {
    this.pendingSelection = atoms;
    this.applySelection();
  }

  applyCoordinatePatch(
    patch: CoordinatePatch,
    mode: "preview" | "commit",
  ): Promise<void> {
    this.clearHover();
    if (mode === "preview") this.interactionPreviewEntries.add(patch.entry_id);
    const sourceGeneration = this.generation;
    const sourceOperation = this.beginInteractionSourceUpdate(mode === "preview" ? "paused" : "pending");
    this.syncQueue = this.syncQueue.catch(() => undefined).then(async () => {
      const plugin = this.plugin;
      if (!plugin || this.disposed || sourceGeneration !== this.generation) return;
      const current = () => !this.disposed && this.plugin === plugin && sourceGeneration === this.generation;
      let sourceCompleted = false;
      try {
        const loaded = this.loaded.get(patch.entry_id);
        if (mode === "preview" && !this.coordinatePreviews.has(patch.entry_id)) {
          this.previewRenderedAtoms.set(patch.entry_id, this.getRenderedAtomReferences().filter(atom => atom.structure_id === patch.entry_id));
          this.previewTargetIds.set(patch.entry_id, new Set(patch.atom_ids));
        }
        if (patch.atom_ids.length !== patch.coordinates.length) throw new Error("Invalid coordinate patch.");
        // A current artifact-keyed application sync may already contain this commit.
        // Do not invalidate geometry again (or create a spurious seed revision).
        if (mode === "commit" && !this.pocketPreviewEntries.has(patch.entry_id) &&
          !this.coordinatePreviews.has(patch.entry_id)) {
          const changed = new Map(patch.atom_ids.map((id, index) => [id, patch.coordinates[index]]));
          const differs = (a: Point3D | undefined, b: Point3D) => !a || a.some((value, axis) => value !== b[axis]);
          const moleculeChanged = loaded && patch.atom_ids.some((id, index) => differs(loaded.baseCoordinates.get(id), patch.coordinates[index]));
          const seedChanged = this.pocketSurfaces().some(({ pocket }) => pocket.seeds.some(seed =>
            seed.reference.structure_id === patch.entry_id && changed.has(seed.reference.atom_id) &&
            differs(seed.coordinates, changed.get(seed.reference.atom_id)!)));
          if (!moleculeChanged && !seedChanged) {
            this.completeInteractionSourceUpdate(sourceOperation);
            sourceCompleted = true;
            await this.applyMeasurements();
            if (!current()) return;
            await this.applyInteractions();
            return;
          }
        }

        if (mode === "preview") this.pocketPreviewEntries.add(patch.entry_id);
        else this.pocketPreviewEntries.delete(patch.entry_id);
        const dependents = this.pocketSurfaces().filter(({ entryId, pocket }) => entryId === patch.entry_id ||
          pocket.seeds.some(seed => seed.reference.structure_id === patch.entry_id));
        for (const dependent of dependents) {
          await this.detachSurface(dependent.entryId, dependent.surfaceId);
          if (!current()) return;
          this.surfaces.remove(dependent.entryId, "pocket", dependent.surfaceId);
          if (mode === "preview") {
            const label = this.structures.find(item => item.entryId === dependent.entryId)?.label ?? "Surface";
            this.surfaces.request(dependent.entryId, "pocket", label, "preview-paused", null, () => {}, undefined, dependent.surfaceId);
            this.surfaces.markHidden(dependent.entryId, "pocket", dependent.surfaceId, "Paused during coordinate preview");
          }
        }
        if (mode === "commit") {
          const changed = new Map(patch.atom_ids.map((id, index) => [id, patch.coordinates[index]]));
          this.structures = this.structures.map(source => ({ ...source, pockets: Object.fromEntries(
            Object.entries(source.pockets ?? {}).map(([id, pocket]) => [id, { ...pocket,
              seeds: pocket.seeds.map(seed => seed.reference.structure_id === patch.entry_id && changed.has(seed.reference.atom_id)
                ? { ...seed, coordinates: [...changed.get(seed.reference.atom_id)!] as Point3D } : seed),
              dependencyKey: dependents.some(item => item.entryId === source.entryId && item.surfaceId === id)
                ? JSON.stringify([pocket.dependencyKey, patch.entry_id, patch.artifact_id]) : pocket.dependencyKey,
            }])
          ) }));
        }
        if (!loaded) {
          if (mode === "commit") {
            this.previewRenderedAtoms.delete(patch.entry_id);
            this.previewTargetIds.delete(patch.entry_id);
          }
          if (mode === "commit") for (const item of dependents) await this.prepareSurface(item.entryId, item.surfaceId);
          if (!current()) return;
          this.completeInteractionSourceUpdate(sourceOperation);
          sourceCompleted = true;
          await this.applyMeasurements();
          return;
        }
        if (
          patch.atom_ids.length !== patch.coordinates.length ||
          patch.atom_ids.some((atomId) => !loaded.baseCoordinates.has(atomId))
        ) {
          throw new Error("The coordinate patch does not match the loaded structure.");
        }
        const coordinates = new Map(
          [...loaded.baseCoordinates].map(([atomId, point]) => [
            atomId,
            [...point] as Point3D,
          ]),
        );
        patch.atom_ids.forEach((atomId, index) => {
          coordinates.set(atomId, [...patch.coordinates[index]] as Point3D);
        });
        await this.detachSurface(patch.entry_id);
        if (!current()) return;
        for (const surface of this.structures.find(item => item.entryId === patch.entry_id)?.settings.surface_objects ?? []) {
          this.surfaces.remove(patch.entry_id, surface.source.kind, surface.id);
        }
        const firstPreview = mode === "preview" && !this.coordinatePreviews.has(patch.entry_id);
        const hadPreview = this.coordinatePreviews.has(patch.entry_id);
        if (firstPreview) {
          for (const surface of this.structures.find(item => item.entryId === patch.entry_id)?.settings.surface_objects ?? []) {
            this.surfaces.request(patch.entry_id, surface.source.kind, surface.name, "preview-paused", null, () => {}, undefined, surface.id);
            this.surfaces.markHidden(patch.entry_id, surface.source.kind, surface.id, "Paused during coordinate preview");
          }
        }
        if (mode === "preview") this.coordinatePreviews.set(patch.entry_id, coordinates);
        else { this.coordinatePreviews.delete(patch.entry_id); this.interactionPreviewEntries.delete(patch.entry_id); }
        if (mode === "commit") {
          loaded.baseCoordinates = coordinates;
          // Local visibility/isolation rebuilds must use the latest authoritative patch.
          // Clone the disposable input; never mutate the application's query objects.
          this.structures = this.structures.map((source) => source.entryId !== patch.entry_id ? source : {
            ...source, normalized: { ...source.normalized, atoms: source.normalized.atoms.map((atom) => ({
              ...atom, coordinates: coordinates.get(atom.id) ?? atom.coordinates,
            })) },
          });
        }
        await this.updateCoordinates(loaded, coordinates);
        if (!current()) return;
        const source = this.structures.find(item => item.entryId === patch.entry_id);
        if (firstPreview && source) await this.addMovementCue(source, loaded);
        if (mode === "commit") {
          if (hadPreview && source) await this.restorePreviewRepresentations(source);
          await this.prepareSurfaces(patch.entry_id);
          for (const item of dependents) if (item.entryId !== patch.entry_id) await this.prepareSurface(item.entryId, item.surfaceId);
        }
        if (!current()) return;
        this.completeInteractionSourceUpdate(sourceOperation);
        sourceCompleted = true;
        await this.applyMeasurements();
      } catch (error: unknown) {
        if (!sourceCompleted) this.failInteractionSourceUpdate(sourceOperation, sourceGeneration, plugin, error);
        throw error;
      } finally {
        if (current()) this.completeInteractionSourceUpdate(sourceOperation);
      }
    });
    return this.syncQueue;
  }

  clearCoordinatePreview(entryId: string): Promise<void> {
    this.clearHover();
    const sourceGeneration = this.generation;
    const sourceOperation = this.beginInteractionSourceUpdate("paused");
    this.syncQueue = this.syncQueue.catch(() => undefined).then(async () => {
      const plugin = this.plugin;
      if (!plugin || this.disposed || sourceGeneration !== this.generation) return;
      const current = () => !this.disposed && this.plugin === plugin && sourceGeneration === this.generation;
      let sourceCompleted = false;
      try {
        this.coordinatePreviews.delete(entryId);
        this.interactionPreviewEntries.delete(entryId);
        this.pocketPreviewEntries.delete(entryId);
        const loaded = this.loaded.get(entryId);
        if (!loaded) {
          this.previewRenderedAtoms.delete(entryId);
          this.previewTargetIds.delete(entryId);
        }
        if (loaded) {
          await this.detachSurface(entryId);
          if (!current()) return;
          await this.updateCoordinates(loaded, loaded.baseCoordinates);
          if (!current()) return;
          const source = this.structures.find(item => item.entryId === entryId);
          if (source) await this.restorePreviewRepresentations(source);
          await this.prepareSurfaces(entryId);
        }
        for (const item of this.pocketSurfaces()) {
          if (item.entryId !== entryId && item.pocket.seeds.some(seed => seed.reference.structure_id === entryId)) {
            await this.detachSurface(item.entryId, item.surfaceId);
            await this.prepareSurface(item.entryId, item.surfaceId);
          }
        }
        if (!current()) return;
        this.completeInteractionSourceUpdate(sourceOperation);
        sourceCompleted = true;
        await this.applyMeasurements();
        if (!current()) return;
        await this.applyInteractions();
      } catch (error: unknown) {
        if (!sourceCompleted) this.failInteractionSourceUpdate(sourceOperation, sourceGeneration, plugin, error);
        throw error;
      } finally {
        if (current()) this.completeInteractionSourceUpdate(sourceOperation);
      }
    });
    return this.syncQueue;
  }

  prepareCoordinatePreview(signal: AbortSignal): Promise<void> {
    const gpu = this.plugin?.canvas3d?.webgl;
    return gpu ? preparePreviewGpu(gpu, signal) : Promise.resolve();
  }

  setPickingGranularity(granularity: SelectionGranularity): void {
    if (this.pickingGranularity !== granularity) { this.retireMeasurementAcquisition("picking-mode"); this.clearHover(); this.doubleClicks.clear(); }
    this.pickingGranularity = granularity;
  }

  setMeasurements(measurements: ViewerMeasurement[]): Promise<void> {
    // Camera notifications can rerender the owner without changing measurements.
    // Rebuilding those same objects would restore the camera and repeat the cycle.
    if (JSON.stringify(measurements) === JSON.stringify(this.measurements)) return this.syncQueue;
    this.measurements = measurements;
    this.retireSavedMeasurements();
    this.syncQueue = this.syncQueue.catch(() => undefined).then(async () => {
      await this.applyMeasurements();
      this.commitScene();
    });
    return this.syncQueue;
  }

  setModelPreview(preview: MolecularProposalGeometry | null): Promise<void> {
    const changed = this.modelPreview !== preview;
    if (changed) {
      this.retireMeasurementAcquisition("preview"); this.clearHover();
      this.retireSavedMeasurements();
    }
    this.modelPreview = preview;
    if (changed) this.refreshSelectedOutline();
    if (!preview) this.plugin?.canvas3d?.remove(this.modelPreviewRepresentation);
    this.syncQueue = this.syncQueue.catch(() => undefined).then(async () => {
      await this.applyModelPreview();
      if (changed && !this.modelPreview) await this.applyMeasurements();
    });
    return this.syncQueue;
  }

  private async applyModelPreview(): Promise<void> {
    const canvas = this.plugin?.canvas3d;
    const preview = this.modelPreview;
    if (!canvas) return;
    if (!preview) { canvas.remove(this.modelPreviewRepresentation); return; }
    await this.modelPreviewRepresentation.createOrUpdate({ alpha: 0.85, ignoreLight: true }, preview).run();
    if (this.modelPreview !== preview) return;
    this.modelPreviewRepresentation.setState({ pickable: false, markerActions: 0 });
    canvas.add(this.modelPreviewRepresentation);
  }

  setInteractions(interactions: InteractionRecord[], options?: InteractionDisplayOptions): Promise<void> {
    this.interactions = interactions;
    this.interactionDisplayKey = options?.displayKey ?? "";
    this.interactionAppearance = normalizeInteractionAppearance(options?.appearance);
    const generation = this.invalidateInteractionDisplay("pending");
    this.syncQueue = this.syncQueue.catch(() => undefined).then(() => this.applyInteractions(generation));
    return this.syncQueue;
  }

  subscribeInteractionDisplay(listener: (state: InteractionDisplayState) => void): () => void {
    this.interactionDisplayListeners.add(listener);
    listener(structuredClone(this.interactionDisplayState));
    return () => this.interactionDisplayListeners.delete(listener);
  }

  private publishInteractionDisplay(status: InteractionDisplayState["status"], records: InteractionRecord[] = [], error?: string): void {
    const countsByKind = Object.fromEntries(INTERACTION_KINDS.map(kind => [kind, 0])) as InteractionDisplayState["countsByKind"];
    for (const record of records) countsByKind[record.kind]++;
    this.interactionDisplayState = {
      displayKey: this.interactionDisplayKey, sceneGeneration: this.generation, status,
      installedRecordKeys: records.map(interactionRecordKey), countsByKind, ...(error ? { error } : {}),
    };
    for (const listener of this.interactionDisplayListeners) listener(structuredClone(this.interactionDisplayState));
  }

  private invalidateInteractionDisplay(status: "pending" | "paused"): number {
    this.interactionGeneration++;
    if (this.interactions.length || this.interactionDisplayState.installedRecordKeys.length) {
      this.plugin?.canvas3d?.remove(this.interactionRepresentation);
    }
    this.publishInteractionDisplay(this.coordinatePreviews.size || this.interactionPreviewEntries.size ? "paused" : status);
    return this.interactionGeneration;
  }

  private beginInteractionSourceUpdate(status: "pending" | "paused"): number {
    this.retireMeasurementAcquisition(status === "paused" ? "preview" : "source");
    this.retireSavedMeasurements();
    const operation = ++this.interactionSourceOperation;
    this.selectedOutline.clear();
    this.hoveredOutline.clear();
    this.invalidateInteractionDisplay(status);
    return operation;
  }

  private completeInteractionSourceUpdate(operation: number): void {
    this.interactionSourceCompleted = Math.max(this.interactionSourceCompleted, operation);
    this.refreshSelectedOutline();
  }

  private failInteractionSourceUpdate(operation: number, generation: number, plugin: PluginUIContext, error: unknown): void {
    if (this.disposed || this.plugin !== plugin || this.generation !== generation) return;
    this.interactionSourceGeneration = -1;
    this.retireSavedMeasurements();
    const reason = error instanceof Error ? ` ${error.message}` : "";
    this.interactionSourceError = `Molecular display unavailable. Reload the workspace to retry.${reason}`;
    this.completeInteractionSourceUpdate(operation);
    this.plugin.canvas3d?.remove(this.interactionRepresentation);
    if (operation === this.interactionSourceOperation) this.publishInteractionDisplay("error", [], this.interactionSourceError);
  }

  private async applyInteractions(expectedGeneration = this.interactionGeneration): Promise<void> {
    const plugin = this.plugin;
    const canvas = plugin?.canvas3d;
    if (this.disposed || !canvas || expectedGeneration !== this.interactionGeneration) return;
    const sceneGeneration = this.generation;
    const interactions = this.interactions;
    const current = () => !this.disposed && this.plugin === plugin && this.plugin?.canvas3d === canvas
      && expectedGeneration === this.interactionGeneration && sceneGeneration === this.generation && interactions === this.interactions;
    if (this.interactionSourceCompleted === this.interactionSourceOperation && this.interactionSourceError) {
      this.publishInteractionDisplay("error", [], this.interactionSourceError);
      return;
    }
    if (this.coordinatePreviews.size || this.interactionPreviewEntries.size) {
      canvas.remove(this.interactionRepresentation);
      this.publishInteractionDisplay("paused");
      return;
    }
    if (this.interactionSourceGeneration !== this.generation || this.interactionSourceCompleted !== this.interactionSourceOperation) {
      this.publishInteractionDisplay("pending");
      return;
    }
    try {
      const types = [...new Set(interactions.map(record => record.kind))];
      const visible = filterInteractions(interactions, { types, intra: true, inter: true }, this.structures, this.isolation, this.nonpolarHydrogenIds)
        .filter(interactionHasDisplayGeometry);
      preflightInteractionGeometry(visible);
      if (!visible.length) {
        canvas.remove(this.interactionRepresentation);
        this.publishInteractionDisplay("ready");
        return;
      }
      await this.interactionRepresentation.createOrUpdate({ sizeFactor: 2.5 }, visible).run();
      if (!current() || this.coordinatePreviews.size || this.interactionPreviewEntries.size) {
        if (this.disposed) this.interactionRepresentation.destroy();
        return;
      }
      this.interactionRepresentation.setState({ pickable: false, markerActions: 0 });
      canvas.add(this.interactionRepresentation);
      this.publishInteractionDisplay("ready", visible);
    } catch (error: unknown) {
      if (!current()) { if (this.disposed) this.interactionRepresentation.destroy(); return; }
      canvas.remove(this.interactionRepresentation);
      this.publishInteractionDisplay("error", [], error instanceof Error ? error.message : "Interaction markers could not be displayed.");
      // Admission refusal belongs to this display receipt; molecular and
      // measurement acknowledgments must not inherit it through the queue.
      if (error instanceof InteractionGeometryLimitError) return;
      throw error;
    }
  }

  async setIsolation(atoms: AtomReference[] | null): Promise<void> {
    const next = atoms === null ? null : canonicalSelection(atoms).atoms.map(atom => ({ ...atom }));
    const previous = this.isolation === null ? null : canonicalSelection(this.isolation).atoms;
    if (next === null && previous === null || next !== null && previous !== null && next.length === previous.length
      && next.every((atom, index) => atom.structure_id === previous[index].structure_id && atom.atom_id === previous[index].atom_id)) {
      await this.syncQueue.catch(() => undefined);
      return;
    }
    this.isolation = next;
    this.invalidateInteractionDisplay("pending");
    await this.syncQueue.catch(() => undefined);
    await this.syncStructures(this.structures);
  }

  getCamera(): CameraState | null {
    const camera = this.getSessionCamera();
    return camera ? portableCamera(camera) : null;
  }

  getSessionCamera(): SessionCamera | null {
    if (this.movementInteraction === "transform" && this.movementCamera) {
      return parseSessionCamera({ ...this.movementCamera,
        fov: this.retainedSessionCamera?.fov ?? this.plugin?.canvas3d?.camera.state.fov });
    }
    return this.readNativeSessionCamera();
  }

  private readNativeSessionCamera(): SessionCamera | null {
    const snapshot = this.plugin?.canvas3d?.camera.getSnapshot();
    if (!snapshot) return this.retainedSessionCamera ? structuredClone(this.retainedSessionCamera) : null;
    const radius = snapshot.radius === this.nativeRadius ? this.retainedSessionCamera?.radius ?? snapshot.radius : snapshot.radius;
    return sessionCamera(snapshot, radius) ?? (this.retainedSessionCamera ? structuredClone(this.retainedSessionCamera) : null);
  }

  subscribeSessionCamera(listener: (camera: SessionCamera) => void): () => void {
    this.sessionCameraListeners.add(listener);
    return () => this.sessionCameraListeners.delete(listener);
  }

  subscribeDrawable(listener: (drawable: boolean) => void): () => void {
    this.drawableListeners.add(listener); listener(this.drawable);
    return () => this.drawableListeners.delete(listener);
  }

  private captureSessionCamera(): void {
    if (this.movementInteraction === "transform") {
      if (this.movementCamera) {
        const locked = parseSessionCamera({ ...this.movementCamera,
          fov: this.retainedSessionCamera?.fov ?? this.plugin?.canvas3d?.camera.state.fov });
        if (locked && !sameSessionCamera(this.readNativeSessionCamera(), locked)) this.setSessionCamera(locked);
      }
      return;
    }
    const camera = this.getSessionCamera();
    if (camera && !sameSessionCamera(camera, this.retainedSessionCamera)) {
      this.retainedSessionCamera = structuredClone(camera);
      for (const listener of this.sessionCameraListeners) listener(structuredClone(camera));
    }
  }

  private observeCameraFrame(): void {
    if (this.disposed) return;
    this.captureSessionCamera();
    const canvas = this.plugin?.canvas3d;
    const drawable = Boolean(canvas && canvas.getRenderObjects().some(object =>
      !this.trajectoryBoxes.owns(object) && !this.selectedOutline.owns(object) && !this.hoveredOutline.owns(object) && drawableRenderObject(object))
      && canvas.camera.viewport.width > 0 && canvas.camera.viewport.height > 0);
    if (drawable !== this.drawable) {
      this.drawable = drawable;
      for (const listener of this.drawableListeners) listener(drawable);
    }
  }

  private cameraRenderObjects(canvas: Canvas3D) {
    return canvas.getRenderObjects().filter(object =>
      !this.trajectoryBoxes.owns(object) && !this.selectedOutline.owns(object) && !this.hoveredOutline.owns(object));
  }

  setSessionCamera(value: SessionCamera): void {
    const camera = parseSessionCamera(value);
    if (!camera) throw new Error("The saved camera pose is invalid.");
    const canvas = this.plugin?.canvas3d;
    const state = canvas ? nativeCameraState(camera, renderedSceneBounds(this.cameraRenderObjects(canvas)), canvas.camera.viewport, canvas.camera.scale) : undefined;
    this.retainedSessionCamera = structuredClone(camera);
    if (state && canvas) {
      this.nativeRadius = state.radius;
      canvas.camera.setState(state, 0);
      canvas.requestDraw();
    }
  }

  private updateCameraBounds(): void {
    // A native focus gesture can precede camera.changed. Retain its logical
    // radius before replacing the native radius with derived clipping bounds.
    this.captureSessionCamera();
    const canvas = this.plugin?.canvas3d, camera = this.getSessionCamera();
    if (!canvas || !camera) return;
    const state = nativeCameraState(camera, renderedSceneBounds(this.cameraRenderObjects(canvas)), canvas.camera.viewport, canvas.camera.scale);
    this.nativeRadius = state.radius;
    // Preserve the latest native position/orientation even during asynchronous
    // installation. Only disposable clipping fields depend on scene contents.
    canvas.camera.setState({ radius: state.radius, radiusMax: state.radiusMax,
      minNear: state.minNear, minFar: state.minFar, clipFar: state.clipFar }, 0);
  }

  private acceptCamera(camera: SessionCamera): void {
    this.setSessionCamera(camera);
    for (const listener of this.sessionCameraListeners) listener(structuredClone(camera));
    for (const listener of this.cameraListeners) listener(portableCamera(camera));
  }

  getMovementView(): MovementView | null {
    const camera = this.getCamera();
    const snapshot = this.plugin?.canvas3d?.camera.getSnapshot();
    const height = this.mountTarget?.getBoundingClientRect().height ?? 0;
    return camera && snapshot && height > 0 ? { camera, height, fov: snapshot.fov } : null;
  }
  getLiningOwners(identity: SurfaceIdentity, dependencyKey: string): AtomReference[] {
    const binding = this.findSurfaceBinding(identity);
    const current = this.surfaceObject(identity);
    const pocket = current?.source.pockets?.[identity.surfaceId];
    const geometry = binding?.installedGeometry;
    if (!binding?.representationRef || !this.surfaceBindingCurrent(binding)
      || !pocket || pocket.unavailable || pocket.dependencyKey !== dependencyKey
      || !geometry?.indices.length || geometry.evidence.pocketProfile !== "pocket-v2") {
      throw new Error("Wait for the current lining to finish rendering.");
    }
    const seedEntry = pocket.seeds[0].reference.structure_id;
    const visible = new Set(this.renderedAtomReferences.get(seedEntry)?.map(atom => atom.atom_id));
    if (!pocket.seeds.some(seed => visible.has(seed.reference.atom_id))) {
      throw new Error("Show the captured ligand before inspecting this lining.");
    }
    const owners = new Set<number>();
    for (const index of geometry.indices) owners.add(geometry.atomIds[geometry.groups[index]]);
    return [...owners].map(atom_id => ({ structure_id: identity.entryId, atom_id }));
  }

  getRenderedAtomReferences(): AtomReference[] {
    const references = [...this.renderedAtomReferences.values(), ...this.surfaceRenderedAtoms.values()].flat();
    return [...new Map(references.map(atom => [`${atom.structure_id}:${atom.atom_id}`, atom])).values()];
  }

  setMovementMode(interaction: MovementInteraction): void {
    if (interaction !== this.movementInteraction) this.retireMeasurementAcquisition("movement");
    this.clearHover();
    this.doubleClicks.clear();
    const canvas = this.plugin?.canvas3d;
    if (!canvas) return;
    if (interaction === this.movementInteraction) {
      if (interaction !== "inactive") {
        this.releaseNavigationKeys();
        this.endNavigationGesture();
        if (interaction === "transform") this.movementCamera = this.getCamera();
      }
      return;
    }
    const previous = this.movementInteraction;
    if (previous === "inactive") {
      this.movementBindings = structuredClone(canvas.attribs.trackball);
      this.movementTrackball = structuredClone(canvas.props.trackball);
    }
    // Suppress selection/focus before terminating native input. Public DOM end
    // events reset Mol*'s observer; no private controls or camera implementation.
    this.movementInteraction = interaction === "inactive" ? previous : interaction;
    this.releaseNavigationKeys();
    this.endNavigationGesture();
    this.movementCamera = interaction === "transform" ? this.getCamera() : null;
    this.movementInteraction = interaction;
    if (interaction === "inactive") {
      if (this.movementBindings) canvas.setAttribs({ trackball: this.movementBindings });
      if (this.movementTrackball) canvas.setProps({ trackball: this.movementTrackball });
      this.movementBindings = null;
      this.movementTrackball = null;
      return;
    }
    const bindings = interaction === "camera" ? this.movementBindings!.bindings
      : Object.fromEntries(Object.keys(this.movementBindings!.bindings).map(key => [key, Binding.Empty])) as Canvas3DAttribs["trackball"]["bindings"];
    canvas.setAttribs({ trackball: { bindings } });
    canvas.setProps({ trackball: { staticMoving: true, animate: { name: "off", params: {} } } });
  }

  private endNavigationGesture() {
    if (!this.heldPointers.size) return;
    this.heldPointers.forEach(pointer => this.ignoredPointers.add(pointer));
    window.dispatchEvent(new MouseEvent("mouseup", { clientX: -100000, clientY: -100000, buttons: 0 }));
    this.mountTarget?.querySelector("canvas")?.dispatchEvent(new Event("touchend", { bubbles: true }));
  }

  private releaseNavigationKeys() {
    // Release while current native bindings still match, including camera exit.
    // Mol* accepts keyboard events from body/canvas; window targets are ignored.
    const bindings = this.plugin?.canvas3d?.attribs.trackball.bindings;
    if (!bindings) return;
    for (const binding of Object.values(bindings)) {
      for (const trigger of binding.triggers) {
        if (!trigger.code) continue;
        document.body.dispatchEvent(new KeyboardEvent("keyup", {
          bubbles: true,
          code: trigger.code,
          ctrlKey: trigger.modifiers?.control, shiftKey: trigger.modifiers?.shift,
          altKey: trigger.modifiers?.alt, metaKey: trigger.modifiers?.meta,
        }));
      }
    }
  }

  setCamera(camera: CameraState): void {
    // Legacy scenes retain the current FOV and cannot corrupt the last valid pose.
    const fov = this.getSessionCamera()?.fov ?? Math.PI / 4;
    const session = parseSessionCamera({ ...camera, fov });
    if (!session) throw new Error("The scene camera pose is invalid.");
    this.acceptCamera(session);
  }

  private commitScene() {
    const canvas = this.plugin?.canvas3d;
    this.updateCameraBounds();
    canvas?.commit(true);
    this.updateCameraBounds();
  }

  setCameraMode(mode: CameraState["mode"]): void {
    if (this.movementInteraction !== "inactive") return;
    const camera = this.getSessionCamera();
    if (camera) this.acceptCamera({ ...camera, mode });
  }

  zoom(factor: number): void {
    const camera = this.getSessionCamera();
    if (!camera || !Number.isFinite(factor) || factor <= 0) return;
    const position = camera.position.map((value, axis) => camera.target[axis] + (value - camera.target[axis]) * factor) as SessionCamera["position"];
    const next = parseSessionCamera({ ...camera, position });
    if (!next) return;
    if (this.movementCamera) this.movementCamera = { ...this.movementCamera, position };
    this.acceptCamera(next);
  }

  focusAtoms(atoms: AtomReference[]): void {
    if (this.movementInteraction !== "inactive") return;
    const canvas = this.plugin?.canvas3d, loci = this.lociFor(atoms);
    const sphere = loci && Loci.getBoundingSphere(loci);
    if (!canvas || !sphere) return;
    const radius = Math.max(sphere.radius + DefaultCameraFocusOptions.extraRadius, DefaultCameraFocusOptions.minRadius);
    const focused = sessionCamera({ ...canvas.camera.getSnapshot(), ...canvas.camera.getFocus(sphere.center, radius) });
    if (focused) this.acceptCamera(focused);
  }

  adjustClipping(change: ClipAdjustment): Slab | undefined {
    const canvas = this.plugin?.canvas3d;
    if (!canvas || this.movementInteraction !== "inactive") return;
    // The pinned projection patch reads this field on every native update.
    const camera = canvas.camera as typeof canvas.camera & { neistraSlab?: Slab };
    const { position, target, radius, minNear } = camera.state;
    const distance = Math.hypot(position[0] - target[0], position[1] - target[1], position[2] - target[2]);
    const slab = adjustSlab(camera.neistraSlab, change, radius, distance, minNear);
    if (slab !== camera.neistraSlab) {
      camera.neistraSlab = slab;
      this.clearHover();
      this.doubleClicks.clear();
      canvas.requestDraw();
    }
    return slab;
  }

  fitVisible(): void {
    if (this.movementInteraction !== "inactive") return;
    const canvas = this.plugin?.canvas3d;
    if (!canvas) return;
    this.adjustClipping("reset");
    this.commitScene();
    const sphere = renderedSceneBounds(this.cameraRenderObjects(canvas), true);
    if (sphere.radius <= 0) return;
    const focused = sessionCamera({ ...canvas.camera.getSnapshot(), ...canvas.camera.getFocus(sphere.center, sphere.radius) });
    if (focused) this.acceptCamera(focused);
  }

  subscribeCamera(listener: (camera: CameraState) => void): () => void {
    this.cameraListeners.add(listener);
    const camera = this.getCamera();
    if (camera) listener(camera);
    return () => this.cameraListeners.delete(listener);
  }

  getHover(): ViewerHover | null { return this.disposed ? null : this.hover; }

  subscribeHover(listener: (event: ViewerHover | null) => void): () => void {
    if (this.disposed) { listener(null); return () => {}; }
    this.hoverListeners.add(listener);
    listener(this.hover);
    return () => { this.hoverListeners.delete(listener); };
  }

  subscribeSelection(listener: (event: ViewerSelectionEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  subscribeSurfaces(listener: (statuses: SurfaceStatus[]) => void): () => void {
    return this.surfaces.subscribe(listener);
  }

  previewSurfaceAppearance(identity: SurfaceIdentity, appearance: SurfaceAppearance | null): Promise<void> {
    if (this.disposed) return Promise.resolve();
    const current = this.surfaceObject(identity), key = surfaceIdentityKey(identity);
    if (!current) { this.surfacePreviews.delete(key); return Promise.resolve(); }
    if (appearance) {
      if (!Number.isFinite(appearance.opacity) || appearance.opacity < 0 || appearance.opacity > 1
        || !/^#[\da-f]{6}$/i.test(appearance.custom_color)) return Promise.reject(new Error("Invalid surface appearance."));
      const previous = this.surfacePreviews.get(key);
      this.surfacePreviews.set(key, { appearance: { ...appearance },
        canonical: previous?.canonical ?? JSON.stringify(current.surface.appearance),
        definition: previous?.definition ?? surfaceDefinitionKey(current.source, current.surface),
        normalized: previous?.normalized ?? current.source.normalized });
    } else if (!this.surfacePreviews.delete(key)) return Promise.resolve();
    return this.scheduleSurfaceUpdate(identity);
  }

  private surfaceObject(identity: SurfaceIdentity): { source: ViewerStructure; surface: SurfaceObject } | undefined {
    const source = this.structures.find(item => item.entryId === identity.entryId);
    const surface = source?.settings.surface_objects.find(item => item.id === identity.surfaceId);
    return source && surface ? { source, surface } : undefined;
  }

  private surfaceHitIgnored(representation: Parameters<SurfaceVisualRegistry["identityFor"]>[0]): boolean {
    // Reject queued managed/retired hits; current surfaces never enter the native pick pass.
    return this.surfaceVisuals.isManaged(representation);
  }

  private surfaceAppearance(identity: SurfaceIdentity, surface: SurfaceObject): SurfaceAppearance {
    return this.surfacePreviews.get(surfaceIdentityKey(identity))?.appearance ?? surface.appearance;
  }

  private pruneSurfacePreviews(sources: readonly ViewerStructure[]) {
    for (const [key, preview] of this.surfacePreviews) {
      const source = sources.find(item => item.settings.surface_objects.some(surface => surfaceIdentityKey({ entryId: item.entryId, surfaceId: surface.id }) === key));
      const surface = source?.settings.surface_objects.find(item => surfaceIdentityKey({ entryId: source.entryId, surfaceId: item.id }) === key);
      if (!source || !surface || !surface.visible || source.normalized !== preview.normalized
        || surfaceDefinitionKey(source, surface) !== preview.definition || JSON.stringify(surface.appearance) !== preview.canonical) this.surfacePreviews.delete(key);
    }
  }

  private findSurfaceBinding(identity: SurfaceIdentity): SurfaceBinding | undefined {
    return [...this.surfaceBindings.values()].find(binding => binding.entryId === identity.entryId && binding.surfaceId === identity.surfaceId);
  }

  private surfaceBindingCurrent(binding: SurfaceBinding): boolean {
    const current = this.surfaceObject(binding);
    return !this.disposed && Boolean(this.plugin) && !binding.controller.signal.aborted
      && this.surfaceBindings.get(surfaceKey(binding.entryId, binding.channel, binding.surfaceId)) === binding
      && Boolean(current?.surface.visible && this.surfaceDefinitions.get(surfaceIdentityKey(binding)) === binding.definition);
  }

  private scheduleSurfaceUpdate(identity: SurfaceIdentity): Promise<void> {
    return this.surfaceUpdates.request(surfaceIdentityKey(identity), () => {
      this.syncQueue = this.syncQueue.catch(() => undefined).then(() => this.reconcileSurface(identity));
      return this.syncQueue;
    });
  }

  private async reconcileSurface(identity: SurfaceIdentity): Promise<void> {
    if (!this.plugin || this.disposed) return;
    const current = this.surfaceObject(identity);
    let binding = this.findSurfaceBinding(identity);
    if (!current || !current.surface.visible || (binding && !this.surfaceBindingCurrent(binding))) {
      const status = this.surfaces.statuses().find(item => item.entryId === identity.entryId && item.surfaceId === identity.surfaceId);
      await this.detachSurface(identity.entryId, identity.surfaceId);
      if (status) this.surfaces.remove(identity.entryId, status.channel, identity.surfaceId);
      binding = undefined;
      if (!current) { this.surfacePreviews.delete(surfaceIdentityKey(identity)); return; }
    }
    this.surfaces.updateLabel(identity.entryId, current.surface.source.kind, identity.surfaceId, `${current.source.label} · ${current.surface.name}`);
    if (!binding) { await this.prepareSurface(identity.entryId, identity.surfaceId); return; }
    if (!binding.received) return;
    await this.updateSurfaceDisplay(binding);
  }

  private async removeSurfaceRepresentation(binding: SurfaceBinding) {
    const plugin = this.plugin;
    binding.unregister?.(); binding.unregister = undefined;
    const ref = binding.representationRef;
    binding.representationRef = undefined; binding.overpaintRef = undefined; binding.mode = undefined; binding.appearance = undefined;
    if (ref && plugin?.state.data.cells.has(ref)) await plugin.state.data.build().delete(ref).commit();
  }

  private async updateSurfaceOverpaint(binding: SurfaceBinding, source: ViewerStructure, appearance: SurfaceAppearance) {
    const plugin = this.plugin, ref = binding.representationRef;
    if (!plugin || !ref) return;
    if (!appearance.inherit_atom_colors && binding.overpaintRef) {
      const old = binding.overpaintRef; binding.overpaintRef = undefined;
      if (plugin.state.data.cells.has(old)) await plugin.state.data.build().delete(old).commit();
    } else if (appearance.inherit_atom_colors && !binding.overpaintRef) {
      const ids = new Set(binding.ids);
      const layers = selectionColorLayers(source.settings.selection_colors, source.normalized.atoms).flatMap(assignment => {
        const loci = this.lociFor(assignment.atomIds.filter(id => ids.has(id)).map(atom_id => ({ structure_id: binding.entryId, atom_id })));
        return loci ? [{ bundle: StructureElement.Bundle.fromLoci(loci), color: assignment.color, clear: false }] : [];
      });
      if (layers.length) {
        const update = plugin.state.data.build();
        const overpaint = update.to(ref).apply(StateTransforms.Representation.OverpaintStructureRepresentation3DFromBundle, { layers });
        await update.commit();
        if (this.surfaceBindingCurrent(binding)) binding.overpaintRef = overpaint.ref;
      }
    }
  }

  private async updateSurfaceDisplay(binding: SurfaceBinding): Promise<void> {
    const plugin = this.plugin, geometry = binding.geometry;
    const valid = () => this.surfaceBindingCurrent(binding) && binding.geometry === geometry
      && (!geometry || this.surfaces.canDisplay(binding.entryId, binding.channel, binding.surfaceId, geometry));
    if (!plugin || !valid()) return;
    const current = this.surfaceObject(binding)!;
    const appearance = { ...this.surfaceAppearance(binding, current.surface) };
    const key = surfaceKey(binding.entryId, binding.channel, binding.surfaceId);
    if (binding.appearance && binding.installedGeometry === geometry
      && JSON.stringify(binding.appearance) === JSON.stringify(appearance)) return;
    try {
      if (!geometry) {
        if (binding.representationRef && !binding.installedGeometry) {
          const representation = plugin.state.data.cells.get(binding.representationRef)?.obj;
          if (PluginStateObject.Molecule.Structure.Representation3D.is(representation)) {
            makeSurfacePassive(representation.data.repr);
            representation.data.repr.setState({ visible: appearance.opacity > 0 });
          }
          if (appearance.opacity > 0 && binding.renderedAtoms) this.surfaceRenderedAtoms.set(key, binding.renderedAtoms);
          else this.surfaceRenderedAtoms.delete(key);
          binding.appearance = appearance;
          this.commitScene();
          return;
        }
        await this.removeSurfaceRepresentation(binding);
        if (!valid()) return;
        detachSurfaceGeometry(binding.structure); binding.mapped = undefined; binding.mappingBytes = 0;
        this.surfaceRenderedAtoms.delete(key);
        if (binding.channel !== "pocket") {
          const representation = await this.addSurfaceFallback(binding.componentRef);
          if (!valid()) return;
          if (representation?.obj) {
            binding.representationRef = representation.ref;
            representation.obj.data.repr.setState({ visible: appearance.opacity > 0 });
            binding.unregister = this.surfaceVisuals.register(representation.obj.data.repr, { entryId: binding.entryId, surfaceId: binding.surfaceId });
          }
          const hidden = new Set(current.source.settings.selection_hidden_atoms);
          binding.renderedAtoms = binding.ids.filter(id => binding.visible.has(id) && !hidden.has(id))
            .map(atom_id => ({ structure_id: binding.entryId, atom_id }));
          if (appearance.opacity > 0) this.surfaceRenderedAtoms.set(key, binding.renderedAtoms);
        }
        binding.installedGeometry = undefined; binding.appearance = appearance;
        if (binding.failureMessage) this.surfaces.fail(binding.entryId, binding.channel, binding.failureMessage, true, binding.surfaceId, true);
        this.applySelection(); this.commitScene();
        return;
      }
      const isolated = binding.displayGeometry ??= binding.channel === "pocket" ? isolatePocketSurface(geometry, binding.isolated) : geometry;
      if (binding.channel === "pocket" && !isolated.indices.length) {
        await this.removeSurfaceRepresentation(binding);
        if (!valid()) return;
        this.surfaceRenderedAtoms.delete(key);
        binding.installedGeometry = geometry; binding.appearance = appearance;
        this.commitScene();
        this.surfaces.markDisplayed(binding.entryId, binding.channel, binding.surfaceId, geometry, geometry.indices.length ? "Hidden by isolation" : undefined);
        return;
      }
      const replaceVisual = !binding.representationRef || binding.mode !== appearance.mode || binding.installedGeometry !== geometry;
      if (replaceVisual) {
        this.surfaces.markPreparing(binding.entryId, binding.channel, binding.surfaceId, geometry);
        await this.removeSurfaceRepresentation(binding);
        if (!valid()) return;
        if (!binding.mapped) {
          const mapped = await surfaceDisplayGeometry(binding.structure, binding.atomIds, isolated, binding.controller.signal, bytes => {
            if (!valid()) throw new DOMException("Surface binding changed", "AbortError");
            this.surfaces.reserveDisplayBytes(binding.entryId, binding.channel, bytes, binding.surfaceId);
          });
          if (!valid()) return;
          binding.mapped = mapped.geometry; binding.mappingBytes = mapped.displayBytes;
        }
        if (appearance.mode === "mesh") {
          const lines = await surfaceWireframe(binding.mapped, binding.controller.signal, bytes => {
            if (!valid()) throw new DOMException("Surface binding changed", "AbortError");
            this.surfaces.reserveDisplayBytes(binding.entryId, binding.channel, binding.mappingBytes + bytes, binding.surfaceId);
          }, binding.mappingBytes + (binding.channel === "pocket" ? binding.mapped.indices.byteLength : 0));
          if (!valid()) return;
          attachSurfaceWireframe(binding.structure, lines);
        } else {
          this.surfaces.reserveDisplayBytes(binding.entryId, binding.channel, binding.mappingBytes, binding.surfaceId);
          attachSurfaceGeometry(binding.structure, binding.mapped);
        }
        const representation = await plugin.builders.structure.representation.addRepresentation(binding.componentRef, {
          type: appearance.mode === "mesh" ? SelectionSurfaceWireframeProvider : SelectionSurfaceProvider,
          typeParams: { alpha: appearance.opacity }, color: plugin.representation.structure.themes.colorThemeRegistry.get(this.colorTheme(appearance.color_by)),
          colorParams: appearance.color_by === "custom" ? { value: Color.fromHexStyle(appearance.custom_color) } : undefined,
        }, { tag: `neistra-representation-surface-${binding.surfaceId}` });
        if (!valid()) return;
        if (!representation?.obj) throw new Error("Surface representation could not be installed.");
        binding.representationRef = representation.ref; binding.mode = appearance.mode;
        binding.unregister = this.surfaceVisuals.register(representation.obj.data.repr, { entryId: binding.entryId, surfaceId: binding.surfaceId });
      } else {
        const params = createStructureRepresentationParams(plugin, binding.structure, {
          type: appearance.mode === "mesh" ? SelectionSurfaceWireframeProvider : SelectionSurfaceProvider,
          typeParams: { alpha: appearance.opacity }, color: plugin.representation.structure.themes.colorThemeRegistry.get(this.colorTheme(appearance.color_by)),
          colorParams: appearance.color_by === "custom" ? { value: Color.fromHexStyle(appearance.custom_color) } : undefined,
        });
        await plugin.state.data.build().to(binding.representationRef!).update(StateTransforms.Representation.StructureRepresentation3D, () => params).commit();
        if (!valid()) return;
      }
      await this.updateSurfaceOverpaint(binding, current.source, appearance);
      if (!valid()) return;
      const representation = plugin.state.data.cells.get(binding.representationRef!)?.obj;
      if (PluginStateObject.Molecule.Structure.Representation3D.is(representation)) makeSurfacePassive(representation.data.repr);
      binding.installedGeometry = geometry; binding.appearance = appearance;
      if (!binding.renderedAtoms) {
        const hidden = new Set(current.source.settings.selection_hidden_atoms), displayedIds = new Set<number>();
        for (const group of binding.mapped!.groups) displayedIds.add(binding.mapped!.atomIds[group]);
        binding.renderedAtoms = [...displayedIds].filter(id => binding.visible.has(id) && !hidden.has(id))
          .map(atom_id => ({ structure_id: binding.entryId, atom_id }));
      }
      if (appearance.opacity > 0) this.surfaceRenderedAtoms.set(key, binding.renderedAtoms);
      else this.surfaceRenderedAtoms.delete(key);
      if (replaceVisual) this.applySelection();
      this.commitScene();
      if (JSON.stringify(this.surfaceAppearance(binding, this.surfaceObject(binding)!.surface)) === JSON.stringify(appearance)) {
        this.surfaces.markDisplayed(binding.entryId, binding.channel, binding.surfaceId, geometry, appearance.opacity <= 0 ? "Opacity is zero" : undefined);
      }
    } catch (error) {
      if (!valid()) return;
      await this.removeSurfaceRepresentation(binding);
      detachSurfaceGeometry(binding.structure); binding.mapped = undefined; binding.mappingBytes = 0;
      this.surfaceRenderedAtoms.delete(key);
      if (!geometry) {
        this.surfaces.fail(binding.entryId, binding.channel, "Surface and line rendering failed.", false, binding.surfaceId, true);
        this.commitScene();
        return;
      }
      binding.failureMessage = error instanceof Error ? error.message : "Surface upload failed.";
      this.surfaces.fail(binding.entryId, binding.channel, binding.failureMessage, false, binding.surfaceId, true);
      binding.geometry = undefined; binding.received = true;
      // The fallback uses its own current object binding, never a retired upload.
      await this.updateSurfaceDisplay(binding);
    }
  }

  cancelSurface(entryId: string, channel: SurfaceChannel = "fragment", surfaceId: string = channel): void {
    this.surfaces.cancel(entryId, channel, surfaceId);
  }

  retrySurface(entryId: string, channel: SurfaceChannel = "fragment", surfaceId: string = channel): void {
    this.surfaces.remove(entryId, channel, surfaceId);
    this.syncQueue = this.syncQueue.catch(() => undefined).then(async () => {
      await this.detachSurface(entryId, surfaceId);
      await this.prepareSurface(entryId, surfaceId, true);
    });
  }

  resize(): void {
    this.plugin?.layout.events.updated.next(undefined);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.drawLifetime.abort();
    this.pointOwners.clear();
    this.trajectoryFrames.clear();
    this.frameSurfaces.clear();
    this.trajectoryBoxes.clear(this.plugin?.canvas3d);
    this.retireSavedMeasurements();
    this.retireMeasurementAcquisition("disposed");
    this.invalidateInteractionDisplay("pending");
    this.interactionDisplayListeners.clear();
    this.interactionPreviewEntries.clear();
    this.clearHover();
    this.hoverListeners.clear(); this.hoverSources = undefined;
    this.selectedOutline.dispose();
    this.hoveredOutline.dispose();
    this.residueDisplay.clear();
    this.selectedResidues.clear();
    this.hoverSubscription?.unsubscribe();
    this.hoverSubscription = undefined;
    this.stopHoverMarking?.();
    this.stopHoverMarking = undefined;
    this.modelPreview = null;
    this.plugin?.canvas3d?.remove(this.modelPreviewRepresentation);
    this.modelPreviewRepresentation.destroy();
    this.plugin?.canvas3d?.remove(this.interactionRepresentation);
    this.interactionRepresentation.destroy();
    this.setMovementMode("inactive");
    this.stopInputBoundary?.();
    this.stopInputBoundary = undefined;
    this.generation += 1;
    this.surfaces.dispose();
    this.surfaceUpdates.dispose(); this.surfacePreviews.clear(); this.surfaceDefinitions.clear(); this.surfaceSyncSnapshot = undefined;
    this.surfaceVisuals.dispose();
    for (const binding of this.surfaceBindings.values()) { binding.controller.abort(); binding.unregister?.(); }
    this.surfaceBindings.clear();
    this.surfaceRefs.clear();
    this.labelRefs.clear();
    this.representationComponentRefs.clear();
    this.movementCueRefs.clear();
    this.renderedAtomReferences.clear();
    this.surfaceRenderedAtoms.clear();
    this.previewRenderedAtoms.clear();
    this.previewTargetIds.clear();
    this.mountTarget = null;
    this.clickSubscription?.unsubscribe();
    this.cameraSubscription?.unsubscribe();
    this.sceneFrameSubscription?.unsubscribe(); this.sceneFrameSubscription = undefined;
    this.restoreCameraReset?.(); this.restoreCameraReset = undefined;
    this.clickSubscription = undefined;
    this.listeners.clear();
    this.cameraListeners.clear();
    this.sessionCameraListeners.clear();
    this.drawableListeners.clear();
    this.loaded.clear();
    this.models.clear();
    this.coordinatePreviews.clear();
    this.pocketPreviewEntries.clear();
    this.disposePlugin?.();
    this.disposePlugin = undefined;
    this.plugin = undefined;
  }

  private referencesFromLoci(loci: Loci): AtomReference[] {
    const normalized = Loci.normalize(loci, "element", true);
    if (!StructureElement.Loci.is(normalized)) return [];
    const references: AtomReference[] = [];
    for (const element of normalized.elements) {
      if (!Unit.isAtomic(element.unit)) continue;
      const mapping = this.models.get(element.unit.model);
      if (!mapping) continue;
      OrderedSet.forEach(element.indices, unitIndex => {
        const sourceIndex = element.unit.model.atomicHierarchy.atomSourceIndex.value(element.unit.elements[unitIndex]);
        const atomId = mapping.atomIds[sourceIndex];
        if (atomId !== undefined) references.push({ structure_id: mapping.entryId, atom_id: atomId });
      });
    }
    return references;
  }

  private pickingTarget(loci: Loci): PickingTarget {
    const pick = this.referencesFromLoci(loci);
    return resolvePickingTarget(pick, this.effectivePickingGranularity, this.structures, (atoms, mode) => {
      const input = atoms === pick ? loci : this.lociFor(atoms);
      return input ? this.referencesFromLoci(Loci.normalize(input, mode === "atom" ? "element" : mode, true)) : [];
    });
  }

  private updateHover(loci: Loci, representation?: Representation.Any): void {
    if (this.modelPreview || this.coordinatePreviews.size || this.interactionPreviewEntries.size
      || this.interactionSourceError || this.interactionSourceCompleted !== this.interactionSourceOperation
      || (!StructureElement.Loci.is(loci) && loci.kind !== "bond-loci")) { this.publishHover(null); return; }
    if (this.hoverSources?.sources !== this.structures) this.hoverSources = {
      sources: this.structures, byEntry: new Map(this.structures.map(source => [source.entryId, source])),
    };
    const cartoonEntry = representation && this.cartoonEntries.get(representation);
    if (cartoonEntry && representation) {
      const display = this.residueDisplay.get(cartoonEntry);
      const source = this.hoverSources.byEntry.get(cartoonEntry);
      const target = display?.representations.has(representation) && source
        ? proteinResidueTarget(this.referencesFromLoci(loci), source) : null;
      this.publishHover(source && target && display?.traces.has(target.residueId) ? {
        reference: { structure_id: cartoonEntry, residue_id: target.residueId },
        source, sceneGeneration: this.generation,
      } : null);
      return;
    }
    if (loci.kind === "bond-loci") {
      const entryId = representation && this.lineEntries.get(representation);
      const source = entryId && this.hoverSources.byEntry.get(entryId);
      if (!source || this.effectivePickingGranularity !== "residue") { this.publishHover(null); return; }
      const { residueByAtom } = gestureIndex(source);
      const hits = this.referencesFromLoci(loci);
      const residueId = hits.length ? residueByAtom.get(hits[0].atom_id) : undefined;
      this.publishHover(residueId !== undefined && hits.every(atom =>
        atom.structure_id === source.entryId && residueByAtom.get(atom.atom_id) === residueId) ? {
        reference: { structure_id: source.entryId, residue_id: residueId },
        source, sceneGeneration: this.generation,
      } : null);
      return;
    }
    // A residue/bond/group locus has no unique raw atom. Never invent a first atom.
    if (loci.elements.length !== 1 || !Unit.isAtomic(loci.elements[0].unit)
      || OrderedSet.size(loci.elements[0].indices) !== 1) { this.publishHover(null); return; }
    const element = loci.elements[0];
    const mapping = this.models.get(element.unit.model);
    const unitIndex = OrderedSet.getAt(element.indices, 0);
    const sourceIndex = element.unit.model.atomicHierarchy.atomSourceIndex.value(element.unit.elements[unitIndex]);
    const atomId = mapping?.atomIds[sourceIndex];
    if (!mapping || atomId === undefined) { this.publishHover(null); return; }
    const source = this.hoverSources.byEntry.get(mapping.entryId);
    if (!source) { this.publishHover(null); return; }
    this.publishHover({ reference: { structure_id: mapping.entryId, atom_id: atomId },
      source, sceneGeneration: this.generation });
  }

  private publishHover(event: ViewerHover | null): void {
    const previous = this.hover;
    if (previous === event) return;
    if (previous && event && previous.reference.structure_id === event.reference.structure_id
      && previous.source.normalized === event.source.normalized && previous.source.artifactId === event.source.artifactId
      && previous.source.settings === event.source.settings && previous.sceneGeneration === event.sceneGeneration) {
      const a = previous.reference, b = event.reference;
      if ("atom_id" in a ? "atom_id" in b && a.atom_id === b.atom_id
        : "residue_id" in b && a.residue_id === b.residue_id) return;
    }
    this.hover = event;
    this.refreshHoveredOutline();
    for (const listener of this.hoverListeners) listener(event);
  }

  private clearHover(): void {
    this.publishHover(null);
    this.hoverSources = undefined;
    this.hoverTarget = null;
    this.hoverNativeLoci = null;
    this.hoverCamera = null;
    this.plugin?.managers.interactivity.lociHighlights.clearHighlights();
  }

  private refreshHoveredOutline(): void {
    const hover = this.hover;
    const canvas = this.plugin?.canvas3d;
    if (canvas && hover && this.effectivePickingGranularity === "residue") {
      const { reference, source } = hover;
      const entryId = reference.structure_id;
      const id = "residue_id" in reference ? reference.residue_id : gestureIndex(source).residueByAtom.get(reference.atom_id);
      const residue = id === undefined || this.selectedResidues.get(entryId)?.has(id)
        ? undefined : this.residueDisplay.get(entryId)?.outlines.get(id);
      const coordinates = this.loaded.get(entryId)?.baseCoordinates;
      if (residue && coordinates) {
        const points: Point3D[] = [], bonds: OutlineBond[] = [];
        appendOutline(residue, coordinates, points, bonds);
        this.hoveredOutline.show(canvas, points, this.backgroundColor, true, bonds);
        return;
      }
    }
    this.hoveredOutline.clear();
  }

  private refreshSelectedOutline(byEntry?: ReadonlyMap<string, ReadonlySet<number>>): void {
    const canvas = this.plugin?.canvas3d;
    this.selectedResidues.clear();
    if (!canvas || this.boundGeneration !== this.generation || this.modelPreview
      || this.coordinatePreviews.size || this.interactionPreviewEntries.size
      || this.interactionSourceError || this.interactionSourceCompleted !== this.interactionSourceOperation) {
      this.selectedOutline.clear();
      this.hoveredOutline.clear();
      return;
    }
    if (!byEntry) {
      const selected = new Map<string, Set<number>>();
      for (const atom of this.pendingSelection) {
        const ids = selected.get(atom.structure_id) ?? new Set<number>();
        ids.add(atom.atom_id);
        selected.set(atom.structure_id, ids);
      }
      byEntry = selected;
    }
    const points: Point3D[] = [], bonds: OutlineBond[] = [];
    for (const source of this.structures) {
      const ids = byEntry.get(source.entryId);
      const outlines = this.residueDisplay.get(source.entryId)?.outlines;
      const coordinates = this.loaded.get(source.entryId)?.baseCoordinates;
      if (!ids?.size || !outlines?.size || !coordinates) continue;
      const complete = selectedOutlineResidues(outlines, ids, gestureIndex(source).residueByAtom);
      const selectedResidues = new Set<number>();
      for (const [id, residue] of complete) {
        selectedResidues.add(id);
        appendOutline(residue, coordinates, points, bonds);
      }
      this.selectedResidues.set(source.entryId, selectedResidues);
    }
    this.selectedOutline.show(canvas, points, this.backgroundColor, false, bonds);
    this.refreshHoveredOutline();
  }

  private emit(event: ViewerSelectionEvent): void {
    for (const listener of this.listeners) listener(event);
  }

  private coordinateFrame(coordinates: Point3D[]): Frame {
    return {
      elementCount: coordinates.length,
      time: Time(0, "step"),
      x: Float64Array.from(coordinates, (point) => point[0]),
      y: Float64Array.from(coordinates, (point) => point[1]),
      z: Float64Array.from(coordinates, (point) => point[2]),
      xyzOrdering: { isIdentity: true },
    };
  }

  /** A visit owns its temporary visuals. A late cleanup must never change another visit. */
  setTrajectoryPoints(entryId: string, artifactId: string, owner: AbortSignal, enabled: boolean) {
    this.syncQueue = this.syncQueue.catch(() => undefined).then(async () => {
      const previous = this.pointOwners.get(entryId);
      if (enabled ? owner.aborted || (previous?.owner === owner && previous.enabled) : previous?.owner !== owner) return;
      const source = this.structures.find(item => item.entryId === entryId && item.artifactId === artifactId);
      const loaded = this.loaded.get(entryId);
      if (!source || !this.plugin || !loaded || this.disposed) {
        if (!enabled) this.pointOwners.delete(entryId);
        if (enabled) throw new Error("Trajectory view unavailable.");
        return;
      }
      this.pointOwners.set(entryId, { owner, enabled });
      if (!enabled) return this.restoreTrajectoryStyles(source, loaded);
      try {
        await this.rebuildTrajectoryStyles(source, loaded);
      } catch (error) {
        if (!this.disposed) await this.restoreTrajectoryStyles(source, loaded);
        throw error;
      }
    });
    return this.syncQueue;
  }

  private async restoreTrajectoryStyles(source: ViewerStructure, loaded: LoadedStructure) {
    // Failure retains the retry token, never the right to render points.
    const visit = this.pointOwners.get(source.entryId);
    if (!visit) return;
    visit.enabled = false;
    await this.rebuildTrajectoryStyles(source, loaded);
    this.pointOwners.delete(source.entryId);
  }

  private async rebuildTrajectoryStyles(source: ViewerStructure, loaded: LoadedStructure) {
    const plugin = this.plugin;
    if (!plugin || this.disposed) return;
    this.clearHover();
    const refs = this.representationComponentRefs.get(source.entryId) ?? [];
    const update = plugin.state.data.build();
    for (const ref of refs) if (plugin.state.data.cells.has(ref)) update.delete(ref);
    if (refs.length) await update.commit({ revertOnError: true });
    if (this.disposed) return;
    await this.addRepresentations(source, loaded.structureRef, loaded.structure);
    this.applySelection();
    this.commitScene();
    await trajectoryDraw(plugin, this.drawLifetime.signal);
  }

  /** Transient coordinates. The application owns playback and the immutable recording. */
  presentTrajectoryFrame(entryId: string, artifactId: string, xyz: Float32Array, cell?: TrajectoryCell, signal?: AbortSignal): Promise<void> {
    const generation = this.generation;
    const current = () => !signal?.aborted && !this.disposed && generation === this.generation &&
      this.structures.some(item => item.entryId === entryId && item.artifactId === artifactId);
    this.syncQueue = this.syncQueue.catch(() => undefined).then(async () => {
      const loaded = this.loaded.get(entryId);
      const plugin = this.plugin;
      if (!loaded || !plugin || !current() || this.boundGeneration !== generation) {
        throw new Error("Trajectory view changed. Retry after loading.");
      }
      if (xyz.length !== loaded.atomIds.length * 3 || xyz.some(value => !Number.isFinite(value))) {
        throw new Error("Invalid trajectory coordinates.");
      }
      const visit = this.pointOwners.get(entryId);
      if (visit && (!visit.enabled || visit.owner.aborted)) {
        const source = this.structures.find(item => item.entryId === entryId)!;
        await this.restoreTrajectoryStyles(source, loaded);
        if (!current()) throw new Error("Trajectory view changed.");
      }
      this.clearHover();
      // Detach before the model changes, including pockets anchored to a moving seed in another entry.
      await this.retireFrameSurfaces(entryId);
      const previous = this.trajectoryFrames.get(entryId);
      const install = async (values: Float32Array, box?: TrajectoryCell) => {
        const frame = trajectoryFrame(values);
        const old = loaded.structure.models[0];
        const mapping = this.models.get(old);
        if (!mapping) throw new Error("Trajectory mapping unavailable.");
        const data = plugin.state.data;
        await data.build().to(loaded.coordinateRef).update({
          frameIndex: 0, frameCount: 1, atomicCoordinateFrame: frame,
        }).commit({ revertOnError: true });
        if (this.disposed) throw new Error("Trajectory viewer closed.");
        const refreshed = data.cells.get(loaded.structureRef)?.obj?.data as Structure | undefined;
        if (!refreshed || refreshed.models.length !== 1 || refreshed.elementCount !== loaded.atomIds.length) {
          throw new Error("Trajectory atom mapping changed.");
        }
        loaded.structure = refreshed;
        this.models.delete(old);
        this.models.set(refreshed.models[0], mapping);
        for (let i = 0; i < loaded.atomIds.length; i++) {
          const point = loaded.baseCoordinates.get(loaded.atomIds[i])!;
          point[0] = values[i * 3]; point[1] = values[i * 3 + 1]; point[2] = values[i * 3 + 2];
        }
        if (plugin.canvas3d) await this.trajectoryBoxes.show(plugin.canvas3d, entryId, box);
        if (this.pendingSelection.length) this.applySelection();
        if (this.measurements.length) await this.applyMeasurements(undefined, values === xyz ? entryId : undefined);
        this.commitScene();
      };
      try {
        await install(xyz, cell);
        await trajectoryDraw(plugin, this.drawLifetime.signal);
        if (!current()) throw new Error("Trajectory view changed.");
        this.trajectoryFrames.set(entryId, { artifactId, xyz, cell });
      } catch (error) {
        if (!this.disposed && this.loaded.get(entryId) === loaded) {
          const original = this.structures.find(item => item.entryId === entryId && item.artifactId === artifactId);
          if (original) await install(previous?.xyz
            ?? Float32Array.from(original.normalized.atoms.flatMap(atom => atom.coordinates)), previous?.cell);
          else this.trajectoryBoxes.remove(plugin.canvas3d, entryId);
        }
        throw error;
      }
    });
    return this.syncQueue;
  }

  private async updateCoordinates(
    loaded: LoadedStructure,
    coordinates: Map<number, Point3D>,
  ): Promise<void> {
    this.clearHover();
    const plugin = this.plugin;
    if (!plugin) return;
    const ordered = loaded.atomIds.map((atomId) => {
      const point = coordinates.get(atomId);
      if (!point) throw new Error(`Coordinates for atom ${atomId} are unavailable.`);
      return point;
    });
    await plugin.state.data
      .build()
      .to(loaded.coordinateRef)
      .update({
        frameIndex: 0,
        frameCount: 1,
        atomicCoordinateFrame: this.coordinateFrame(ordered),
      })
      .commit({ revertOnError: true });
    const refreshed = plugin.state.data.cells.get(loaded.structureRef)?.obj
      ?.data as Structure | undefined;
    if (!refreshed) {
      throw new Error("Mol* could not refresh the coordinate model.");
    }
    loaded.structure = refreshed;
    for (const [model, mapping] of this.models) {
      if (mapping.entryId === loaded.entryId) {
        this.models.delete(model);
      }
    }
    this.indexModels(loaded.entryId, refreshed, loaded.atomIds);
    this.applySelection();
    // Saved geometry is installed only after the owning source operation completes.
    this.commitScene();
  }

  private async loadStructure(structure: ViewerStructure): Promise<void> {
    const plugin = this.plugin;
    if (!plugin) return;
    const data = await plugin.builders.data.rawData(
      { data: structure.projection.data, label: structure.label },
      { state: { isGhost: true } },
    );
    const trajectory = await plugin.builders.structure.parseTrajectory(
      data,
      structure.projection.format,
    );
    const model = await plugin.builders.structure.createModel(trajectory);
    const modelProperties =
      await plugin.builders.structure.insertModelProperties(model);
    const displayed = this.trajectoryFrames.get(structure.entryId)?.xyz;
    const coordinateModel = await plugin.state.data
      .build()
      .to(modelProperties)
      .apply(StateTransforms.Model.ModelWithCoordinates, {
        frameIndex: 0,
        frameCount: 1,
        atomicCoordinateFrame: displayed ? trajectoryFrame(displayed) : this.coordinateFrame(
          structure.normalized.atoms.map((atom) => this.coordinatePreviews.get(structure.entryId)?.get(atom.id) ?? atom.coordinates),
        ),
      })
      .commit({ revertOnError: true });
    const bondInput = authoredBondInput(structure.normalized);
    const displayModel = await plugin.state.data.build().to(coordinateModel)
      .apply(AuthoredModelBonds, { input: bondInput }).commit({ revertOnError: true });
    const modelStructure = await plugin.builders.structure.createStructure(displayModel, { name: "model", params: {} });
    const canonicalStructure = await plugin.state.data.build().to(modelStructure)
      .apply(CanonicalStructureBonds).commit({ revertOnError: true });
    const structureProperties =
      await plugin.builders.structure.insertStructureProperties(canonicalStructure);
    const molstarStructure = structureProperties.obj?.data;
    if (!molstarStructure) {
      throw new Error(`Mol* could not create a structure for ${structure.label}.`);
    }
    this.loaded.set(structure.entryId, {
      entryId: structure.entryId,
      structure: molstarStructure,
      atomIds: structure.atomIds,
      coordinateRef: coordinateModel.ref,
      structureRef: structureProperties.ref,
      baseCoordinates: new Map(
        structure.normalized.atoms.map((atom, i) => [
          atom.id,
          (displayed ? [displayed[i*3], displayed[i*3+1], displayed[i*3+2]] : [...atom.coordinates]) as Point3D,
        ]),
      ),
    });
    this.indexModels(structure.entryId, molstarStructure, structure.atomIds);
    await this.addRepresentations(structure, structureProperties.ref, molstarStructure);
    const cell = this.trajectoryFrames.get(structure.entryId)?.cell;
    if (cell && plugin.canvas3d) await this.trajectoryBoxes.show(plugin.canvas3d, structure.entryId, cell);
    await this.prepareSurfaces(structure.entryId);
  }

  private async addRepresentations(structure: ViewerStructure, structureRef: string, molstarStructure: Structure): Promise<void> {
    const plugin = this.plugin;
    if (!plugin) return;
    const isolatedIds = this.isolation === null ? null : new Set(this.isolation.filter(atom => atom.structure_id === structure.entryId).map(atom => atom.atom_id));
    const localHydrogens = structure.settings.selection_nonpolar_hydrogens.length > 0;
    const cachedNonpolar = this.nonpolarHydrogenIds.get(structure.entryId);
    const nonpolarHydrogens = cachedNonpolar ?? new Set<number>();
    // Classify before filtering: a selected O-H must not lose its polar neighbour.
    // Only the disposable Mol* projection owns connectivity-based display polarity.
    if (!cachedNonpolar) {
      for (const unit of molstarStructure.units) {
        if (!Unit.isAtomic(unit)) continue;
        for (let index = 0; index < unit.elements.length; index++) {
          const element = unit.elements[index];
          if (isHydrogen(molstarStructure, unit, element, "non-polar")) {
            const source = unit.model.atomicHierarchy.atomSourceIndex.value(element);
            const id = structure.atomIds[source];
            if (id !== undefined) nonpolarHydrogens.add(id);
          }
        }
      }
    }
    this.nonpolarHydrogenIds.set(structure.entryId, nonpolarHydrogens);
    const componentRefs: string[] = [];
    this.representationComponentRefs.set(structure.entryId, componentRefs);
    const colorLayers = selectionColorLayers(structure.settings.selection_colors, structure.normalized.atoms);
    const legacyColors = new Map(colorLayers.flatMap(({ color, atomIds }) => atomIds.map(id => [id, color] as const)));
    const layers = representationLayers(structure, isolatedIds, nonpolarHydrogens);
    const cartoonRepresentations = new Set<Representation.Any>();
    const traceResidues = new Set<number>();
    const cartoonAtoms = new Set<number>();
    const lineAtoms = new Set<number>();
    const atomDetail = new Set<number>();
    const hidden = new Set(structure.settings.selection_hidden_atoms);
    const visibleAtoms = [...new Set(layers.filter(layer => !layer.surface && layer.opacity > 0).flatMap(layer => layer.atomIds))];
    this.renderedAtomReferences.set(structure.entryId, visibleAtoms.map(atom_id => ({ structure_id: structure.entryId, atom_id })));
    if (this.coordinatePreviews.has(structure.entryId)) {
      const visible = new Set(this.previewRenderedAtoms.get(structure.entryId)?.map(atom => atom.atom_id) ?? []);
      layers.push({ id: "movement-preview", style: "space-filling", colorBy: "element", customColor: "#C94F2D", opacity: 1, exactTarget: true,
        atomIds: [...(this.previewTargetIds.get(structure.entryId) ?? [])].filter(id => visible.has(id) && !hidden.has(id)) });
    }
    for (const layer of layers) {
      // Independent surfaces share one bounded combined-context worker path.
      if (layer.surface) continue;
      const loci = this.lociFor(layer.atomIds.map(atom_id => ({ structure_id: structure.entryId, atom_id })));
      if (!loci) continue;
      const component = await plugin.builders.structure.tryCreateComponent(structureRef, {
        type: { name: "bundle", params: StructureElement.Bundle.fromLoci(loci) }, nullIfEmpty: true,
        label: `${structure.label} ${layer.style}`,
      }, `${layer.id}-${structure.entryId}`);
      if (!component) continue;
      if (layer.id === "movement-preview") this.movementCueRefs.set(structure.entryId, component.ref);
      else componentRefs.push(component.ref);
      const preview = this.pointOwners.get(structure.entryId);
      const points = preview?.enabled && !preview.owner.aborted && layer.id !== "movement-preview";
      const profile = molstarRepresentationProfile(points ? "line" : layer.style, {
        opacity: layer.opacity, hydrogenMode: localHydrogens ? "all" : hydrogenDisplayMode(structure.settings.components),
        exactTarget: layer.exactTarget || localHydrogens,
        unitGroupCount: layer.style === "line" ? component.obj?.data.unitSymmetryGroups.length : undefined,
      });
      const options = { tag: `neistra-representation-${layer.id}` };
      const color = nativeColorTheme(layer.colorBy);
      const colorParams = layer.colorBy === "custom" ? { value: Color.fromHexStyle(layer.customColor) } : undefined;
      const builder = plugin.builders.structure.representation;
      const representation = points || layer.style === "line"
        ? await builder.addRepresentation(component, {
            type: LineRepresentationProvider, size: LineSize,
            typeParams: points ? { ...profile.typeParams, visuals: ["structure-element-point"], sizeFactor: 3 }
              : profile.typeParams,
            color: plugin.representation.structure.themes.colorThemeRegistry.get(color), colorParams,
          }, options)
        : await builder.addRepresentation(component, {
            type: profile.type,
            typeParams: layer.id === "movement-preview" ? { ...profile.typeParams, ...movementCueParams } : profile.typeParams,
            size: profile.size, sizeParams: profile.sizeParams, color, colorParams,
          }, options);
      const native = representation?.obj?.data;
      if (!representation || !native) continue;
      this.molecularRepresentationRefs.set(native.repr, representation.ref);
      native.repr.setState({
        pickable: layer.opacityGroups?.some(group => group.opacity >= 0.5) ?? layer.opacity >= 0.5,
        // The pinned shader opts in to absolute group opacity with negative strength.
        ...(layer.opacityGroups ? { themeStrength: { ...native.repr.state.themeStrength, transparency: -1 } } : {}),
      });
      if (layer.opacity > 0 && native.repr.renderObjects.some(object => object.values.drawCount.ref.value > 0)) {
        if (points) {
          for (const id of layer.atomIds) atomDetail.add(id);
        } else if (layer.style === "cartoon") {
          const { residueByAtom } = gestureIndex(structure);
          this.cartoonEntries.set(native.repr, structure.entryId);
          cartoonRepresentations.add(native.repr);
          for (const id of layer.atomIds) cartoonAtoms.add(id);
          for (const unit of native.sourceData.units) if (Unit.isAtomic(unit)) {
            for (let i = 0; i < unit.polymerElements.length; i++) {
              const element = unit.polymerElements[i];
              const index = unit.model.atomicHierarchy.atomSourceIndex.value(element);
              const residue = residueByAtom.get(structure.atomIds[index]);
              if (residue !== undefined) traceResidues.add(residue);
            }
          }
        } else if (layer.style === "line") {
          this.lineEntries.set(native.repr, structure.entryId);
          for (const id of layer.atomIds) lineAtoms.add(id);
        } else if (layer.id !== "movement-preview"
          && (layer.style === "backbone" || representationChannel(layer.style) === "atomic")) {
          for (const id of layer.atomIds) atomDetail.add(id);
        }
      }
      if (!legacyColors.size && !layer.localColors?.length && !layer.opacityGroups?.length) continue;
      const registry = plugin.representation.structure.themes.colorThemeRegistry;
      const colorContext = { structure: native.sourceData };
      const secondary = layer.localColors?.some(group => group.colorBy === "secondary-structure")
        ? registry.get("secondary-structure").ensureCustomProperties
        : undefined;
      if (secondary) await plugin.runTask(Task.create("Local secondary structure color", runtime =>
        secondary.attach({ runtime, assetManager: plugin.managers.asset, errorContext: plugin.errorContext }, colorContext)));
      let appearance;
      try {
        appearance = nativeChannelAppearance(loci, structure.atomIds, layer, legacyColors, (scheme, color) => {
          const theme = registry.create(nativeColorTheme(scheme), colorContext, scheme === "custom" && color
            ? { value: Color.fromHexStyle(color) } : undefined);
          if (!("color" in theme)) throw new Error(`Unsupported local color theme: ${scheme}.`);
          return location => theme.color(location, false);
        });
      } finally {
        secondary?.detach(colorContext);
      }
      const update = plugin.state.data.build();
      if (appearance.colors.length) update.to(representation)
        .apply(StateTransforms.Representation.OverpaintStructureRepresentation3DFromBundle, { layers: appearance.colors });
      if (appearance.transparency.length) {
        update.to(representation)
          .apply(StateTransforms.Representation.TransparencyStructureRepresentation3DFromBundle, { layers: appearance.transparency });
      }
      if (appearance.colors.length || appearance.transparency.length) await update.commit({ revertOnError: true });
    }
    if (traceResidues.size || lineAtoms.size) {
      this.residueDisplay.set(structure.entryId, {
        representations: cartoonRepresentations, traces: traceResidues,
        outlines: outlineResidues(structure, traceResidues, cartoonAtoms, atomDetail, lineAtoms),
      });
    } else this.residueDisplay.delete(structure.entryId);
  }

  private async addMovementCue(source: ViewerStructure, loaded: LoadedStructure) {
    const plugin = this.plugin;
    if (!plugin) return;
    const visible = new Set(this.previewRenderedAtoms.get(source.entryId)?.map(atom => atom.atom_id) ?? []);
    const hidden = new Set(source.settings.selection_hidden_atoms);
    const loci = this.lociFor([...(this.previewTargetIds.get(source.entryId) ?? [])]
      .filter(id => visible.has(id) && !hidden.has(id))
      .map(atom_id => ({ structure_id: source.entryId, atom_id })));
    if (!loci) return;
    const component = await plugin.builders.structure.tryCreateComponent(loaded.structureRef, {
      type: { name: "bundle", params: StructureElement.Bundle.fromLoci(loci) }, nullIfEmpty: true, label: "Selected atoms: movement preview",
    }, `movement-preview-${source.entryId}`);
    if (!component) return;
    this.movementCueRefs.set(source.entryId, component.ref);
    await plugin.builders.structure.representation.addRepresentation(component, { type: "spacefill", typeParams: movementCueParams, color: "element-symbol" });
    this.applySelection();
    this.commitScene();
  }

  private async restorePreviewRepresentations(source: ViewerStructure) {
    const cue = this.movementCueRefs.get(source.entryId);
    this.movementCueRefs.delete(source.entryId);
    this.previewRenderedAtoms.delete(source.entryId);
    this.previewTargetIds.delete(source.entryId);
    if (cue) await this.plugin?.state.data.build().delete(cue).commit();
    this.commitScene();
  }

  private pocketSurfaces() {
    return this.structures.flatMap(source => Object.entries(source.pockets ?? {}).map(([surfaceId, pocket]) => ({
      entryId: source.entryId, surfaceId, pocket,
    })));
  }

  private async detachSurface(entryId: string, surfaceId?: string) {
    if (!surfaceId) {
      for (const binding of [...this.surfaceBindings.values()].filter(item => item.entryId === entryId)) {
        await this.detachSurface(entryId, binding.surfaceId);
      }
      return;
    }
    const binding = this.findSurfaceBinding({ entryId, surfaceId });
    const surface = this.surfaceObject({ entryId, surfaceId })?.surface;
    if (!binding && !surface) return;
    const key = surfaceKey(entryId, binding?.channel ?? surface!.source.kind, surfaceId);
    binding?.controller.abort(); binding?.unregister?.();
    if (binding) detachSurfaceGeometry(binding.structure);
    this.surfaceBindings.delete(key);
    this.surfaceRenderedAtoms.delete(key);
    const ref = binding?.componentRef ?? this.surfaceRefs.get(key);
    this.surfaceRefs.delete(key);
    if (ref && this.plugin?.state.data.cells.has(ref)) await this.plugin.state.data.build().delete(ref).commit();
  }

  private async prepareSurfaces(entryId: string) {
    const source = this.structures.find(item => item.entryId === entryId);
    for (const surface of source?.settings.surface_objects ?? []) {
      await this.prepareSurface(entryId, surface.id);
    }
  }

  private async retireFrameSurfaces(entryId: string) {
    for (const [key, item] of this.frameSurfaces) {
      if (!item.sources.includes(entryId)) continue;
      this.frameSurfaces.delete(key);
      await this.detachSurface(item.entryId, item.surfaceId);
      await this.prepareSurface(item.entryId, item.surfaceId);
    }
  }

  private async prepareSurface(entryId: string, surfaceId: string, refresh = false) {
    const plugin = this.plugin;
    const loaded = this.loaded.get(entryId);
    const source = this.structures.find(item => item.entryId === entryId);
    const surface = source?.settings.surface_objects.find(item => item.id === surfaceId);
    if (!plugin || !loaded || !source || !surface) return;
    const definition = surface.source, channel = definition.kind;
    const definitionKey = surfaceDefinitionKey(source, surface);
    this.surfaceDefinitions.set(surfaceIdentityKey({ entryId, surfaceId }), definitionKey);
    let pocket = source.pockets?.[surfaceId];
    const key = surfaceKey(entryId, channel, surfaceId);
    const label = `${source.label} · ${surface.name}`;
    const hiddenStatus = (message: string, dependency = "hidden") => {
      this.surfaces.request(entryId, channel, label, dependency, null, () => {}, undefined, surfaceId);
      this.surfaces.markHidden(entryId, channel, surfaceId, message);
    };
    if (this.coordinatePreviews.has(entryId)) {
      hiddenStatus("Paused during coordinate preview", "preview-paused"); return;
    }
    if (!surface.visible || this.surfaceAppearance({ entryId, surfaceId }, surface).opacity <= 0) {
      hiddenStatus(!surface.visible ? "Hidden" : "Opacity is zero"); return;
    }
    if (channel === "pocket" && (this.pocketPreviewEntries.has(entryId) ||
      pocket?.seeds.some(seed => this.pocketPreviewEntries.has(seed.reference.structure_id)))) {
      hiddenStatus("Paused during coordinate preview", "preview-paused"); return;
    }
    const moving = movingSurfaceSources(this.structures, entryId, surface);
    const identity = surfaceIdentityKey({ entryId, surfaceId });
    let frameRevision = 0;
    if (moving.length) {
      const available = moving.every(item => {
        const sample = this.trajectoryFrames.get(item.entryId);
        return sample && sample.artifactId === item.artifactId;
      });
      if (refresh && available) {
        this.frameSurfaces.set(identity, { entryId, surfaceId, sources: moving.map(item => item.entryId),
          definition: definitionKey, revision: ++this.frameSurfaceRevision });
      }
      const requested = this.frameSurfaces.get(identity);
      if (!available || requested?.definition !== definitionKey) {
        this.surfaces.request(entryId, channel, label, "trajectory", null, () => {}, undefined, surfaceId);
        this.surfaces.markHidden(entryId, channel, surfaceId,
          refresh && !available ? "Wait for the trajectory frame to load." : "Hidden until refreshed on a displayed frame.", "paused");
        return;
      }
      frameRevision = requested.revision;
      if (pocket) pocket = displayedPocket(pocket, moving, this.trajectoryFrames);
    }
    const nonpolar = new Set<number>();
    for (const unit of loaded.structure.units) {
      if (!Unit.isAtomic(unit)) continue;
      for (let index = 0; index < unit.elements.length; index++) {
        const element = unit.elements[index];
        if (isHydrogen(loaded.structure, unit, element, "non-polar")) {
          nonpolar.add(loaded.atomIds[unit.model.atomicHierarchy.atomSourceIndex.value(element)]);
        }
      }
    }
    const isolated = this.isolation === null ? null : new Set(this.isolation.filter(atom => atom.structure_id === entryId).map(atom => atom.atom_id));
    const visible = visibleRepresentationAtomIds(source, isolated, nonpolar);
    const ids = definition.kind === "fragment" ? definition.atom_ids.filter(id => visible.has(id))
      : definition.kind === "entry" ? [...visible].sort((a, b) => a - b)
      : receptorIds(entryId, definition, source.hierarchy.components.filter(component => component.category === "protein")
        .flatMap(component => componentAtomIds(source.normalized, component)));
    const loci = this.lociFor(ids.map(atom_id => ({ structure_id: entryId, atom_id })));
    let revision = this.surfaceSourceRevisions.get(source.normalized);
    if (revision === undefined) { revision = ++this.nextSurfaceSourceRevision; this.surfaceSourceRevisions.set(source.normalized, revision); }
    const dependencyKey = `${channel}:${frameRevision}:${revision}:${ids.join(",")}:${channel === "pocket" ? `${definition.profile}:${pocket?.dependencyKey}:${pocket?.radius}` : SURFACE_PROFILE.id}`;
    const unavailable = channel === "pocket" ? pocket?.unavailable ?? (!pocket ? "Loading current pocket inputs…" : undefined) : undefined;
    if (channel === "pocket" && !source.settings.components.protein) {
      hiddenStatus("Protein hidden", dependencyKey); return;
    }
    if (channel === "pocket" && unavailable) {
      this.surfaces.request(entryId, channel, label, dependencyKey, null, () => {}, unavailable, surfaceId); return;
    }
    if (!loci) {
      if (channel === "pocket") this.surfaces.request(entryId, channel, label, dependencyKey, null, () => {}, "No protein context is available.", surfaceId);
      else hiddenStatus(isolated ? "Hidden by isolation or display filters" : "Hidden by display filters", dependencyKey);
      return;
    }
    const component = await plugin.builders.structure.tryCreateComponent(loaded.structureRef, {
      type: { name: "bundle", params: StructureElement.Bundle.fromLoci(loci) }, nullIfEmpty: true, label,
    }, `surface-${key}`);
    if (!component?.obj) return;
    this.surfaceRefs.set(key, component.ref);
    const binding: SurfaceBinding = { controller: new AbortController(), entryId, surfaceId, channel,
      definition: definitionKey, componentRef: component.ref, structure: component.obj.data,
      atomIds: loaded.atomIds, ids, visible, isolated, received: false, mappingBytes: 0 };
    this.surfaceBindings.set(key, binding);
    const notify = (geometry?: SurfaceGeometry) => {
      if (!this.surfaceBindingCurrent(binding)) return;
      if (binding.geometry !== geometry) { binding.mapped = undefined; binding.displayGeometry = undefined; binding.mappingBytes = 0; }
      binding.received = true; binding.geometry = geometry;
      void this.scheduleSurfaceUpdate({ entryId, surfaceId }).catch((error: unknown) => {
        if (this.surfaceBindingCurrent(binding)) this.surfaces.fail(entryId, channel,
          error instanceof Error ? error.message : "Surface display failed.", false, surfaceId, true);
      });
    };
    const reduced = source.normalized.atoms.length >= 250_000 ? "Large entry uses reduced detail." : undefined;
    // Capture the matching immutable calculation snapshot, not a disposable selector.
    // A queued request can outlive its renderer component during an appearance rebuild.
    // Typed inputs remain lazy; changed molecular dependencies cancel this request.
    const calculationStructure = component.obj.data;
    this.surfaces.request(entryId, channel, label, dependencyKey, reduced ? null : () => {
      const input = surfaceInput(calculationStructure, loaded.atomIds, channel);
      if (pocket && definition.kind === "pocket") input.pocket = createPocketCrop(pocket.seeds, pocket.radius, definition.profile);
      return input;
    }, notify, reduced, surfaceId);
  }

  private async addSurfaceFallback(component: string) {
    if (!this.plugin) return;
    const profile = molstarRepresentationProfile("line", { opacity: 1, hydrogenMode: "all", exactTarget: true });
    return this.plugin.builders.structure.representation.addRepresentation(component, {
      type: profile.type, typeParams: profile.typeParams, color: "element-symbol",
    });
  }

  private indexModels(
    entryId: string,
    structure: Structure,
    atomIds: number[],
  ): void {
    for (const unit of structure.units) {
      this.models.set(unit.model, { entryId, atomIds });
    }
  }

  private applySelection(): void {
    const plugin = this.plugin;
    if (!plugin) return;
    plugin.managers.interactivity.lociSelects.deselectAll();
    const byEntry = new Map<string, Set<number>>();
    for (const reference of this.pendingSelection) {
      const selected = byEntry.get(reference.structure_id) ?? new Set<number>();
      selected.add(reference.atom_id);
      byEntry.set(reference.structure_id, selected);
    }
    for (const [entryId, selectedAtomIds] of byEntry) {
      const loaded = this.loaded.get(entryId);
      if (!loaded) continue;
      const elements: StructureElement.Loci["elements"][number][] = [];
      for (const unit of loaded.structure.units) {
        if (!Unit.isAtomic(unit)) continue;
        const indices: UnitIndex[] = [];
        for (let unitIndex = 0; unitIndex < unit.elements.length; unitIndex += 1) {
          const modelElement = unit.elements[unitIndex];
          const sourceIndex =
            unit.model.atomicHierarchy.atomSourceIndex.value(modelElement);
          const atomId = loaded.atomIds[sourceIndex];
          if (atomId !== undefined && selectedAtomIds.has(atomId)) {
            indices.push(unitIndex as UnitIndex);
          }
        }
        if (indices.length > 0) {
          elements.push({
            unit,
            indices: OrderedSet.ofSortedArray(indices),
          });
        }
      }
      if (elements.length > 0) {
        plugin.managers.interactivity.lociSelects.select(
          { loci: StructureElement.Loci(loaded.structure, elements) },
          false,
        );
      }
    }
    this.refreshSelectedOutline(byEntry);
  }

  private lociFor(atoms: AtomReference[]): StructureElement.Loci | null {
    const byEntry = new Map<string, Set<number>>();
    for (const reference of atoms) {
      const selected = byEntry.get(reference.structure_id) ?? new Set<number>();
      selected.add(reference.atom_id);
      byEntry.set(reference.structure_id, selected);
    }
    const locis: StructureElement.Loci[] = [];
    for (const [entryId, selectedAtomIds] of byEntry) {
      const loaded = this.loaded.get(entryId);
      if (!loaded) continue;
      const elements: StructureElement.Loci["elements"][number][] = [];
      for (const unit of loaded.structure.units) {
        if (!Unit.isAtomic(unit)) continue;
        const indices: UnitIndex[] = [];
        for (let unitIndex = 0; unitIndex < unit.elements.length; unitIndex += 1) {
          const sourceIndex = unit.model.atomicHierarchy.atomSourceIndex.value(
            unit.elements[unitIndex],
          );
          if (selectedAtomIds.has(loaded.atomIds[sourceIndex])) {
            indices.push(unitIndex as UnitIndex);
          }
        }
        if (indices.length) elements.push({ unit, indices: OrderedSet.ofSortedArray(indices) });
      }
      if (elements.length) locis.push(StructureElement.Loci(loaded.structure, elements));
    }
    if (locis.length === 0) return null;
    if (locis.length === 1) return locis[0];
    let combined = locis[0];
    for (const loci of locis.slice(1)) combined = StructureElement.Loci.union(combined, loci);
    return combined;
  }

  private retireSavedMeasurements(): void {
    this.measurementEpoch++;
    this.savedMeasurementBatch?.retire();
    this.savedMeasurementBatch = undefined;
    this.measurementRefs = [];
    for (const batch of this.stagedMeasurementBatches) batch.retire();
  }

  private applyMeasurements(sourceOwner?: undefined, installing?: string): Promise<void>;
  private applyMeasurements(sourceOwner: MeasurementSourceOwner): Promise<void | (() => void)>;
  private async applyMeasurements(sourceOwner?: MeasurementSourceOwner, installing?: string): Promise<void | (() => void)> {
    const plugin = this.plugin, canvas = plugin?.canvas3d;
    const epoch = this.measurementEpoch, generation = this.generation;
    const operation = this.interactionSourceOperation;
    const current = (completed: boolean) => !this.disposed && this.plugin === plugin && this.plugin?.canvas3d === canvas
      && epoch === this.measurementEpoch && generation === this.generation && operation === this.interactionSourceOperation
      && (!completed && sourceOwner?.generation === generation && sourceOwner.operation === operation
        || this.boundGeneration === generation && this.interactionSourceGeneration === generation
          && this.interactionSourceCompleted === operation && !this.interactionSourceError)
      && !this.modelPreview && !this.coordinatePreviews.size && !this.interactionPreviewEntries.size
      && !this.pocketPreviewEntries.size;
    if (!plugin || !canvas || !current(false)) return;
    const data = savedMeasurementData(this.measurements, reference => this.lociFor([reference]),
      id => id === installing || this.trajectoryFrames.has(id));
    if (!data.records.length) {
      this.savedMeasurementBatch?.retire();
      this.savedMeasurementBatch = undefined;
      this.measurementRefs = [];
      return;
    }
    const batch = new SavedMeasurementBatch(data, { webgl: canvas.webgl, ...plugin.representation.structure.themes });
    this.stagedMeasurementBatches.add(batch);
    let deferredPublication = false;
    let publicationSettled = false;
    const publish = () => {
      if (publicationSettled) return;
      publicationSettled = true;
      try {
        if (!current(true)) { batch.retire(); return; }
        this.savedMeasurementBatch?.retire();
        if (!batch.attach(canvas)) return;
        if (!current(true)) { batch.retire(); return; }
        this.savedMeasurementBatch = batch;
        this.measurementRefs = data.records.map(record => record.id);
      } catch (error: unknown) { batch.retire(); throw error; }
      finally { this.stagedMeasurementBatches.delete(batch); }
    };
    try {
      if (!await batch.prepare(() => current(false)) || !current(false)) { batch.retire(); return; }
      if (sourceOwner) { deferredPublication = true; return publish; }
      publish();
    } catch (error: unknown) {
      batch.retire();
      if (current(false)) throw error;
    } finally {
      if (!deferredPublication) this.stagedMeasurementBatches.delete(batch);
    }
  }

  private async addStructureLabels(structure: ViewerStructure): Promise<void> {
    const labels = structure.settings.labels;
    const refs: string[] = [];
    this.labelRefs.set(structure.entryId, refs);
    const add = async (atoms: AtomReference[], text: string) => {
      const loci = this.lociFor(atoms);
      if (!loci) return;
      const result = await this.plugin?.managers.structure.measurement.addLabel(loci, {
        visualParams: { customText: text },
      });
      if (result) refs.push(result.selection.ref);
    };
    if (labels.structure) {
      await add(
        structure.normalized.atoms.map((atom) => ({
          structure_id: structure.entryId,
          atom_id: atom.id,
        })),
        structure.label,
      );
    }
    if (labels.atoms && structure.normalized.atoms.length <= 500) {
      const hidden = hiddenDetailAtoms(structure);
      for (const atom of structure.normalized.atoms) {
        if (hidden.has(atom.id)) continue;
        await add(
          [{ structure_id: structure.entryId, atom_id: atom.id }],
          `${atom.name} (${atom.element})`,
        );
      }
    }
    if (labels.residues && structure.normalized.residues.length <= 250) {
      for (const residue of structure.normalized.residues) {
        await add(
          structure.normalized.atoms
            .filter((atom) => atom.residue_id === residue.id)
            .map((atom) => ({ structure_id: structure.entryId, atom_id: atom.id })),
          `${residue.name} ${residue.author_number ?? residue.label_number ?? residue.id}`,
        );
      }
    }
    if (labels.chains) {
      for (const chain of structure.normalized.chains) {
        const residueIds = new Set(
          structure.normalized.residues
            .filter((residue) => residue.chain_id === chain.id)
            .map((residue) => residue.id),
        );
        await add(
          structure.normalized.atoms
            .filter((atom) => atom.residue_id && residueIds.has(atom.residue_id))
            .map((atom) => ({ structure_id: structure.entryId, atom_id: atom.id })),
          `Chain ${chain.name || "-"}`,
        );
      }
    }
  }

  private colorTheme(color: ColorScheme) {
    return nativeColorTheme(color);
  }
}
