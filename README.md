# Honda Tiger Revo engine simulator (3D)

An interactive 3D simulator of the Honda Tiger Revo engine (200 cc, single cylinder, air-cooled SOHC), built with Astro and Three.js (WebGL). The engine runs in real time at the RPM you choose. Click any part to see what it does, its formulas, and the same formulas filled in with the current numbers, updated every frame.

The UI is in Indonesian.

![Overview: crankshaft selected, live formulas in the side panel](docs/images/overview.png)

## Features

- **Running engine.** Piston, con rod, crankshaft, cam chain, camshaft, rocker arms, valves and springs all move with the crank angle θ (0–720°). The animation speed follows the RPM, with slow-motion options down to 1/300.
- **Live formulas.** Each part panel shows its formulas in LaTeX (KaTeX). Under every formula there is a green line with the current values substituted and the result, for example `T = 1 397 · 0,0311 · sin(100° + 16,9°) / cos 16,9° = 40,5 N·m`.
- **Every formula in one place.** The "Semua rumus" dialog groups everything from cylinder geometry, kinematics, the Otto cycle, crank torque, valve train, intake and carburettor, CDI ignition, and the drivetrain down to road speed.
- **Flow effects.** Animated intake air through the Keihin PE28 carburettor, fuel mixing, and exhaust gas.
- **Ignition.** Pulser, CDI, ignition coil and spark plug, with advance that follows RPM.
- **Six-speed gearbox with neutral.** Gear counts come from the parts catalogue, and road speed is calculated for each gear.
- **Engine tuning.** You can change:
  - bore (bore up), stroke (stroke up), and intake and exhaust valve sizes;
  - cam duration, valve timing and lift.

  Displacement, compression ratio and piston compression height are recalculated. The intake Mach index (Taylor) shows when the valves become too small for the bore and RPM. Warnings appear for:
  - valve heads that clash or hit the bore wall;
  - compression that is too high.
- **Charts.** Valve lift against crank angle, and a p–V diagram.

| Left side, intake stroke | All formulas |
| --- | --- |
| ![Left view](docs/images/left-view.png) | ![Formulas dialog](docs/images/formulas.png) |

![Right view: clutch side](docs/images/right-view.png)

## Getting started

Requires Node.js 22 or newer.

```sh
npm install
npm run dev      # http://localhost:4321
npm run build    # static site in dist/
npm run preview  # serve the build
```

### URL parameters

Open a specific view straight from the URL:

| Parameter | Example | Meaning |
| --- | --- | --- |
| `theta` | `theta=450` | Crank angle 0–720° (pauses the animation). θ = 0 is TDC at the start of the power stroke. |
| `part` | `part=kruk` | Select a part (ids are in `src/engine/model.ts`, e.g. `piston`, `stang`, `noken`, `klepIsap`). |
| `view` | `view=kiri` | Camera preset: `kanan` (right), `kiri` (left), `depan` (front), `atas` (top). |
| `focus` | `focus=karburator` | Zoom the camera to a part. |
| `rumus` | `rumus` | Open the formulas dialog. |

Example: `/?theta=450&view=kiri&part=noken`

## Project structure

| File | Contents |
| --- | --- |
| `src/engine/physics.ts` | Engine data (official vs estimated), custom geometry, and the core maths: piston motion, valve lift, cylinder pressure, cycle work, power, Mach index |
| `src/engine/calc.ts` | Formulas filled in with live values (TeX strings), per part |
| `src/engine/formulas.ts` | The grouped formula list for the "Semua rumus" dialog |
| `src/engine/info.ts` | Part descriptions, formulas, and live values |
| `src/engine/model.ts` | The 3D model, built from primitives and laid out after the KCJ8 parts catalogue and reference photos |
| `src/engine/charts.ts` | Valve-lift chart and p–V diagram |
| `src/engine/main.ts` | Scene, camera, selection, controls, live panels |
| `src/pages/index.astro` | Page layout and side panel |

## Data and accuracy

Official figures include:
- bore × stroke 63.5 × 62.2 mm;
- compression ratio 9.0 : 1;
- idle 1,400 rpm;
- gear and sprocket tooth counts from the Honda KCJ8 parts catalogue;
- con rod length 105.5 mm;
- crankshaft assembly about 4 kg.

Values marked **perkiraan** (estimate) in the UI were not found in a service manual:
- cam duration, valve timing and lift;
- ignition advance curve (taken from the Honda ATC200 as a reference);
- piston compression height;
- crank web size.

The 3D model is close to the real engine but is not a factory replica.

## Tech

[Astro](https://astro.build), [three.js](https://threejs.org), [KaTeX](https://katex.org), TypeScript.
