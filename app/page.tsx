import { WorkspaceApp } from '@/components/WorkspaceApp';
import { todayISOInTimezone } from '@/lib/format';
import { createSeed } from '@/lib/workspace';

export const dynamic = 'force-dynamic';

export default function Page() {
  const initialWorkspace = createSeed(todayISOInTimezone());
  // Exposes only whether the gate is enabled; the demo code stays server-side.
  const aiGateEnabled = Boolean(process.env.AI_DEMO_ACCESS_CODE?.trim());
  return <WorkspaceApp initialWorkspace={initialWorkspace} aiGateEnabled={aiGateEnabled} />;
}
