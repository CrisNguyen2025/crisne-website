import type { DigestBlock } from "@/lib/roadmap/digest-types";
import { cn } from "@/lib/utils";

/** Đoạn trích của bài gốc. Nội dung luôn là chữ thuần, không có HTML. */
export function DigestBlocks({ blocks }: { blocks: DigestBlock[] }) {
  return (
    <div className="space-y-3 text-base leading-relaxed">
      {blocks.map((block, i) => {
        const key = `${block.kind}-${i}`;
        if (block.kind === "text") return <p key={key}>{block.text}</p>;
        if (block.kind === "bullet")
          return (
            <p key={key} className="flex gap-2 pl-1">
              <span aria-hidden="true">•</span>
              <span className="min-w-0">{block.text}</span>
            </p>
          );
        if (block.kind === "code")
          return (
            <pre
              key={key}
              tabIndex={0}
              aria-label="Đoạn code"
              className="overflow-x-auto rounded-xl bg-muted px-4 py-3.5 font-mono text-sm leading-relaxed"
            >
              {block.text}
            </pre>
          );
        return (
          <div
            key={key}
            tabIndex={0}
            role="region"
            aria-label="Bảng"
            className="overflow-x-auto rounded-xl bg-muted px-4 py-1"
          >
            <table className="w-full text-left text-sm">
              {block.header.length > 0 && (
                <thead>
                  <tr>
                    {block.header.map((cell, c) => (
                      <th
                        key={`h-${c}`}
                        scope="col"
                        className="min-w-24 py-2.5 pr-3 align-top font-semibold"
                      >
                        {cell}
                      </th>
                    ))}
                  </tr>
                </thead>
              )}
              <tbody>
                {block.rows.map((row, r) => (
                  <tr
                    key={`r-${r}`}
                    className={cn(
                      (r > 0 || block.header.length > 0) &&
                        "border-t border-border"
                    )}
                  >
                    {row.map((cell, c) => (
                      <td
                        key={`c-${c}`}
                        className="min-w-24 py-2.5 pr-3 align-top"
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}
