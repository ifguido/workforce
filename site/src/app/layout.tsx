import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Workforce · Build your company with AI employees",
  description: "Design an org chart of AI employees that plan, delegate, deliver and report. Runs on your own computer with OpenClaw and your own AI provider.",
  icons: { icon: "/favicon.svg" },
  openGraph: { title: "Workforce · Build your company with AI employees", description: "An AI company that runs on your computer: a Chief of Staff, departments that work as teams, and you as CEO.", type: "website" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans text-[15px] antialiased">{children}</body>
    </html>
  );
}
