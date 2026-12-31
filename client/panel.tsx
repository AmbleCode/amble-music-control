import { useWorkspace, type PluginWorkspacePanelProps } from "@amble/plugin/client";
import { Pressable, Text, View } from "react-native";
import { EditorShell } from "./layout/shell";
import { useMusicSession } from "./session";
import { EditorThemeContext, editorTokens } from "./theme";

type MusicEditorPanelProps = Omit<PluginWorkspacePanelProps, "params" | "revision" | "tab">;

export function MusicEditorPanel(props: MusicEditorPanelProps) {
  const workspace = useWorkspace(props.workspaceId, (item) => ({ projectId: item.projectId, name: item.name, archivingAt: item.archivingAt }));
  const t = editorTokens(props.theme);
  if (!workspace || workspace.archivingAt) {
    return <View style={{ flex: 1, padding: 16, backgroundColor: t.bg }}><Text style={{ color: t.fg3 }}>Select a workspace to use the Amble music editor.</Text></View>;
  }
  const key = JSON.stringify([props.host.id, workspace.projectId, props.workspaceId]);
  return <Scope key={key} {...props} projectId={workspace.projectId} />;
}

function Scope({ theme, layout, host, workspaceId, projectId }: MusicEditorPanelProps & { projectId: string }) {
  const t = editorTokens(theme);
  const { api, query } = useMusicSession({ hostId: host.id, projectId, workspaceId, visible: layout.visible !== false });
  if (!api) {
    return (
      <View style={{ flex: 1, padding: 16, gap: 8, backgroundColor: t.bg }}>
        <Text style={{ color: query.isError ? t.danger : t.fg3, fontSize: 13 }}>
          {query.isError ? "MUSIC_EDITOR_UNAVAILABLE: check access." : "Loading the song"}
        </Text>
        {query.isError ? (
          <Pressable onPress={() => void query.refetch()} style={{ alignSelf: "flex-start", paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, backgroundColor: t.bg2 }}>
            <Text style={{ color: t.fg, fontSize: 12 }}>Retry</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }
  return <EditorThemeContext.Provider value={theme}><EditorShell api={api} visible={layout.visible !== false} /></EditorThemeContext.Provider>;
}
