export const DEFAULT_MAX_GEMINI_IMAGES = 10;

const GEMINI_MODEL_RE = /(?:^|[\/_.\-#\s])gemini(?:\d|[\/_.\-#\s]|$)/i;
const SAFE_IMAGE_MIME_RE = /^image\/[a-z0-9.+-]{1,32}$/i;
const SESSION_REQUEST_HOOKS = ["context", "compaction", "generate", "title"];
const MAX_TRACKED_SESSIONS = 500;
const MAX_DEFERRED_PER_SESSION = 256;

export function isGeminiModel(model, knownGeminiKeys) {
  if (!model) return false;
  if (typeof model === "string") {
    return Boolean(knownGeminiKeys?.has(model)) || GEMINI_MODEL_RE.test(model);
  }
  if (typeof model !== "object") return false;
  if (typeof model.providerID === "string" && typeof model.id === "string") {
    if (knownGeminiKeys?.has(`${model.providerID}/${model.id}`)) return true;
  }
  if (typeof model.id === "string" && knownGeminiKeys?.has(model.id)) return true;

  for (const field of [model.id, model.modelID, model.name, model.family]) {
    if (typeof field === "string" && GEMINI_MODEL_RE.test(field)) return true;
  }
  return false;
}

export function didAssistantInspect(message) {
  if (!message || message.role !== "assistant" || !Array.isArray(message.content)) return false;
  return message.content.some((part) => {
    if (!part || typeof part !== "object") return false;
    if (part.type === "tool-call") return true;
    if (part.type === "text" || part.type === "reasoning") {
      return typeof part.text === "string" && part.text.trim().length > 0;
    }
    // Null compaction text indicates a failed summary where prior history was not yet processed.
    if (part.type === "compaction") {
      return (
        (typeof part.encrypted === "string" && part.encrypted.length > 0) ||
        (typeof part.text === "string" && part.text.trim().length > 0)
      );
    }
    return false;
  });
}

export function findLastInspectingAssistantIndex(messages) {
  if (!Array.isArray(messages)) return -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (didAssistantInspect(messages[i])) return i;
  }
  return -1;
}

function isImageMime(mime) {
  return typeof mime === "string" && mime.trim().toLowerCase().startsWith("image/");
}

function sanitizeImageMime(mime) {
  if (typeof mime !== "string") return "image/*";
  const trimmed = mime.trim().toLowerCase();
  return SAFE_IMAGE_MIME_RE.test(trimmed) ? trimmed : "image/*";
}

function sanitizeIdentifier(value, maxLength = 64) {
  if (typeof value !== "string" || value.length === 0) return undefined;
  const base = value.split(/[\\/]/).pop() || "";
  const cleaned = base.replace(/[^A-Za-z0-9._+-]+/g, "_").replace(/^_+|_+$/g, "");
  if (!cleaned) return undefined;
  return cleaned.slice(0, maxLength);
}

function parseImageDataUriMime(uri) {
  if (typeof uri !== "string") return null;
  const match = /^data:(image\/[^;,]+)/i.exec(uri.trim());
  return match ? sanitizeImageMime(match[1]) : null;
}

function getMediaPartImageInfo(part) {
  if (!part || part.type !== "media" || !part.media) return null;
  const media = part.media;
  if (typeof media === "string") {
    const mime = parseImageDataUriMime(media);
    return mime ? { mime, name: sanitizeIdentifier(part.filename) } : null;
  }
  if (typeof media !== "object") return null;
  const declaredMime = media.mediaType ?? media.source?.mediaType ?? part.mediaType;
  const dataUriMime = parseImageDataUriMime(media.source?.url);
  if (media.kind === "image" || isImageMime(declaredMime) || dataUriMime) {
    const mime = isImageMime(declaredMime)
      ? sanitizeImageMime(declaredMime)
      : dataUriMime || "image/*";
    return {
      mime,
      name: sanitizeIdentifier(part.filename),
    };
  }
  return null;
}

function getToolFileImageInfo(item) {
  if (!item || typeof item !== "object" || item.type !== "file") return null;
  const dataUriMime = parseImageDataUriMime(item.uri);
  if (!isImageMime(item.mime) && !dataUriMime) return null;
  const mime = isImageMime(item.mime) ? sanitizeImageMime(item.mime) : dataUriMime || "image/*";
  return {
    mime,
    name: sanitizeIdentifier(item.name),
  };
}

function describeImageLabel({ name, mime, toolName }) {
  const safeName = sanitizeIdentifier(name);
  const safeTool = sanitizeIdentifier(toolName);
  const safeMime = sanitizeImageMime(mime);
  const details = [];
  if (safeName) details.push(`"${safeName}"`);
  details.push(`(${safeMime})`);
  if (safeTool) details.push(`from ${safeTool}`);
  return `Image ${details.join(" ")}`;
}

function formatInspectedNotice(info) {
  return `[${describeImageLabel(info)} omitted from session context because it was already inspected in an earlier turn. Do not infer unseen details from memory; reload or recapture it only if re-inspection is needed.]`;
}

function formatOverflowNotice(info, maxImages) {
  return `[${describeImageLabel(info)} omitted because Gemini models accept at most ${maxImages} images per request. Inspect remaining images in a separate step if needed.]`;
}

function makeReplacementTextPart(text, originalPart) {
  // Preserve providerMetadata (e.g. Gemini thoughtSignature) and cache hints without copying MediaPart fields.
  const next = { type: "text", text };
  if (originalPart?.cache !== undefined) next.cache = originalPart.cache;
  if (originalPart?.providerMetadata !== undefined) {
    next.providerMetadata = originalPart.providerMetadata;
  }
  return next;
}

function replaceMessage(messages, index, msg, nextContent) {
  try {
    messages[index] =
      typeof msg.constructor === "function" && msg.constructor !== Object
        ? new msg.constructor({ ...msg, content: nextContent })
        : { ...msg, content: nextContent };
  } catch {
    messages[index] = { ...msg, content: nextContent };
  }
}

function normalizeMaxImages(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0
    ? value
    : DEFAULT_MAX_GEMINI_IMAGES;
}

function makeMessageSlotPrefix(msg, index) {
  return typeof msg?.id === "string" && msg.id
    ? `id:${msg.id}`
    : `idx:${index}:${typeof msg?.role === "string" ? msg.role : ""}`;
}

function makeAssistantWatermark(messages, lastInspectedAt) {
  if (lastInspectedAt < 0) return "none";
  const msg = messages[lastInspectedAt];
  return typeof msg?.id === "string" && msg.id
    ? `id:${msg.id}:${lastInspectedAt}`
    : `idx:${lastInspectedAt}`;
}

function isSlotInspected(slotKey, messageIndex, lastInspectedAt, watermark, deferredState, commit) {
  const entry = deferredState?.get(slotKey);
  if (entry !== undefined) {
    if (
      entry.sentAtWatermark !== null &&
      entry.sentAtWatermark !== watermark &&
      messageIndex <= lastInspectedAt
    ) {
      if (commit) deferredState.delete(slotKey);
      return true;
    }
    return false;
  }
  return messageIndex <= lastInspectedAt;
}

function recordDeferredOverflow(deferredState, slotKey) {
  if (!deferredState) return;
  if (!deferredState.has(slotKey) && deferredState.size >= MAX_DEFERRED_PER_SESSION) {
    const oldest = deferredState.keys().next().value;
    if (oldest !== undefined) deferredState.delete(oldest);
  }
  deferredState.set(slotKey, { sentAtWatermark: null });
}

function recordDeferredSent(deferredState, slotKey, watermark) {
  if (!deferredState || !deferredState.has(slotKey)) return;
  deferredState.set(slotKey, { sentAtWatermark: watermark });
}

export function pruneGeminiSessionMessages(messages, options = {}) {
  const stats = { keptUninspected: 0, removedInspected: 0, removedOverflow: 0 };
  if (!Array.isArray(messages) || messages.length === 0) return stats;

  const maxImages = normalizeMaxImages(options.maxImages);
  const deferredState = options.deferredState instanceof Map ? options.deferredState : null;
  const commitDeferred = options.commitDeferred !== false && deferredState !== null;
  const lastInspectedAt = findLastInspectingAssistantIndex(messages);
  const watermark = makeAssistantWatermark(messages, lastInspectedAt);

  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (!msg || !Array.isArray(msg.content) || msg.content.length === 0) continue;

    const msgPrefix = makeMessageSlotPrefix(msg, i);
    let msgChanged = false;
    const nextContent = [...msg.content];

    for (let j = nextContent.length - 1; j >= 0; j--) {
      const part = nextContent[j];
      if (!part || typeof part !== "object") continue;

      const mediaImage = getMediaPartImageInfo(part);
      if (mediaImage) {
        const slotKey = `${msgPrefix}:media:${j}`;
        const inspected = isSlotInspected(
          slotKey,
          i,
          lastInspectedAt,
          watermark,
          deferredState,
          commitDeferred,
        );
        if (inspected) {
          msgChanged = true;
          stats.removedInspected++;
          nextContent[j] = makeReplacementTextPart(formatInspectedNotice(mediaImage), part);
        } else if (stats.keptUninspected >= maxImages) {
          msgChanged = true;
          stats.removedOverflow++;
          if (commitDeferred) recordDeferredOverflow(deferredState, slotKey);
          nextContent[j] = makeReplacementTextPart(
            formatOverflowNotice(mediaImage, maxImages),
            part,
          );
        } else {
          stats.keptUninspected++;
          if (commitDeferred) recordDeferredSent(deferredState, slotKey, watermark);
        }
        continue;
      }

      if (
        part.type === "tool-result" &&
        part.result &&
        typeof part.result === "object" &&
        part.result.type === "content" &&
        Array.isArray(part.result.value)
      ) {
        let partChanged = false;
        const nextValue = [...part.result.value];
        const partPrefix =
          typeof part.id === "string" && part.id ? `call:${part.id}` : `part:${j}`;

        for (let k = nextValue.length - 1; k >= 0; k--) {
          const fileImage = getToolFileImageInfo(nextValue[k]);
          if (!fileImage) continue;

          const slotKey = `${msgPrefix}:${partPrefix}:file:${k}`;
          const info = {
            ...fileImage,
            toolName: part.name,
          };
          const inspected = isSlotInspected(
            slotKey,
            i,
            lastInspectedAt,
            watermark,
            deferredState,
            commitDeferred,
          );
          if (inspected) {
            partChanged = true;
            stats.removedInspected++;
            nextValue[k] = { type: "text", text: formatInspectedNotice(info) };
          } else if (stats.keptUninspected >= maxImages) {
            partChanged = true;
            stats.removedOverflow++;
            if (commitDeferred) recordDeferredOverflow(deferredState, slotKey);
            nextValue[k] = { type: "text", text: formatOverflowNotice(info, maxImages) };
          } else {
            stats.keptUninspected++;
            if (commitDeferred) recordDeferredSent(deferredState, slotKey, watermark);
          }
        }

        if (partChanged) {
          msgChanged = true;
          nextContent[j] = {
            ...part,
            result: {
              ...part.result,
              value: nextValue,
            },
          };
        }
      }
    }

    if (msgChanged) {
      replaceMessage(messages, i, msg, nextContent);
    }
  }

  return stats;
}

