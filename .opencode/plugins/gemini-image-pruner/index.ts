import { Plugin } from "@opencode/plugin";
import { setupGeminiImagePruner } from "./prune.mjs";

export default Plugin.define({
  id: "c64workshop.gemini-image-pruner",
  setup: setupGeminiImagePruner,
});
