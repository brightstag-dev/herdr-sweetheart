// Ctrl+click on an image path in a terminal opens it in date-sim's lightbox (mod.json's
// link_handlers rule picks image files; Sweetheart lists date-sim in its root link_handlers).
// Added 2026-12-12. Anything else, or a picture that can't be read, passes to the next handler.
import { copyForView, openLightbox, IMAGE_EXT } from "./lightbox.js";

// Herdr reads "C:/Users/x.png" as "/Users/x.png" with no drive, and can't resolve it (path is
// null; tested 2026-12-12). So such a raw path is tried on the terminal's own drive, then C:.
function candidates(link, source) {
  if (link?.path) return [link.path];
  const raw = String(link?.raw ?? "").replace(/^file:\/\//, "").replace(/:\d+(?::\d+)?$/, "");
  if (/^[A-Za-z]:[\\/]/.test(raw)) return [raw];
  if (!/^[\\/]/.test(raw)) return [];
  const drive = /^[A-Za-z]:/.exec(source?.cwd ?? "")?.[0];
  return [...new Set([drive, "C:"].filter(Boolean))].map(d => d + raw);
}

export async function handleLink({ link, source }) {
  const tries = candidates(link, source).filter(p => IMAGE_EXT.test(p));
  for (const path of tries) {
    let im;
    try { im = await copyForView(path); } catch { continue; } // not on that drive
    openLightbox(im, path);
    return "handled";
  }
  return "pass";
}
