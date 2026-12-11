import { useEffect, useRef, useState, type ReactNode } from 'react';
import { REGIONS } from '@asi/shared';
import {
  AtlasScene,
  RIGHT_SHOULDER_ATLAS_ROOT,
  type AtlasManifest,
  type ManifestStructure,
} from '../atlas/atlas-scene.ts';
import { INITIAL_ATLAS_STATE, toggleSystem } from '../atlas/atlas-state.ts';
import { SYSTEM_BASE, SYSTEM_LABEL } from '../atlas/material-system.ts';
import { CAMERA_PRESETS, facingOf, type PresetName } from '../atlas/camera-presets.ts';
import type { WorkspaceStatus } from './workspace.ts';
import './shoulder-atlas.css';

const SHOULDER_IDS = new Set(
  REGIONS.shoulder.subRegions.flatMap((area) => area.structures.map((structure) => structure.id)),
);
const LAYERS = ['bone', 'muscle', 'artery', 'vein', 'skin'] as const;

function recordableId(structure: ManifestStructure | undefined): string | null {
  const id = structure?.canonicalAsiId;
  return structure?.laterality === 'right' && structure.symptomRecordSelectable === true &&
    id && SHOULDER_IDS.has(id) ? id : null;
}

interface ShoulderAtlasProps {
  toolbar: ReactNode;
  preset: PresetName;
  indicatedIds: readonly string[];
  onIndicate: (id: string) => void;
  onRemove: (id: string) => void;
  onChooseArea: () => void;
  onStatus: (status: WorkspaceStatus) => void;
}

