import { Suspense } from "react";
import { Page } from "@/components/ui";
import { WorkPage } from "@/components/work";

export default function Work() {
  return <Page><Suspense><WorkPage /></Suspense></Page>;
}
