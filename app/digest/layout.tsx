import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Hôm nay",
  description: "Phiên ôn nhẩm một tay dành cho Owner tại CGent.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function DigestLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="roadmap-theme min-h-dvh bg-background text-foreground">
      {children}
    </div>
  );
}
