import { NewsFlowLoader } from "@/components/news/NewsSkeletons";

export default function NewsLoading() {
  return (
    <div
      role="status"
      aria-label="Đang tải News"
      className="news-loading-screen relative flex h-dvh w-full items-center justify-center overflow-hidden bg-background"
    >
      <NewsFlowLoader showWordmark />
    </div>
  );
}
