"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertCircle, Home, RefreshCw } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export default function DigestError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Digest route error:", error);
  }, [error]);

  return (
    <div className="roadmap-theme flex min-h-dvh w-full flex-col items-center justify-center bg-background p-6 text-center">
      <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
        <AlertCircle className="size-7" aria-hidden="true" />
      </div>
      <h1 className="mb-1 text-lg font-semibold text-foreground">
        Không thể tải trang Hôm nay
      </h1>
      <p className="mb-6 max-w-sm text-sm text-muted-foreground">
        Đã xảy ra lỗi khi tải danh sách ôn tập. Vui lòng thử lại hoặc quay về trang chủ.
      </p>
      <div className="flex items-center gap-3">
        <Button
          type="button"
          onClick={() => reset()}
          className="min-h-11 cursor-pointer gap-2 rounded-xl px-4 text-sm"
        >
          <RefreshCw className="size-4" aria-hidden="true" />
          <span>Thử lại</span>
        </Button>
        <Link
          href="/"
          className={cn(
            buttonVariants({ variant: "outline" }),
            "min-h-11 gap-2 rounded-xl px-4 text-sm"
          )}
        >
          <Home className="size-4" aria-hidden="true" />
          <span>Trang chủ</span>
        </Link>
      </div>
    </div>
  );
}
