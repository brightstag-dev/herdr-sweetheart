// Shared by the dialogue's inline pictures (main.js) and Ctrl+clicked image paths in the
// terminal (link.js): image() loads only files under herdr-app, so a picture is copied into
// .cache/inline first, with its size read for the frame; openLightbox shows it large (the
// "lightbox" part of main.js). Added 2026-12-12.
import { exec, openOverlay } from "herdr";

export const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|bmp)$/i;

let homeDir = null;
export async function home() {
  if (!homeDir) homeDir = (await exec("powershell", ["-NoProfile", "-Command", "[Console]::Out.Write($HOME)"])).stdout.trim();
  return homeDir;
}

// Copies the picture at `path` and returns { src, w, h } (src: the path image() loads it by).
export async function copyForView(path) {
  const ext = (path.match(IMAGE_EXT)?.[1] ?? "png").toLowerCase();
  const name = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}.${ext}`;
  const dir = `${await home()}\\.config\\herdr-app\\mods\\date-sim\\.cache\\inline`;
  const q = s => `'${s.replace(/'/g, "''")}'`, dst = `${dir}\\${name}`;
  const r = await exec("powershell", ["-NoProfile", "-Command",
    `New-Item -ItemType Directory -Force ${q(dir)} | Out-Null; Copy-Item -LiteralPath ${q(path)} -Destination ${q(dst)} -ErrorAction Stop; ` +
    `try { Add-Type -AssemblyName System.Drawing; $i = [System.Drawing.Image]::FromFile(${q(dst)}); [Console]::Out.Write("$($i.Width)x$($i.Height)"); $i.Dispose() } catch {}`]);
  if (r.code !== 0) throw new Error(r.stderr || "Couldn't copy the picture");
  const [w, h] = (r.stdout.trim().match(/^(\d+)x(\d+)$/)?.slice(1) ?? [4, 3]).map(Number);
  return { src: `mods/date-sim/.cache/inline/${name}`, w, h };
}

export function openLightbox(im, path) {
  return openOverlay({ mod: "date-sim", kind: "dialog", frame: "none", width: 0.96, height: 0.96,
    props: { part: "lightbox", src: im.src, w: im.w, h: im.h, path } });
}
