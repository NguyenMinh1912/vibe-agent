"use client";

import dynamic from "next/dynamic";

const Showcase = dynamic(() => import("./showcase"), { ssr: false });

export default function ShowcaseClient() {
  return <Showcase />;
}
