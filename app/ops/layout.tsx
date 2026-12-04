import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Operations",
  robots: { index: false, follow: false },
};

export default function OpsLayout({ children }: { children: ReactNode }) {
  return <div className="mx-auto min-h-screen w-full max-w-lg px-4 py-6 text-[#10233a]">{children}</div>;
}
