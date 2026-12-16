import type { NewsItemDto } from "@/lib/news/schemas";

export function pendingAgentLabel(item: NewsItemDto) {
  if (item.extractionError?.includes("[AWAITING_ANALYSIS]"))
    return "Chưa phân tích";
  if (item.extractionError) return "Thiếu nội dung";
  if (item.extractionMethod && item.extractionMethod !== "metadata_only")
    return "Đã trích xuất";
  return "Chưa phân tích";
}
