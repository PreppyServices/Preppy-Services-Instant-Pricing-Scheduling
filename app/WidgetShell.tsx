"use client";

import dynamic from "next/dynamic";

const PreppyLuxuryWidget = dynamic(
  () => import("../components/PreppyLuxuryWidget"),
  {
    ssr: false,
    loading: () => <div className="min-h-screen bg-[#F5F1EA]" aria-hidden="true" />,
  }
);

export default function WidgetShell() {
  return <PreppyLuxuryWidget />;
}