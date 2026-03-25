# React + Vite + Babylon.js + xatlasjs GLB UV Workbench

A small browser app to:
- load a `.glb`
- inspect whether meshes have UV1 and UV2
- preview UV layouts on the model
- generate UV2 with `xatlasjs`
- export the updated scene back to GLB

## Run

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
npm run preview
```

## Auto-copy of WASM

This project includes a Vite plugin in `vite.config.ts` that copies the xatlas WASM file from:

- `node_modules/xatlasjs/dist/xatlas_web.wasm`
- or fallback `node_modules/xatlasjs/dist/xatlas.wasm`

to:

- `public/xatlas_web.wasm`

That means there is no manual copy step after install.

## Notes

- If the exact `xatlasjs` package version exposes a slightly different API shape in your environment, adjust the helper in `src/App.tsx` inside `generateUV2()`.
- GLB export uses `@babylonjs/serializers`.
