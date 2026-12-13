import { createSerializationAdapter } from "@tanstack/react-router";
import { createStart } from "@tanstack/react-start";
import { MediaError } from "./core/media/errors";

// Server functions otherwise send only an error's message; keep MediaError's kind and the trimmed
// yt-dlp output the tile offers as technical detail.
const mediaErrorAdapter = createSerializationAdapter({
  key: "media-error",
  test: (value) => value instanceof MediaError,
  toSerializable: ({ kind, message, detail }) => ({ kind, message, ...(detail === undefined ? {} : { detail }) }),
  fromSerializable: ({ kind, message, detail }) => new MediaError(kind, message, detail === undefined ? undefined : { detail }),
});

export const startInstance = createStart(() => ({ serializationAdapters: [mediaErrorAdapter] }));
