import { handleQuoteEvent } from "../../../lib/quoteEvents";

export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return handleQuoteEvent(request);
}
