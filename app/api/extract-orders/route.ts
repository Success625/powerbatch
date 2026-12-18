import { createExtractHandler } from '../../../lib/ai/extraction';

export const runtime = 'nodejs';

// Built at module load, but no env/key/network access happens until a request.
const handleExtract = createExtractHandler();

export { createExtractHandler };

export async function POST(request: Request): Promise<Response> {
  return handleExtract(request);
}