export function ShoulderAtlas({ toolbar, preset, indicatedIds, onIndicate, onRemove, onChooseArea, onStatus }: ShoulderAtlasProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const directionRef = useRef<HTMLSpanElement>(null);
  const sceneRef = useRef<AtlasScene | null>(null);
  const statusRef = useRef(onStatus);
  statusRef.current = onStatus;

  const [manifest, setManifest] = useState<AtlasManifest | null>(null);
  const [state, setState] = useState(INITIAL_ATLAS_STATE);
  const [inspectedId, inspect] = useState<string | null>();
  const [framing, setFraming] = useState<'region' | 'body'>('region');
  const structures = manifest?.structures ?? [];
  const indicatedStructure = structures.find((structure) => {
    const id = recordableId(structure);
    return id !== null && indicatedIds.includes(id);
  });
  const selectedId = inspectedId === undefined ? indicatedStructure?.id ?? null : inspectedId;
  const selected = structures.find((structure) => structure.id === selectedId);
  const selectedCanonicalId = recordableId(selected);
  const isIndicated = selectedCanonicalId !== null && indicatedIds.includes(selectedCanonicalId);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let cancelled = false;
    const reportFailure = (reason: 'mount-failed' | 'context-lost', message: string) => {
      if (cancelled) return;
      statusRef.current({
        mode: '2d', ready: true, rendered: false, fallbackReason: reason, disclaimer: null, message,
      });
    };
    statusRef.current({
      mode: '2d', ready: false, rendered: false, fallbackReason: null, disclaimer: null, message: null,
    });

    let scene: AtlasScene;
    try {
      scene = new AtlasScene(host, {
        assetRoot: RIGHT_SHOULDER_ATLAS_ROOT,
        onSelect: inspect,
        onCamera: (eye, target) => {
          const label = CAMERA_PRESETS[facingOf({ eye, target })].label + ' view';
          const cue = directionRef.current;
          if (cue && cue.textContent !== label) cue.textContent = label;
        },
      });
    } catch {
      reportFailure('mount-failed', 'The 3D view could not start, so the body map is being used instead.');
      return;
    }
    sceneRef.current = scene;

    const canvas = scene.renderer.domElement;
    const onContextLost = (event: Event) => {
      event.preventDefault();
      reportFailure('context-lost', 'The 3D view stopped responding, so the body map is being used instead.');
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    const observer = new ResizeObserver(() => scene.resize());
    observer.observe(host);

    scene.load().then(() => {
      if (cancelled) return;
      const loaded = scene.manifest;
      if (!loaded || loaded.region !== 'shoulder' || loaded.side !== 'right') {
        throw new Error('Expected right shoulder anatomy');
      }
      setManifest(loaded);
      statusRef.current({
        mode: '3d', ready: true, rendered: true, fallbackReason: null,
        disclaimer: null, message: '3D viewer active.',
      });
    }).catch(() => {
      reportFailure('mount-failed', 'The right shoulder 3D view could not start, so the body map is being used instead.');
    });

    return () => {
      cancelled = true;
      observer.disconnect();
      canvas.removeEventListener('webglcontextlost', onContextLost);
      scene.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (manifest) sceneRef.current?.applyState({ ...state, selectedId });
  }, [manifest, selectedId, state]);

  useEffect(() => {
    if (!manifest) return;
    if (framing === 'body') sceneRef.current?.frameBody(preset);
    else {
      sceneRef.current?.frameRegion(preset);
      sceneRef.current?.setPresetImmediate(preset);
    }
  }, [framing, manifest, preset]);

  return (
    <div className="shoulder-atlas" data-testid="viewer-3d">
      <div className="shoulder-atlas__model">
        <div className="shoulder-atlas__stage">
          <div className="shoulder-atlas__canvas" ref={hostRef} data-testid={manifest ? 'viewer-3d-canvas' : undefined} />
          <span className="shoulder-atlas__direction" ref={directionRef} />
          <p className={manifest ? 'sr-only' : 'shoulder-atlas__loading'} role="status" data-testid="viewer-status">
            {manifest ? '3D viewer active.' : 'Loading right shoulder anatomy…'}
          </p>
        </div>
        <div className="shoulder-atlas__actions">
          <span role="status">
            {selected ? `Inspecting: ${selected.label}` : 'Tap to inspect · drag to rotate'}
          </span>
          <button type="button" onClick={onChooseArea}>Choose symptom area</button>
        </div>
      </div>
      <aside className="shoulder-atlas__controls" aria-label="Atlas controls">
        {manifest && (
          <>
            <div className="shoulder-atlas__framing" role="group" aria-label="Model framing">
              <span className="shoulder-atlas__label">Model framing</span>
              <button type="button" aria-pressed={framing === 'region'} onClick={() => setFraming('region')}>
                Shoulder
              </button>
              <button type="button" aria-pressed={framing === 'body'} onClick={() => setFraming('body')}>
                Whole body
              </button>
            </div>
            <fieldset className="shoulder-atlas__layers">
              <legend>Anatomy layers</legend>
              {LAYERS.map((system) => (
                <label key={system}>
                  <input
                    type="checkbox"
                    checked={state.systemVisibility[system] !== false}
                    onChange={() => setState((previous) => toggleSystem(previous, system))}
                  />
                  <span className="shoulder-atlas__swatch" style={{ backgroundColor: SYSTEM_BASE[system] }} aria-hidden="true" />
                  {SYSTEM_LABEL[system]}
                  <span className="shoulder-atlas__count" aria-hidden="true">
                    {structures.filter((structure) => structure.presentationSystem === system).length}
                  </span>
                </label>
              ))}
            </fieldset>
          </>
        )}
        {toolbar}
        {manifest && (
          <>
            <div className="shoulder-atlas__structure">
              <label>
                Structure
                <select value={selectedId ?? ''} onChange={(event) => inspect(event.target.value || null)}>
                  <option value="">Choose a structure</option>
                  {structures.map((structure) => <option key={structure.id} value={structure.id}>{structure.label}</option>)}
                </select>
              </label>
              {selectedCanonicalId ? (
                <button
                  type="button"
                  onClick={() => isIndicated ? onRemove(selectedCanonicalId) : onIndicate(selectedCanonicalId)}
                >
                  {isIndicated ? 'Remove indication' : 'Indicate this structure'}
                </button>
              ) : selected ? <p>View only</p> : null}
            </div>
            <p className="shoulder-atlas__credit" data-testid="anatomy-attribution">
              {manifest.provenance.attribution} · {manifest.provenance.licence}
            </p>
          </>
        )}
      </aside>
    </div>
  );
}
