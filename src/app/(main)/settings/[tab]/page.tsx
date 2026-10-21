import { SettingsWorkspace } from "@/features/settings/SettingsWorkspace";

export default async function SettingsTabPage({ params }: { params: Promise<{ tab: string }> }) {
  const { tab } = await params;
  return <SettingsWorkspace requestedTab={tab} />;
}
