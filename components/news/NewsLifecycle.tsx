"use client";

import { parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";
import { NewsShelfSchema } from "@/lib/news/schemas";
import React, { useCallback, useState, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { manageNews, newsQueryString, updateNewsItem } from "@/logic/news/newsService";
import {
  reasons,
  type LifecycleRequest,
  type LifecycleResponse,
  type WriteRequest,
} from "@/lib/news/lifecycle-contract";
import type { NewsFeedQueryParams, NewsItemDto } from "@/lib/news/schemas";
import { DISMISSED_PURGE_DAYS } from "@/lib/news/purge-constants";
import { AskAbotNewsSheet } from "./AskAbotNewsSheet";

const intervals: Record<string, "daily" | "three" | "weekly"> = {
  "1": "daily",
  "3": "three",
  "7": "weekly",
};
type Item = NewsItemDto;
type Destination = "saved" | "inbox" | "archive";
export function versionOptions(items: Item[]): WriteRequest {
  return items.every((it) => it.triageVersion !== undefined)
    ? {
        undoable: true,
        versions: Object.fromEntries(items.map((it) => [it.id, it.triageVersion!])),
      }
    : {};
}

export function restoreOptions(items: Item[]): WriteRequest {
  const options = versionOptions(items);
  if (!items.some((it) => it.reviewStatus === "dismissed" && it.publicationToken)) return options;
  if (
    window.confirm(
      "Khôi phục có thể mở lại liên kết chia sẻ cũ. Thu hồi liên kết trước khi khôi phục?"
    )
  )
    return { ...options, publication: "revoke" };
  if (window.confirm("Giữ liên kết cũ và khôi phục bài?"))
    return { ...options, publication: "keep" };
  throw new Error("Đã huỷ khôi phục.");
}

export function useNewsLifecycle(refresh: () => void) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const report = useCallback(
    (error: unknown) => {
      toast(error instanceof Error ? error.message : "Không thể cập nhật tin.", "error");
      refresh();
    },
    [refresh, toast]
  );
  const notify = useCallback(
    (message: string, ids?: string[]) => {
      toast(
        message,
        "success",
        !ids?.length
          ? undefined
          : {
              action: {
                label: "Hoàn tác",
                onClick: () => {
                  void manageNews({ action: "undo", ids }).then(refresh).catch(report);
                },
              },
            }
      );
    },
    [toast, refresh, report]
  );
  const run = useCallback(
    async (request: LifecycleRequest, message: string) => {
      setBusy(true);
      try {
        const res = await manageNews(request);
        notify(message, res.undoIds);
        refresh();
        return res;
      } catch (error) {
        report(error);
      } finally {
        setBusy(false);
      }
    },
    [notify, refresh, report]
  );
  const move = useCallback(
    async (items: Item[], destination: Destination) => {
      try {
        const result = await run(
          { action: "move", ids: items.map((it) => it.id), destination, ...restoreOptions(items) },
          "Đã chuyển bài"
        );
        return Boolean(result);
      } catch (error) {
        report(error);
        return false;
      }
    },
    [report, run]
  );
  return { busy, move, notify, run, report };
}

export function NewsItemActions({ item, refresh }: { item: Item; refresh: () => void }) {
  const { busy, move, run, report, notify } = useNewsLifecycle(refresh);
  const [summary, setSummary] = useState(item.compactSummary ?? "");
  const [editing, setEditing] = useState(false);
  const id = item.id;
  const saveSummary = async () => {
    try {
      await updateNewsItem(id, {
        compactSummary: summary.trim() || null,
        ...versionOptions([item]),
      });
      setEditing(false);
      notify("Đã cập nhật bản rút gọn");
      refresh();
    } catch (error) {
      report(error);
    }
  };
  if (item.reviewStatus === "dismissed") {
    const deadline = item.purgeAfter
      ? new Date(item.purgeAfter)
      : new Date(Date.parse(item.dismissedAt ?? item.updatedAt) + DISMISSED_PURGE_DAYS * 86400000);
    return (
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer font-medium">
          Khôi phục và quản lý · Dự kiến xoá{" "}
          {deadline.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}
        </summary>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button
            size="xs"
            variant="outline"
            disabled={busy}
            onClick={() => void move([item], "inbox")}
          >
            Về Chờ xử lý
          </Button>
          <Button
            size="xs"
            variant="outline"
            disabled={busy}
            onClick={() => void move([item], "archive")}
          >
            Đưa vào Lưu trữ
          </Button>
          <Button
            size="xs"
            variant="outline"
            disabled={busy}
            onClick={() =>
              void run(
                { action: "extend", ids: [id], versions: { [id]: item.triageVersion ?? 0 } },
                "Đã gia hạn 14 ngày"
              )
            }
          >
            Gia hạn 14 ngày
          </Button>
          {item.origin === "cron" && (
            <Button
              size="xs"
              variant="outline"
              disabled={busy}
              onClick={() =>
                void run(
                  { action: "block", id, blocked: true },
                  "Đã chặn URL. Gỡ chặn ở mục Nguồn tin."
                )
              }
            >
              Chặn URL khỏi RSS
            </Button>
          )}
          <select
            aria-label="Lý do bỏ qua"
            className="rounded-md border bg-background p-1 text-xs"
            defaultValue=""
            disabled={busy}
            onChange={(e) =>
              void run(
                { action: "reason", id, reason: e.target.value as keyof typeof reasons },
                "Đã ghi nhận lý do"
              )
            }
          >
            <option value="" disabled>
              Lý do bỏ qua (tuỳ chọn)
            </option>
            {Object.entries(reasons).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </details>
    );
  }
  if (!item.archivedAt) return null;
  return (
    <div className="mt-3 space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="xs"
          disabled={busy}
          onClick={() =>
            void run(
              { action: "pin", id, pinned: !item.pinned },
              item.pinned ? "Đã bỏ ghim" : "Đã ghim"
            )
          }
        >
          {item.pinned ? "Bỏ ghim" : "Ghim"}
        </Button>
        <select
          aria-label="Nhắc đọc lại"
          className="rounded-md border bg-background p-1 text-xs"
          value=""
          disabled={busy}
          onChange={(e) =>
            void run(
              { action: "remind", id, days: Number(e.target.value) as 0 | 7 | 30 | 90 },
              "Đã cập nhật lịch nhắc"
            )
          }
        >
          <option disabled value="">
            {item.remindAt
              ? `Nhắc đọc · ${new Date(item.remindAt).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}`
              : "Nhắc đọc lại"}
          </option>
          {[7, 30, 90].map((n) => (
            <option key={n} value={n}>
              Sau {n} ngày
            </option>
          ))}
          {item.remindAt && <option value="0">Kết thúc nhắc</option>}
        </select>
        <Button
          size="xs"
          variant="ghost"
          onClick={() => {
            setSummary(item.compactSummary ?? "");
            setEditing(!editing);
          }}
        >
          {editing ? "Huỷ" : "Sửa bản rút gọn"}
        </Button>
      </div>
      {editing && (
        <div className="space-y-2">
          <textarea
            className="w-full rounded-lg border bg-background p-2"
            rows={4}
            maxLength={320}
            aria-label="Bản rút gọn"
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
          />
          <Button size="xs" onClick={() => void saveSummary()}>
            {summary.trim() ? "Lưu bản rút gọn" : "Dùng tóm tắt gốc"}
          </Button>
        </div>
      )}
      {item.compactSummary && item.tldr && (
        <details>
          <summary className="cursor-pointer">Xem tóm tắt gốc</summary>
          <p className="mt-2">{item.tldr}</p>
        </details>
      )}
    </div>
  );
}

function SourceInsights({
  data,
  close,
  reload,
}: {
  data: LifecycleResponse;
  close: () => void;
  reload: () => void;
}) {
  const { run, busy } = useNewsLifecycle(reload);
  return (
    <Sheet open side="right" label="Quyết định theo nguồn" onClose={close} className="sm:max-w-lg">
      <div className="flex items-center justify-between border-b p-4">
        <h2 className="font-semibold">Nguồn tin · 30 ngày</h2>
        <Button size="sm" variant="ghost" onClick={close}>
          Đóng
        </Button>
      </div>
      <div className="space-y-4 overflow-y-auto p-4 text-sm">
        <p>
          Tính theo quyết định cuối của mỗi bài đã lưu, lưu trữ hoặc bỏ qua kể từ khi bật thống kê.
        </p>
        {data.blocked?.map((url) => (
          <div className="flex items-center gap-2" key={url}>
            <span className="truncate" title={url}>
              {url}
            </span>
            <Button
              disabled={busy}
              size="xs"
              variant="outline"
              onClick={() => void run({ action: "unblock", url }, "Đã gỡ chặn")}
            >
              Gỡ chặn
            </Button>
          </div>
        ))}
        {data.sources?.map((s) => {
          const paused = Boolean(s.pausedUntil);
          const suggest = s.suggestLowerFrequency;
          return (
            <section key={s.id} className="space-y-2 border-t pt-3">
              <h3 className="font-medium">{s.name}</h3>
              <p>
                Đã bỏ qua {s.dismissed}/{s.total} bài{" "}
                {s.total > 0 && `(${Math.round((s.dismissed * 100) / s.total)}%)`}
              </p>
              <p className="text-xs text-muted-foreground">
                {Object.entries(s.reasons)
                  .map(([key, n]) => `${reasons[key as keyof typeof reasons]} (${n})`)
                  .join(" · ")}
              </p>
              {suggest && (
                <p>
                  Cân nhắc giảm tần suất nếu các bài ít hữu ích. Bài đã biết vẫn có thể đến từ nguồn
                  tốt.
                </p>
              )}
              {paused && (
                <p>Tạm ngưng đến {new Date(s.pausedUntil!).toLocaleDateString("vi-VN")}</p>
              )}
              <div className="flex gap-2">
                <select
                  disabled={busy}
                  aria-label={`Tần suất ${s.name}`}
                  className="rounded-md border bg-background p-1 text-xs"
                  value={s.interval}
                  onChange={(e) =>
                    void run(
                      { action: "source", id: s.id, change: intervals[e.target.value] },
                      "Đã cập nhật tần suất"
                    )
                  }
                >
                  {[1, 3, 7].map((n) => (
                    <option key={n} value={n}>
                      {n} ngày/lần
                    </option>
                  ))}
                </select>
                <Button
                  size="xs"
                  disabled={busy}
                  variant="outline"
                  onClick={() =>
                    void run(
                      { action: "source", id: s.id, change: paused ? "resume" : "pause" },
                      "Đã cập nhật nguồn"
                    )
                  }
                >
                  {paused ? "Tiếp tục" : "Tạm ngưng 7 ngày"}
                </Button>
              </div>
            </section>
          );
        })}
      </div>
    </Sheet>
  );
}

export type ShelfFilter = Pick<NewsFeedQueryParams, "shelf" | "archivedFrom" | "archivedTo">;
const shelfParsers = {
  shelf: parseAsStringLiteral(NewsShelfSchema.options),
  archivedFrom: parseAsString,
  archivedTo: parseAsString,
};
function validDate(value: string | null) {
  return value && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : undefined;
}
export function useShelfFilter() {
  const [{ shelf, archivedFrom, archivedTo }, setParams] = useQueryStates(shelfParsers);
  const filter = useMemo(
    () => ({
      shelf: shelf ?? undefined,
      archivedFrom: validDate(archivedFrom),
      archivedTo: validDate(archivedTo),
    }),
    [shelf, archivedFrom, archivedTo]
  );
  const setFilter = useCallback(
    (next: ShelfFilter) => {
      void setParams({
        shelf: next.shelf ?? null,
        archivedFrom: next.archivedFrom ?? null,
        archivedTo: next.archivedTo ?? null,
      });
    },
    [setParams]
  );
  return [filter, setFilter] as const;
}
export function ShelfTools({
  params,
  selected,
  change,
  refresh,
  onProcess,
  clear,
}: {
  params: NewsFeedQueryParams;
  selected: Item[];
  change: (filter: ShelfFilter) => void;
  refresh: () => void;
  onProcess: (items: Item[]) => void;
  clear: () => void;
}) {
  const archive = params.view === "savedArchived";
  const [stats, setStats] = useState<LifecycleResponse>();
  const [questions, setQuestions] = useState<Item[]>([]);
  const [progress, setProgress] = useState("");
  const { busy, move, run, report, notify } = useNewsLifecycle(refresh);
  const loadStats = () => void manageNews({ action: "insights" }).then(setStats).catch(report);
  const remove = async (scope: "all" | "filter" | "selected") => {
    setProgress("Đang kiểm tra…");
    try {
      const { targets = [] } = await manageNews({
        action: "preview",
        filter: scope === "filter" ? newsQueryString(params) : undefined,
        ids: scope === "selected" ? selected.map((it) => it.id) : undefined,
      });
      if (!targets.length) {
        notify("Không còn bài phù hợp");
        return;
      }
      const published = targets.filter((t) => t.published).length;
      const referenced = targets.filter((t) => t.references > 0).length;
      const scopeNames = {
        all: "trong toàn bộ Đã bỏ qua",
        filter: "theo bộ lọc",
        selected: "đã chọn",
      };
      if (
        !window.confirm(
          `Xoá vĩnh viễn ${targets.length} bài ${scopeNames[scope]}? Có ${published} bài có liên kết chia sẻ và ${referenced} bài có Provenance. Không thể hoàn tác.`
        )
      )
        return;
      let deleted = 0;
      for (let i = 0; i < targets.length; i += 50) {
        setProgress(`Đã xoá ${deleted}/${targets.length}`);
        const batch = targets.slice(i, i + 50);
        try {
          const res = await manageNews({ action: "delete", targets: batch, confirmDelete: true });
          deleted += res.affectedCount;
        } catch {
          if (window.confirm("Lỗi khi xoá. Thử lại riêng lô này?")) {
            deleted += (await manageNews({ action: "delete", targets: batch, confirmDelete: true }))
              .affectedCount;
          } else break;
        }
      }
      notify(`Đã xoá ${deleted} bài · Bỏ qua ${targets.length - deleted} bài`);
      clear();
      refresh();
    } catch (error) {
      report(error);
    } finally {
      setProgress("");
    }
  };
  const dateFields = ["archivedFrom", "archivedTo"] as const;
  const filter = {
    shelf: params.shelf,
    archivedFrom: params.archivedFrom,
    archivedTo: params.archivedTo,
  };
  const disabled = busy || Boolean(progress);
  const hasFilter = Boolean(
    params.shelf ||
    params.q ||
    params.tag ||
    params.sourceId ||
    params.topicSlug ||
    params.origin ||
    params.readState ||
    params.contentType ||
    params.signalLevel ||
    params.ingestStatus
  );
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1 px-3 pb-2 text-xs">
      <select
        aria-label="Lọc trạng thái bài"
        className="rounded-md border bg-background p-1"
        value={params.shelf ?? ""}
        onChange={(e) =>
          change({ ...filter, shelf: (e.target.value || undefined) as ShelfFilter["shelf"] })
        }
      >
        <option value="">Tất cả</option>
        {archive ? (
          <>
            <option value="linked">Đã vào Lesson</option>
            <option value="unlinked">Chưa vào Lesson</option>
            <option value="pinned">Đã ghim</option>
            <option value="due">Đến hạn đọc</option>
          </>
        ) : (
          <option value="expiring">Sắp xoá · 72 giờ</option>
        )}
      </select>
      {archive ? (
        <details className="w-full">
          <summary className="cursor-pointer">Ngày lưu trữ</summary>
          <div className="flex flex-wrap gap-2">
            {dateFields.map((key, index) => (
              <label key={key}>
                {index ? "Đến" : "Từ"}{" "}
                <input
                  type="date"
                  className="rounded-md border bg-background p-1"
                  value={
                    filter[key]
                      ? new Date(Date.parse(filter[key]) - index * 86400000 + 7 * 3600000)
                          .toISOString()
                          .slice(0, 10)
                      : ""
                  }
                  onChange={(e) =>
                    change({
                      ...filter,
                      [key]: e.target.value
                        ? new Date(
                            Date.parse(e.target.value + "T00:00:00+07:00") + index * 86400000
                          ).toISOString()
                        : undefined,
                    })
                  }
                />
              </label>
            ))}
          </div>
        </details>
      ) : (
        <>
          <Button size="xs" variant="ghost" onClick={loadStats}>
            Nguồn tin
          </Button>
          {hasFilter && (
            <Button
              size="xs"
              disabled={disabled}
              variant="ghost"
              onClick={() => void remove("filter")}
            >
              Xoá theo bộ lọc
            </Button>
          )}
          <Button
            size="xs"
            disabled={disabled}
            variant="ghost"
            className="text-destructive"
            onClick={() => void remove("all")}
          >
            Dọn tất cả
          </Button>
        </>
      )}
      {progress && <span role="status">{progress}</span>}
      {selected.length > 0 &&
        (archive ? (
          <>
            <Button
              size="xs"
              variant="outline"
              disabled={
                disabled || selected.length > 20 || selected.some((i) => i.ingestStatus !== "ready")
              }
              onClick={() => onProcess(selected)}
            >
              Đưa vào Lesson
            </Button>
            <Button
              size="xs"
              variant="outline"
              disabled={
                disabled ||
                selected.length > 5 ||
                selected.some(
                  (i) => i.origin === "gmail" || !["ready", "partial"].includes(i.ingestStatus)
                )
              }
              onClick={() => setQuestions(selected)}
            >
              Hỏi Cbot (tối đa 5)
            </Button>
          </>
        ) : (
          <>
            <Button
              size="xs"
              variant="outline"
              disabled={disabled}
              onClick={() => void move(selected, "inbox").then((ok) => ok && clear())}
            >
              Về Chờ xử lý
            </Button>
            <Button
              size="xs"
              variant="outline"
              disabled={disabled}
              onClick={() => void move(selected, "archive").then((ok) => ok && clear())}
            >
              Lưu trữ
            </Button>
            <Button
              size="xs"
              variant="outline"
              disabled={disabled}
              onClick={() =>
                void run(
                  {
                    action: "extend",
                    ids: selected.map((i) => i.id),
                    versions: versionOptions(selected).versions ?? {},
                  },
                  "Đã gia hạn 14 ngày"
                ).then((ok) => ok && clear())
              }
            >
              Gia hạn 14 ngày
            </Button>
            <Button
              size="xs"
              variant="ghost"
              disabled={disabled}
              onClick={() => void remove("selected")}
            >
              Xoá đã chọn
            </Button>
          </>
        ))}
      {stats && (
        <SourceInsights data={stats} close={() => setStats(undefined)} reload={loadStats} />
      )}
      {questions.length > 0 && (
        <AskAbotNewsSheet
          open
          item={questions[0]}
          archiveItems={questions}
          onClose={() => setQuestions([])}
        />
      )}
    </div>
  );
}
