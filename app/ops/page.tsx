import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { OPS_COOKIE, readSession } from "../../lib/v7/ops-auth";
import OpsDesk from "./desk";

export const dynamic = "force-dynamic";

export default async function OpsPage() {
  const jar = await cookies();
  const session = readSession(jar.get(OPS_COOKIE)?.value, process.env);
  if (!session) redirect("/ops/login");
  return <OpsDesk />;
}
