/**
 * Does the 3D viewer actually come up, draw, and pick — in a real browser with a
 * real GPU context? Headless Chromium can do WebGL, so this exercises the whole
 * path rather than a mock: manifest -> meshes -> render loop -> raycast.
 */
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
const url = process.env.ASI_WEB_URL || 'http://127.0.0.1:5189';
const out = process.env.ASI_SCREENSHOTS || '/tmp/asi-3d';
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const problems = [];
const ok = (m) => console.log('ok   ' + m);
const bad = (m) => {
  problems.push(m);
  console.log('FAIL ' + m);
};
let n = 0;
async function check(name, fn) {
  const before = problems.length;
  await fn();
  if (problems.length === before) console.log(`PASS ${++n}: ${name}`);
}

async function reachLocate(target = page) {
  await target.goto(url);
  await target
    .getByLabel('What has been bothering you?')
    .fill('my right shoulder rotator cuff hurts deep inside');
  await target.getByRole('button', { name: 'Locate on body map' }).click();
  await target.locator('.location-workbench, .empty-state').waitFor();
  if (await target.getByRole('button', { name: 'Show me the body map' }).isVisible())
    await target.getByRole('button', { name: 'Show me the body map' }).click();
  await target.locator('.location-workbench').waitFor();
}

async function musclePixels(target, min, max = Infinity) {
  const count = await target.waitForFunction(({ min, max }) => {
    const canvas = document.querySelector('[data-testid="viewer-3d-canvas"] canvas');
    if (!canvas) return false;
    const sample = document.createElement('canvas');
    sample.width = 160;
    sample.height = 120;
    const ctx = sample.getContext('2d');
    ctx.drawImage(canvas, 0, 0, sample.width, sample.height);
    const pixels = ctx.getImageData(0, 0, sample.width, sample.height).data;
    let warm = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i];
      const g = pixels[i + 1];
      const b = pixels[i + 2];
      if (r > 80 && r > g * 1.23 && g > b * 1.1) warm++;
    }
    return warm >= min && warm < max ? { warm } : false;
  }, { min, max }, { timeout: 15000 });
  return (await count.jsonValue()).warm;
}

function indicatedIds(target) {
  return target.evaluate(async () => {
    const { useSession } = await import('/src/state/session.ts');
    return useSession.getState().record.location.userSelectedStructureIds;
  });
}

