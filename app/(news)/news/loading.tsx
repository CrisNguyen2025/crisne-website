import { NewsFlowLoader } from "@/components/news/NewsSkeletons";

export default function NewsLoading() {
  return (
    <div
      role="status"
      aria-label="Đang tải News"
      className="news-loading-screen flex h-dvh w-full items-center justify-center bg-background px-6"
    >
      <NewsFlowLoader size="md" showWordmark />
    </div>
  );
}
