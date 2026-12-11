# Right shoulder Atlas in Locate

The owner approved the dark, tissue-coloured Atlas as the visual reference for the right shoulder. The reference is the [December 2 Atlas screenshot](right-shoulder-atlas-reference.png), from the standalone viewer merged in PR #17. The September V2 app design remains in PR #1, and the October app refinement remains in PR #11. The December 2 path-check predates this integration.

## Run from a checkout

From the repository root under Linux, use Node 24 and the pnpm version pinned in `package.json`.

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Open `http://localhost:5173/` and enter “my right shoulder hurts when I lift my arm” or choose a synthetic right-shoulder case. Right shoulder localisation opens the Atlas on desktop, tablet and phone. Desktop places the framing and tissue controls beside the model. Narrow screens stack them below it. Use **Viewer** to switch to a map.

- Check the front view and drag to orbit. **Whole body** establishes orientation and **Shoulder** returns to the region. Toggle **Muscle** and inspect the bone beneath it.
- Tap a mesh or use **Structure** with the keyboard. These actions inspect it. **Indicate this structure** records a mapped structure in the current location draft, and **Remove indication** reverses it. View-only structures such as the clavicle have no indication control.
- For a first visit, tap the model and read the inspected structure's name beside **Choose symptom area**. **Choose symptom area** takes you to the existing area buttons. Pick the closest area and continue. You can use this shortcut without naming or indicating any structure. Save the episode and reopen it from the health map to inspect the recorded location. If the 3D assets or WebGL fail, Locate continues on the body map.
- `/atlas.html` is the standalone reference for exploring models. Use the main app at `/` when accepting the product experience.

The runtime Atlas GLBs and manifests are versioned. The BodyParts3D source archive is needed only for rebuilding derived assets. On the original workstation it lives under the primary checkout's `assets/anatomy/source/`. For another machine, set `ASI_BP3D_SOURCE` to the extracted source directory. See [anatomy assets](../../assets/anatomy/README.md) for the source and attribution. Keep original materials and health-shaped local databases out of commits.

## Acceptance evidence

```bash
ASI_GATE_EVIDENCE_ROOT=/tmp/asi-evidence bash scripts/final-gates.sh three3d fallback locateflow userflow
```

The gate uses an isolated synthetic SQLite database. The evidence folder contains product screenshots named `locate-3d-1440.png`, `locate-3d-768.png`, and `locate-3d-375.png`, plus the muscle-off comparison and the per-gate logs. On the original workstation, `asi gates` puts these in the workspace's `evidence/` directory. The standalone Atlas gate has its own capture set.

Keep the standalone reference and same-journey product captures together when evaluating the visual result. Engineering checks cover colour on the first usable frame, layer changes, canonical selection, viewport size, fallback, and record continuity. Human review of anatomy and clinical rules is tracked separately.
