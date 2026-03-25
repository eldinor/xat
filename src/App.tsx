import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArcRotateCamera,
  Color3,
  Color4,
  DynamicTexture,
  Engine,
  HemisphericLight,
  Mesh,
  Scene,
  SceneLoader,
  StandardMaterial,
  Tools,
  Vector3,
  VertexBuffer,
} from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import { GLTF2Export } from "@babylonjs/serializers";
import xatlasBundle from "xatlasjs/dist/xatlas.js?raw";
import { Api as createXAtlasApi } from "xatlasjs/dist/node/api.mjs";

type MeshInfo = {
  id: number;
  name: string;
  mesh: Mesh;
  vertices: number;
  triangles: number;
  hasUV1: boolean;
  hasUV2: boolean;
};

type XAtlasLike = {
  loaded: boolean;
  createAtlas: () => void;
  addMesh: (
    indices: Uint16Array,
    positions: Float32Array,
    normals?: Float32Array | null,
    uvs?: Float32Array | null,
    meshObj?: unknown,
    useNormals?: boolean,
    useUVs?: boolean,
    scale?: number | [number, number, number]
  ) => unknown;
  generateAtlas: (
    chartOptions?: Record<string, unknown>,
    packOptions?: Record<string, unknown>,
    returnMeshes?: boolean
  ) => {
    meshes: Array<{
      index: Uint16Array | Uint32Array;
      vertex: {
        vertices: Float32Array;
        normals?: Float32Array;
        coords?: Float32Array;
        coords1: Float32Array;
      };
    }>;
  };
  destroyAtlas: () => void;
};

let xatlasPromise: Promise<XAtlasLike> | null = null;

function loadXAtlasModuleFactory() {
  const startToken = "954:e=>{";
  const endToken = "},t={};function r(";
  const start = xatlasBundle.indexOf(startToken);
  const end = xatlasBundle.indexOf(endToken, start);

  if (start === -1 || end === -1) {
    throw new Error("Could not extract xatlas web module from bundle.");
  }

  let moduleBody = xatlasBundle.slice(start + startToken.length, end);
  if (moduleBody.endsWith("}")) {
    moduleBody = moduleBody.slice(0, -1);
  }

  const factory = new Function(
    "document",
    "self",
    "window",
    `const e = { exports: {} }; ${moduleBody}; return e.exports;`
  );

  return factory(document, globalThis, globalThis) as (
    params?: Record<string, unknown>
  ) => Promise<any>;
}

const XAtlasApi = createXAtlasApi(loadXAtlasModuleFactory());

function getMeshInfo(mesh: Mesh): MeshInfo {
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind) ?? [];
  const indices = mesh.getIndices() ?? [];
  return {
    id: mesh.uniqueId,
    name: mesh.name || `mesh-${mesh.uniqueId}`,
    mesh,
    vertices: Math.floor(positions.length / 3),
    triangles: Math.floor(indices.length / 3),
    hasUV1: !!mesh.getVerticesData(VertexBuffer.UVKind)?.length,
    hasUV2: !!mesh.getVerticesData(VertexBuffer.UV2Kind)?.length,
  };
}

function buildUVPreviewTexture(scene: Scene, mesh: Mesh, channel: "uv1" | "uv2", size = 1024) {
  const kind = channel === "uv1" ? VertexBuffer.UVKind : VertexBuffer.UV2Kind;
  const uvs = mesh.getVerticesData(kind);
  const indices = mesh.getIndices();
  const tex = new DynamicTexture(`uv-preview-${mesh.uniqueId}-${channel}`, { width: size, height: size }, scene, false);
  const ctx = tex.getContext();

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = "#000000";
  ctx.lineWidth = 1;

  if (uvs && indices) {
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i] * 2;
      const b = indices[i + 1] * 2;
      const c = indices[i + 2] * 2;

      const ax = uvs[a] * size;
      const ay = (1 - uvs[a + 1]) * size;
      const bx = uvs[b] * size;
      const by = (1 - uvs[b + 1]) * size;
      const cx = uvs[c] * size;
      const cy = (1 - uvs[c + 1]) * size;

      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.lineTo(cx, cy);
      ctx.closePath();
      ctx.stroke();
    }
  }

  tex.update();
  return tex;
}

function applyUVPreview(scene: Scene, mesh: Mesh, channel: "uv1" | "uv2") {
  const mat = new StandardMaterial(`uv-preview-mat-${mesh.uniqueId}-${channel}`, scene);
  mat.diffuseTexture = buildUVPreviewTexture(scene, mesh, channel);
  mat.emissiveColor = Color3.White();
  mat.specularColor = Color3.Black();
  mesh.material = mat;
}

