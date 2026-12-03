import { handleQuotePhotoStatus, readQuoteRequestEnv } from "../../../../lib/quoteRequests";

export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  return handleQuotePhotoStatus(request, {
    env: readQuoteRequestEnv(process.env),
    fetch,
    log: (line) => {
      console.log(line);
    },
  });
}
