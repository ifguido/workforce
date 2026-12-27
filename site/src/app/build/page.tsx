import type { Metadata } from "next";
import { Footer, Header } from "@/components/site";
import { Builder } from "./builder";

export const metadata: Metadata = { title: "Build your company · Workforce", description: "Design your AI company's org chart in the browser and download it for the Workforce app." };

export default function BuildPage() {
  return (
    <>
      <Header wide />
      <Builder />
      <Footer wide />
    </>
  );
}