async function loadGlbIntoScene(scene: Scene, file: File): Promise<MeshInfo[]> {
  const url = URL.createObjectURL(file);
  try {
    const result = await SceneLoader.ImportMeshAsync("", url, "", scene, undefined, ".glb");
    const meshes = result.meshes.filter((m): m is Mesh => m instanceof Mesh && !!m.getIndices());
    return meshes.map(getMeshInfo);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function getXAtlas(): Promise<XAtlasLike> {
  if (!xatlasPromise) {
    xatlasPromise = new Promise<XAtlasLike>((resolve) => {
      const instance = new (XAtlasApi as any)(
        () => resolve(instance),
        (path: string) => (path === "xatlas.wasm" ? "/xatlas_web.wasm" : path)
      );
    });
  }

  return xatlasPromise;
}

async function generateUV2(mesh: Mesh, padding = 2) {
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
  const normals = mesh.getVerticesData(VertexBuffer.NormalKind);
  const indices = mesh.getIndices();

  if (!positions || !indices) {
    throw new Error(`Mesh "${mesh.name}" has no indexed geometry.`);
  }

  const xatlas = await getXAtlas();
  const maxIndex = Math.max(...indices);
  if (maxIndex > 65535) {
    throw new Error(`Mesh "${mesh.name}" has more than 65535 vertices after indexing, which xatlasjs 0.2.0 cannot accept.`);
  }

  xatlas.createAtlas();
  try {
    const uv1 = mesh.getVerticesData(VertexBuffer.UVKind);

    xatlas.addMesh(
      new Uint16Array(indices),
      new Float32Array(positions),
      normals ? new Float32Array(normals) : null,
      uv1 ? new Float32Array(uv1) : null,
      mesh,
      !!normals,
      !!uv1
    );

    const atlas = xatlas.generateAtlas(undefined, { padding }, true);
    const output = atlas.meshes?.[0];
    if (!output?.vertex?.coords1 || !output.index) {
      throw new Error("xatlas mesh output missing UVs or remapped indices.");
    }

    mesh.setVerticesData(VertexBuffer.PositionKind, output.vertex.vertices, true);
    if (output.vertex.normals?.length) {
      mesh.setVerticesData(VertexBuffer.NormalKind, output.vertex.normals, true);
    }
    if (output.vertex.coords?.length) {
      mesh.setVerticesData(VertexBuffer.UVKind, output.vertex.coords, true);
    }
    mesh.setVerticesData(VertexBuffer.UV2Kind, output.vertex.coords1, true);
    mesh.setIndices(Array.from(output.index), undefined, true);
  } finally {
    xatlas.destroyAtlas();
  }
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<Engine | null>(null);
  const sceneRef = useRef<Scene | null>(null);

  const [meshInfos, setMeshInfos] = useState<MeshInfo[]>([]);
  const [selectedMeshId, setSelectedMeshId] = useState<number | null>(null);
  const [padding, setPadding] = useState(2);
  const [status, setStatus] = useState("Load a GLB to inspect UVs and generate UV2 with xatlas.");
  const [busy, setBusy] = useState(false);
  const [previewChannel, setPreviewChannel] = useState<"uv1" | "uv2">("uv1");
  const [previewAll, setPreviewAll] = useState(true);

  useEffect(() => {
    if (!canvasRef.current) return;

    const engine = new Engine(canvasRef.current, true, { preserveDrawingBuffer: true, stencil: true, antialias: true });
    const scene = new Scene(engine);
    scene.clearColor = new Color4(0.96, 0.97, 0.99, 1);

    const camera = new ArcRotateCamera("camera", Math.PI / 2, Math.PI / 3, 5, Vector3.Zero(), scene);
    camera.attachControl(canvasRef.current, true);
    camera.wheelDeltaPercentage = 0.01;

    const light = new HemisphericLight("light", new Vector3(0, 1, 0), scene);
    light.intensity = 1.15;

    engine.runRenderLoop(() => scene.render());
    const onResize = () => engine.resize();
    window.addEventListener("resize", onResize);

    engineRef.current = engine;
    sceneRef.current = scene;

    return () => {
      window.removeEventListener("resize", onResize);
      scene.dispose();
      engine.dispose();
    };
  }, []);

  const selectedMesh = useMemo(
    () => meshInfos.find((m) => m.id === selectedMeshId) ?? null,
    [meshInfos, selectedMeshId]
  );

  function clearSceneAssets(scene: Scene) {
    scene.meshes.slice().forEach((m) => m.dispose(false, true));
    scene.materials.slice().forEach((m) => m.dispose());
    scene.textures.slice().forEach((t) => t.dispose());
  }

  function refreshPreview(channel: "uv1" | "uv2", target?: MeshInfo | null) {
    const scene = sceneRef.current;
    if (!scene) return;

    const targets = previewAll ? meshInfos : target ? [target] : selectedMesh ? [selectedMesh] : [];
    const kind = channel === "uv1" ? VertexBuffer.UVKind : VertexBuffer.UV2Kind;

    for (const info of targets) {
      if (info.mesh.getVerticesData(kind)?.length) {
        applyUVPreview(scene, info.mesh, channel);
      }
    }
  }

  async function onPickFile(file?: File) {
    const scene = sceneRef.current;
    if (!file || !scene) return;

    setBusy(true);
    try {
      clearSceneAssets(scene);
      const infos = await loadGlbIntoScene(scene, file);
      setMeshInfos(infos);
      setSelectedMeshId(infos[0]?.id ?? null);
      setStatus(`Loaded ${file.name} with ${infos.length} mesh(es).`);
      if (infos[0]) {
        window.setTimeout(() => refreshPreview(previewChannel, infos[0]), 0);
      }
    } catch (error) {
      setStatus(`Import failed: ${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function onGenerateUV2() {
    if (!selectedMesh) return;

    setBusy(true);
    try {
      await generateUV2(selectedMesh.mesh, padding);
      const next = meshInfos.map((m) => (m.id === selectedMesh.id ? getMeshInfo(m.mesh) : m));
      setMeshInfos(next);
      setPreviewChannel("uv2");
      setStatus(`Generated UV2 for ${selectedMesh.name}.`);
      window.setTimeout(() => refreshPreview("uv2", selectedMesh), 0);
    } catch (error) {
      setStatus(`UV generation failed: ${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function onExport() {
    const scene = sceneRef.current;
    if (!scene) return;

    try {
      const glb = await GLTF2Export.GLBAsync(scene, "uv-workbench-output");
      glb.downloadFiles();
      setStatus("Exported updated GLB.");
    } catch (error) {
      setStatus(`Export failed: ${String(error)}`);
    }
  }

  function onResetMaterials() {
    const scene = sceneRef.current;
    if (!scene) return;
    for (const m of scene.meshes) {
      if (m instanceof Mesh) m.material = null;
    }
    setStatus("Reset preview materials.");
  }

  useEffect(() => {
    if (meshInfos.length) refreshPreview(previewChannel);
  }, [previewChannel, previewAll]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="app">
      <div className="panel">
        <div className="panel-inner">
          <h1>GLB UV Workbench</h1>
          <div className="small">React + Vite + Babylon.js + xatlasjs. Load a GLB, inspect UV1/UV2, generate UV2, and export the updated GLB.</div>

          <h2>File</h2>
          <div className="controls">
            <input type="file" accept=".glb" onChange={(e) => onPickFile(e.target.files?.[0])} />
          </div>

          <h2>Preview</h2>
          <div className="controls">
            <div className="row">
              <button className="secondary" disabled={!meshInfos.length} onClick={() => setPreviewChannel("uv1")}>Preview UV1</button>
              <button className="secondary" disabled={!meshInfos.length} onClick={() => setPreviewChannel("uv2")}>Preview UV2</button>
            </div>
            <label className="row">
              <input type="checkbox" checked={previewAll} onChange={(e) => setPreviewAll(e.target.checked)} />
              Apply preview to all meshes
            </label>
          </div>

          <h2>xatlas</h2>
          <label htmlFor="padding">Atlas padding: {padding}px</label>
          <input id="padding" type="range" min={1} max={16} step={1} value={padding} onChange={(e) => setPadding(Number(e.target.value))} />
          <div className="controls">
            <button disabled={!selectedMesh || busy} onClick={onGenerateUV2}>Generate UV2</button>
            <button className="secondary" disabled={!meshInfos.length || busy} onClick={onExport}>Export GLB</button>
            <button className="secondary" disabled={!meshInfos.length} onClick={onResetMaterials}>Reset materials</button>
          </div>

          <div className="status">{status}</div>

          <h2>Meshes</h2>
          <div className="mesh-list">
            {meshInfos.length === 0 && <div className="small">No model loaded yet.</div>}
            {meshInfos.map((info) => (
              <div
                key={info.id}
                className={`mesh-item ${info.id === selectedMeshId ? "active" : ""}`}
                onClick={() => setSelectedMeshId(info.id)}
              >
                <div><strong>{info.name}</strong></div>
                <div className="small">
                  {info.vertices} verts · {info.triangles} tris · UV1 {info.hasUV1 ? "✓" : "—"} · UV2 {info.hasUV2 ? "✓" : "—"}
                </div>
              </div>
            ))}
          </div>

          <div className="footer-note">
            This version auto-copies the xatlas WASM into <code>public/xatlas_web.wasm</code> through the Vite plugin during dev/build, so there is no manual step after <code>npm install</code>.
          </div>
        </div>
      </div>

      <div className="viewport">
        <canvas ref={canvasRef} />
      </div>
    </div>
  );
}
