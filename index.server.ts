import type { PluginServerContext } from "@amble/plugin/server";
import { registerMusicEditorActions } from "./server/actions";
import { createMusicEditorService } from "./server/service";

export default function contribute(server: PluginServerContext) {
  const dataDirectory = server.host?.dataDirectory;
  if (!dataDirectory) throw new Error("MUSIC_EDITOR_STORAGE_UNAVAILABLE");
  const service = createMusicEditorService({ dataDirectory });
  registerMusicEditorActions(server, service);
  return () => service.dispose();
}