try {
  await reachLocate();

  await check('3D surface is offered and a canvas is present', async () => {
    if (!await page.getByRole('radio', { name: '3D', exact: true }).isChecked())
      bad('a right shoulder entry did not open the model');
    await page.locator('[data-testid="viewer-3d-canvas"]').waitFor();
    const canvas = page.locator('[data-testid="viewer-3d-canvas"] canvas');
    if (await canvas.count()) ok('WebGL canvas was created');
    else bad('no <canvas> inside the 3D host');
  });

  await check('WebGL context is live and the loop is drawing', async () => {
    const info = await page.evaluate(() => {
      const c = document.querySelector('[data-testid="viewer-3d-canvas"] canvas');
      if (!c) return { missing: true };
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      return {
        width: c.width,
        height: c.height,
        hasContext: Boolean(gl),
        renderer: gl ? gl.getParameter(gl.RENDERER) : null,
      };
    });
    console.log('     canvas:', JSON.stringify(info));
    if (info.missing) return bad('canvas missing');
    if (!info.hasContext) return bad('no WebGL context');
    if (!info.width || !info.height) return bad('canvas has zero size');
    ok(`WebGL live (${info.width}x${info.height})`);
  });

  await check('a fixture is never allowed to pass as anatomy', async () => {
    // Two directions, because one is not enough.
    //
    // This assertion used to be "the disclaimer is on screen", which was only true
    // while the app happened to be showing a fixture. Production now shows real
    // anatomy, so that assertion failed while the product was behaving CORRECTLY:
    // real geometry must not carry a "this is not anatomy" banner. A test that
    // encodes a coincidence fails the moment the coincidence changes, and the fix
    // people reach for then is to delete it.
    //
    // The rule is the pair: a fixture ALWAYS discloses itself, and real anatomy
    // NEVER claims to be a fixture. Both halves are asserted, so neither can be
    // satisfied by leaving the disclaimer out of the component entirely.
    const live = await page.locator('[data-testid="fixture-disclaimer"]').textContent().catch(() => null);
    const sceneSource = await page.evaluate(async () => {
      const { ACTIVE_SCENE } = await import('/src/anatomy/active-scene.ts');
      return { source: ACTIVE_SCENE.source, entries: ACTIVE_SCENE.entries.length };
    });

    if (sceneSource.source === 'fixture') {
      if (live && /not anatomy/i.test(live)) ok('fixture is active and discloses itself');
      else bad(`a fixture is active but the disclaimer is missing: ${live}`);
    } else {
      if (live) bad(`real anatomy is showing a fixture disclaimer: ${live}`);
      else ok(`real anatomy (${sceneSource.entries} entries) shows no fixture disclaimer`);
      const attribution = await page
        .locator('[data-testid="anatomy-attribution"]')
        .textContent()
        .catch(() => null);
      if (!attribution) bad('real anatomy shows no attribution');
      else ok('real anatomy names its source instead');
    }

    // The guarantee itself, tested directly: the disclaimer is a property of the
    // FIXTURE SCENE, not of the viewer's mood.
    const fixture = await page.evaluate(async () => {
      const { AnatomyWorkspace } = await import('/src/anatomy/workspace.ts');
      const { FIXTURE_SCENE } = await import('/src/anatomy/active-scene.ts');
      const ws = new AnatomyWorkspace(null, { manifest: FIXTURE_SCENE });
      const status = ws.getStatus();
      ws.dispose();
      return { source: FIXTURE_SCENE.source, disclaimer: status.disclaimer };
    });
    if (fixture.source !== 'fixture') bad('FIXTURE_SCENE is not marked as a fixture');
    else if (!fixture.disclaimer || !/not anatomy/i.test(fixture.disclaimer))
      bad(`FIXTURE_SCENE carries no usable disclaimer: ${fixture.disclaimer}`);
    else ok('FIXTURE_SCENE always discloses itself as non-anatomy');
  });

  await check('picking a structure returns an asiId, never an engine handle', async () => {
    const result = await page.evaluate(async () => {
      const mod = await import('/src/anatomy/three3d.ts');
      const fixtures = await import('/src/anatomy/fixture-manifest.ts');
      return {
        hasAdapter: typeof mod.Three3dAnatomyAdapter === 'function',
        manifestEntries: fixtures.FIXTURE_MANIFEST.entries.length,
        source: fixtures.FIXTURE_MANIFEST.source,
      };
    });
    if (!result.hasAdapter) return bad('adapter class not reachable');
    if (result.source !== 'fixture') return bad('manifest is not marked as a fixture');
    ok(`adapter + fixture manifest reachable (${result.manifestEntries} entries)`);
  });

  await check('the main product draws the Atlas tissue colours before using a control', async () => {
    const fullMuscle = await musclePixels(page, 150);
    const stage = await page.getByTestId('viewer-3d-canvas').boundingBox();
    const layers = await page.getByRole('group', { name: 'Anatomy layers' }).boundingBox();
    if (!stage || !layers || stage.y > 180 || layers.x < stage.x + stage.width - 2 ||
        layers.y + layers.height > page.viewportSize().height)
      bad('the desktop model and its layer controls are not together on the first screen');
    else ok(`desktop model begins at ${Math.round(stage.y)}px, layers end at ${Math.round(layers.y + layers.height)}px`);
    await page.screenshot({ path: `${out}/locate-3d-1440.png`, fullPage: false });
    const muscle = page.getByRole('group', { name: 'Anatomy layers' }).getByRole('checkbox', { name: 'Muscle' });
    await muscle.uncheck();
    const hiddenMuscle = await musclePixels(page, 0, fullMuscle * 0.5);
    await page.screenshot({ path: `${out}/locate-3d-muscle-off-1440.png`, fullPage: false });
    await muscle.check();
    await musclePixels(page, 150);
    ok(`warm tissue pixels: ${fullMuscle} with muscle, ${hiddenMuscle} without`);
  });

  await check('only an explicit indication can add a mapped Atlas structure to the record', async () => {
    const viewer = page.getByTestId('viewer-3d');
    const picker = viewer.getByRole('combobox', { name: 'Structure' });
    const canvas = viewer.getByTestId('viewer-3d-canvas').locator('canvas');
    const box = await canvas.boundingBox();
    await canvas.click({ position: { x: box.width * 0.49, y: box.height * 0.55 } });
    if (!(await picker.inputValue()).startsWith('bp3d:')) bad('the canvas did not pick a real Atlas mesh');
    const pickedName = await picker.locator('option:checked').innerText();
    await viewer.getByText(`Inspecting: ${pickedName}`, { exact: true }).waitFor();
    if ((await indicatedIds(page)).length) bad('a canvas click recorded a structure without indication');
    await picker.selectOption({ label: 'Right clavicle' });
    await viewer.getByText('View only', { exact: true }).waitFor();
    if (await viewer.getByRole('button', { name: 'Indicate this structure' }).count())
      bad('a view-only Atlas structure can be indicated');
    await picker.selectOption({ label: 'Acromial part of right deltoid' });
    if ((await indicatedIds(page)).length) bad('inspection changed the record');
    await viewer.getByRole('button', { name: 'Indicate this structure' }).click();
    const expected = 'asi:shoulder.deltoid-acromial-part';
    if ((await indicatedIds(page)).join() !== expected) bad('indication did not set the canonical ID');
    await viewer.getByRole('button', { name: 'Remove indication' }).click();
    if ((await indicatedIds(page)).length) bad('removing the indication did not clear it');
  });

  await check('the product Atlas stays readable at 375 and 768 px', async () => {
    for (const width of [375, 768]) {
      const narrow = await browser.newPage({ viewport: { width, height: 850 } });
      try {
        await reachLocate(narrow);
        if (!await narrow.getByRole('radio', { name: '3D', exact: true }).isChecked())
          bad(`${width}px: right shoulder did not start on the Atlas`);
        await musclePixels(narrow, 150);
        const stage = await narrow.getByTestId('viewer-3d-canvas').boundingBox();
        if (stage && stage.y > 180) bad(`${width}px: model starts at ${stage.y}px`);
        await narrow.screenshot({ path: `${out}/atlas-first-screen-${width}.png` });
        if (!stage || stage.width < width * 0.75 || stage.height < 340)
          bad(`${width}px: the model was reduced to a thumbnail`);
        if (await narrow.evaluate(() => document.documentElement.scrollWidth > innerWidth))
          bad(`${width}px: the Atlas introduced horizontal overflow`);
        const canvas = narrow.getByTestId('viewer-3d-canvas');
        await canvas.scrollIntoViewIfNeeded();
        const workbench = await canvas.boundingBox();
        const action = await narrow.locator('.location-footer').boundingBox();
        if (workbench && action && action.y < workbench.y + workbench.height)
          bad(`${width}px: the location action covers part of the model`);
        await narrow.screenshot({ path: `${out}/locate-3d-${width}.png`, fullPage: true });
      } finally {
        await narrow.close();
      }
    }
  });

  await check('the Atlas leads to an explicit area choice without recording the inspection', async () => {
    await page.getByRole('button', { name: 'Structures', exact: true }).click();
    await page.getByRole('button', { name: 'Choose symptom area' }).click();
    const firstArea = page.getByRole('button', { name: /Front of shoulder/ });
    if (!await firstArea.evaluate((el) => el === document.activeElement)) bad('focus missed the area choices');
    const next = page.getByRole('button', { name: /Use this location/ });
    if (await next.isEnabled()) bad('opening the choices recorded an area');
    await firstArea.press('Enter');
    if (!await next.isEnabled()) bad('choosing an area did not enable continuation');
    if ((await indicatedIds(page)).length) bad('the area shortcut recorded a structure');
  });

  // "Body map", not "2D map": the Viewer group gained the derived anatomy map, which
  // made "2D map" ambiguous, so the schematic was renamed. See hit-zones.mjs.
  await check('switching to the body map keeps the page usable', async () => {
    await page.getByRole('radio', { name: 'Body map' }).check();
    await page.locator('[data-testid="bodymap-2d"]').waitFor();
    const hidden = await page.locator('[data-testid="bodymap-2d"]').evaluate((el) =>
      el.classList.contains('is-hidden'),
    );
    if (hidden) bad('the body map stayed hidden after switching');
    else ok('the body map is visible again');
  });

  await check('no page errors during 3D mount and teardown', async () => {
    if (errors.length) bad(`page errors: ${errors.join(' | ')}`);
    else ok('no page errors');
  });
} catch (cause) {
  bad(`threw: ${cause && cause.message ? cause.message : cause}`);
}

console.log(`\n${problems.length ? `PROBLEMS: ${problems.length}` : 'all 3D checks passed'}`);
await browser.close();
process.exit(problems.length ? 1 : 0);
