import type { PluginClientContext } from "@amble/plugin/client";
import { MusicEditorPanel } from "./client/panel";

export default function contribute(client: PluginClientContext) {
  client.addWorkspacePanel({ id: "music-editor", title: "Music editor", icon: "Music", context: "workspace", locations: ["workspace", "explorer"], Component: MusicEditorPanel });
  client.addCommandCenterItem({ id: "open-music-editor", title: "Open music editor", keywords: ["music", "midi", "piano roll", "song", "daw"], icon: "Music", context: "workspace", onSelect({ openPanel }) { openPanel("music-editor"); } });
  return () => {};
}
