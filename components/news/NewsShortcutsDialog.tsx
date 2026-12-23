"use client";

import React from "react";
import { Dialog } from "@/components/ui/dialog";
import { ROADMAP_MODAL_TITLE_CLASS } from "@/components/roadmap/RoadmapFormPrimitives";

const SHORTCUTS: { keys: string; description: string }[] = [
  { keys: "J / K", description: "Chuyển tới bài kế / bài trước" },
  { keys: "← / →", description: "Bài trước / bài kế khi đang mở bài" },
  { keys: "S", description: "Lưu hoặc bỏ lưu bài đang mở" },
  { keys: "X", description: "Bỏ qua bài đang mở" },
  { keys: "↑ ↑", description: "Lưu bài đang mở (nhấn hai lần)" },
  { keys: "↓ ↓", description: "Bỏ qua bài đang mở (nhấn hai lần)" },
  { keys: "O", description: "Mở bài gốc ở tab mới" },
  { keys: "N", description: "Dán link mới (Quick Paste)" },
  { keys: "/", description: "Focus ô tìm kiếm" },
  { keys: "1 – 4", description: "Chuyển nhanh 4 tab" },
  { keys: "?", description: "Mở hoặc đóng bảng phím tắt" },
];

export function NewsShortcutsDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Phím tắt News"
      titleClassName={ROADMAP_MODAL_TITLE_CLASS}
      className="roadmap-theme"
    >
      <ul className="divide-y divide-border/70 text-sm">
        {SHORTCUTS.map((row) => (
          <li key={row.keys} className="flex items-center justify-between gap-4 py-2">
            <span className="text-foreground">{row.description}</span>
            <kbd className="shrink-0 rounded-md border border-border bg-muted px-2 py-0.5 font-mono text-xs text-foreground">
              {row.keys}
            </kbd>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
