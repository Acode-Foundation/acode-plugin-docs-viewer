// Build the same source-preserving slide runtime used by the gated plugin path.
import path from "node:path";
import { buildSlides } from "../build-slides.mjs";
await buildSlides(path.resolve(".cache/engine-gates"));
