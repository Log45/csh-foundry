import type { Metadata } from "next";
import { connection } from "next/server";
import { cookies } from "next/headers";
import { ThemeToggle } from "@/components/theme-toggle";
import "@xyflow/react/dist/style.css";
import "./style.css";
export const metadata: Metadata = {
  title: "Foundry · Ontology workspace",
  description:
    "Native ontology authoring and governed operational data exploration",
  icons: {
    icon: [
      { url: "/brand/foundry-black.png", type: "image/png" },
      {
        url: "/brand/foundry-magenta.png",
        type: "image/png",
        media: "(prefers-color-scheme: light)",
      },
      {
        url: "/brand/foundry-black.png",
        type: "image/png",
        media: "(prefers-color-scheme: dark)",
      },
    ],
  },
};
export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  await connection();
  const preference = (await cookies()).get("foundry-theme")?.value;
  const theme =
    preference === "light" || preference === "dark" ? preference : undefined;
  return (
    <html lang="en" data-theme={theme}>
      <body>
        <div className="theme-toolbar" role="group" aria-label="Appearance">
          <ThemeToggle initialTheme={theme} />
        </div>
        {children}
      </body>
    </html>
  );
}