async function collectGeminiModelKeys(ctx) {
  const keys = new Set();
  try {
    const res = await ctx?.model?.list?.();
    const list = Array.isArray(res)
      ? res
      : Array.isArray(res?.data)
        ? res.data
        : Array.isArray(res?.models)
          ? res.models
          : [];
    for (const item of list) {
      if (!item || typeof item !== "object" || !isGeminiModel(item)) continue;
      if (typeof item.providerID === "string" && typeof item.id === "string") {
        keys.add(`${item.providerID}/${item.id}`);
      }
      if (typeof item.id === "string") keys.add(item.id);
    }
  } catch {
    /* fail open */
  }
  return keys;
}

function getOrCreateSessionState(sessions, sessionID) {
  if (typeof sessionID !== "string" || !sessionID) return null;
  let state = sessions.get(sessionID);
  if (!state) {
    if (sessions.size >= MAX_TRACKED_SESSIONS) {
      const oldest = sessions.keys().next().value;
      if (oldest !== undefined) sessions.delete(oldest);
    }
    state = new Map();
    sessions.set(sessionID, state);
  }
  return state;
}

export async function setupGeminiImagePruner(ctx) {
  const options = ctx?.options && typeof ctx.options === "object" ? ctx.options : {};
  const envFlag = String(process.env.OPENCODE_GEMINI_IMAGE_PRUNER ?? "").toLowerCase();
  if (options.enabled === false || options.disabled === true || envFlag === "off") {
    return () => {};
  }

  const maxImages = normalizeMaxImages(options.maxImages);
  let knownGeminiKeys = await collectGeminiModelKeys(ctx);
  const sessions = new Map();
  const registrations = [];
  const controller = new AbortController();

  if (typeof ctx?.event?.subscribe === "function") {
    void (async () => {
      for await (const event of ctx.event.subscribe({
        types: ["model.updated", "provider.updated", "session.deleted"],
        signal: controller.signal,
      })) {
        if (event?.type === "model.updated" || event?.type === "provider.updated") {
          knownGeminiKeys = await collectGeminiModelKeys(ctx);
        } else if (event?.type === "session.deleted") {
          const id = event?.sessionID ?? event?.properties?.sessionID;
          if (typeof id === "string") sessions.delete(id);
        }
      }
    })().catch(() => {});
  }

  for (const hookName of SESSION_REQUEST_HOOKS) {
    const isPrimary = hookName === "context";
    const registration = await ctx.session.hook(hookName, (event) => {
      try {
        if (!Array.isArray(event?.messages)) return;
        if (!isGeminiModel(event?.model, knownGeminiKeys)) return;
        const sessionID = event?.sessionID ?? event?.sessionId;
        const deferredState = isPrimary
          ? getOrCreateSessionState(sessions, sessionID)
          : sessions.get(sessionID) ?? null;
        pruneGeminiSessionMessages(event.messages, {
          maxImages,
          deferredState,
          commitDeferred: isPrimary,
        });
      } catch {
        /* fail open */
      }
    });
    if (registration && typeof registration.dispose === "function") {
      registrations.push(registration);
    }
  }

  return async () => {
    controller.abort();
    sessions.clear();
    await Promise.allSettled(registrations.splice(0).map((reg) => reg.dispose()));
  };
}
