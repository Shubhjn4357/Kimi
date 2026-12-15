import os
import shutil
import subprocess
import tarfile
import time
import urllib.request
from pathlib import Path

import gradio as gr
import httpx
from fastapi import Request
from fastapi.responses import JSONResponse, StreamingResponse

try:
    import spaces

    @spaces.GPU
    def _kimi_gpu_noop():
        return "ok"
except Exception:
    pass

ROOT_DIR = Path(__file__).resolve().parent
NODE_DIR = Path("/tmp/kimi-node")
NODE_VERSION = "v22.14.0"
BACKEND_PORT = "4000"
BACKEND_URL = f"http://127.0.0.1:{BACKEND_PORT}"


def ensure_node() -> Path:
    """Downloads a standalone Node.js v22 Linux binary into /tmp if not already present."""
    node_bin = NODE_DIR / "bin" / "node"
    if node_bin.exists():
        return NODE_DIR / "bin"

    arch = os.uname().machine if hasattr(os, "uname") else "x86_64"
    node_arch = "arm64" if arch in ("aarch64", "arm64") else "x64"
    tar_name = f"node-{NODE_VERSION}-linux-{node_arch}.tar.xz"
    url = f"https://nodejs.org/dist/{NODE_VERSION}/{tar_name}"
    tar_path = Path(f"/tmp/{tar_name}")

    print(f"[kimi-gradio] Downloading Node.js {NODE_VERSION} ({node_arch})...")
    urllib.request.urlretrieve(url, tar_path)

    with tarfile.open(tar_path, "r:xz") as tf:
        tf.extractall("/tmp")

    extracted = Path(f"/tmp/node-{NODE_VERSION}-linux-{node_arch}")
    if NODE_DIR.exists():
        shutil.rmtree(NODE_DIR)
    extracted.rename(NODE_DIR)
    tar_path.unlink(missing_ok=True)
    return NODE_DIR / "bin"


def start_node_backend():
    """Installs Node dependencies if missing and starts the Hono + Obscura + WebTorrent server."""
    bin_dir = ensure_node()
    env = os.environ.copy()
    env["PATH"] = f"{bin_dir}:{env.get('PATH', '')}"
    env["PORT"] = BACKEND_PORT
    env.pop("GRADIO_SERVER_PORT", None)
    env.pop("SERVER_PORT", None)

    npm_cmd = str(bin_dir / "npm")
    node_cmd = str(bin_dir / "node")
    npx_cmd = str(bin_dir / "npx")

    if not (ROOT_DIR / "node_modules").exists():
        print("[kimi-gradio] Installing backend npm dependencies...")
        subprocess.run([npm_cmd, "install", "--omit=dev"], cwd=ROOT_DIR, env=env, check=True)
        postinstall = ROOT_DIR / "node_modules" / "obscura-node" / "dist" / "utils" / "postinstall.js"
        if postinstall.exists():
            subprocess.run([node_cmd, str(postinstall)], cwd=ROOT_DIR, env=env, check=False)

    print(f"[kimi-gradio] Starting kimi Node backend on port {BACKEND_PORT}...")
    proc = subprocess.Popen([npx_cmd, "tsx", "src/index.ts"], cwd=ROOT_DIR, env=env)

    for _ in range(25):
        try:
            r = httpx.get(f"{BACKEND_URL}/api/kimi/health", timeout=1.0)
            if r.status_code == 200:
                print("[kimi-gradio] kimi backend is ready!")
                break
        except Exception:
            time.sleep(0.5)
    return proc


async def proxy_kimi(path: str, request: Request):
    """Streams /api/kimi/* requests (including SSE & HTTP 206 video ranges) to the Node backend."""
    target_url = f"{BACKEND_URL}/api/kimi/{path}"
    if request.url.query:
        target_url = f"{target_url}?{request.url.query}"

    headers = {k: v for k, v in request.headers.items() if k.lower() not in ("host", "content-length")}
    body = await request.body()

    client = httpx.AsyncClient(timeout=None)
    try:
        req = client.build_request(request.method, target_url, headers=headers, content=body)
        resp = await client.send(req, stream=True)

        async def iter_stream():
            try:
                async for chunk in resp.aiter_bytes():
                    yield chunk
            finally:
                await resp.aclose()
                await client.aclose()

        excluded = {"transfer-encoding", "connection", "keep-alive"}
        resp_headers = {k: v for k, v in resp.headers.items() if k.lower() not in excluded}
        return StreamingResponse(
            iter_stream(),
            status_code=resp.status_code,
            headers=resp_headers,
        )
    except Exception as exc:
        await client.aclose()
        return JSONResponse({"error": "Backend proxy error", "detail": str(exc)}, status_code=502)


backend_proc = start_node_backend()

with gr.Blocks(title="Kimi API Backend") as demo:
    gr.Markdown(
        "# Kimi API Backend\n"
        "Running **Hono + Obscura + WebTorrent** inside Hugging Face Gradio Space (Free Tier).\n\n"
        "- Health: `/api/kimi/health`\n"
        "- Docs: `/api/kimi/docs`\n"
        "- Feeds: `/api/kimi/feeds/all?category=anime|movie|tv`\n"
    )

if __name__ == "__main__":
    demo.launch(
        server_name="0.0.0.0",
        server_port=int(os.environ.get("GRADIO_SERVER_PORT", "7860")),
        prevent_thread_lock=True,
        ssr_mode=False,
    )
    fastapi_app = getattr(getattr(demo, "server", None), "app", None) or getattr(demo, "app", None)
    if fastapi_app is not None:
        fastapi_app.add_api_route(
            "/api/kimi/{path:path}",
            proxy_kimi,
            methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        )
        print("[kimi-gradio] Mounted /api/kimi/* proxy on Gradio FastAPI app.")

    # Keep main thread alive as long as the backend or Gradio is running
    try:
        demo.block_thread()
    except Exception:
        pass
    while True:
        time.sleep(10)
