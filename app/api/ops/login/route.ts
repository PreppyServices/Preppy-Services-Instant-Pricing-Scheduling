import { handleOpsLogin } from "../../../../lib/v7/ops-desk";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  return handleOpsLogin(request, process.env);
}
