import { WorkspaceApp } from '@/components/WorkspaceApp';
import { todayISOInTimezone } from '@/lib/format';
import { createSeed } from '@/lib/workspace';

export const dynamic = 'force-dynamic';

export default function Page() {
  const initialWorkspace = createSeed(todayISOInTimezone());
  return <WorkspaceApp initialWorkspace={initialWorkspace} />;
}
