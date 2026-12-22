import { Model, type Structure } from "molstar/lib/mol-model/structure";
import { Time } from "molstar/lib/mol-model/structure/coordinates/coordinates";
import { IndexPairBonds } from "molstar/lib/mol-model-formats/structure/property/bonds/index-pair";
import type { PluginUIContext } from "molstar/lib/mol-plugin-ui/context";
import { PluginStateObject } from "molstar/lib/mol-plugin-state/objects";
import { StateSelection } from "molstar/lib/mol-state";
import { RuntimeContext } from "molstar/lib/mol-task";
import { Theme } from "molstar/lib/mol-theme/theme";

function sampleModel(base: Model, xyz: Float32Array): Model {
  const count = base.atomicHierarchy.atoms._rowCount;
  if (xyz.length !== count * 3) throw Error("Trajectory atom count changed.");
  const x = new Float32Array(count), y = new Float32Array(count), z = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    x[i] = xyz[3 * i];
    y[i] = xyz[3 * i + 1];
    z[i] = xyz[3 * i + 2];
  }
  // Preserve the canonical graph but invalidate conformation-specific properties
  // (in particular helix orientation and model center). Mol* owns these copies
  // and may permute them in place according to atomSourceIndex.
  const model: Model = {
    ...base,
    atomicConformation: Model.getAtomicConformationFromFrame(base, {
      elementCount: count, x, y, z, time: Time(0, "step"), xyzOrdering: { isIdentity: true },
    }),
    _dynamicPropertyData: {},
  };
  const pairs = IndexPairBonds.Provider.get(base);
  if (!pairs) throw Error("Trajectory connectivity is unavailable.");
  IndexPairBonds.Provider.set(model, pairs);
  return model;
}

/**
 * Transient fixed-topology draw. Keep the plugin tree at its settled frame,
 * update only the native visuals owned by this root and reuse their buffers.
 * The caller serializes draws, refreshes the picking map and commits a normal
 * coordinate update on settle, on failure or before a plugin tree edit.
 */
export async function updateTrajectoryGeometry(
  plugin: PluginUIContext,
  loaded: { structureRef: string; structure: Structure },
  xyz: Float32Array,
): Promise<Structure | undefined> {
  const canvas = plugin.canvas3d;
  if (!canvas || loaded.structure.models.length !== 1) return;
  const cells = plugin.state.data.select(StateSelection.Generators.ofType(
    PluginStateObject.Molecule.Structure.Representation3D, loaded.structureRef,
  ));
  const { registry, themes } = plugin.representation.structure;
  const base = loaded.structure.models[0];
  const layers = [];
  for (const cell of cells) {
    const native = cell.obj?.data;
    const params = cell.params?.values as { type: { name: string; params: Record<string, unknown> } } | undefined;
    if (!native || !params || native.sourceData.models.length !== 1 ||
      native.sourceData.models[0].id !== base.id ||
      !["cartoon", "backbone", "ball-and-stick", "line", "spacefill"].includes(params.type.name)) return;
    layers.push({ native, params, provider: registry.get(params.type.name) });
  }
  if (!layers.length) return;

  const model = sampleModel(base, xyz);
  const root = loaded.structure.remapModel(model);
  const context = { runtime: RuntimeContext.Synchronous, assetManager: plugin.managers.asset, errorContext: plugin.errorContext };
  for (const { native, params, provider } of layers) {
    const component = native.sourceData.remapModel(model);
    const data = provider.getData?.(component, params.type.params) ?? component;
    await provider.ensureCustomProperties?.attach(context, data);
    try {
      const target = { structure: data };
      await Theme.ensureDependencies(context, themes, target, params);
      try {
        native.repr.setTheme(Theme.create(themes, target, params));
        await native.repr.createOrUpdate(native.repr.props, data).run();
        canvas.update(native.repr, false);
      } finally {
        Theme.releaseDependencies(themes, target, params);
      }
    } finally {
      provider.ensureCustomProperties?.detach(data);
    }
  }
  return root;
}
