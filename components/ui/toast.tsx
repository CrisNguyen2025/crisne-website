"use client";

import React, { useCallback, useEffect, useSyncExternalStore } from "react";
import { AlertCircle, CheckCircle2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type ToastType = "success" | "error";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  durationMs?: number;
  action?: ToastAction;
}

interface ToastEntry {
  id: number;
  message: string;
  type: ToastType;
  durationMs: number;
  action?: ToastAction;
}

const AUTO_CLOSE_MS = 3_000;
const ACTION_AUTO_CLOSE_MS = 4_500;
const MAX_TOASTS = 4;

let nextToastId = 1;
let toastsState: ToastEntry[] = [];
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): ToastEntry[] {
  return toastsState;
}

const EMPTY_TOASTS: ToastEntry[] = [];
function getServerSnapshot(): ToastEntry[] {
  return EMPTY_TOASTS;
}

export function dismissToast(id: number): void {
  const next = toastsState.filter((item) => item.id !== id);
  if (next.length !== toastsState.length) {
    toastsState = next;
    emit();
  }
}

export function pushToast(
  message: string,
  type: ToastType = "success",
  options?: ToastOptions
): number {
  const id = nextToastId++;
  const durationMs =
    options?.durationMs ?? (options?.action ? ACTION_AUTO_CLOSE_MS : AUTO_CLOSE_MS);
  toastsState = [
    { id, message, type, durationMs, ...(options?.action ? { action: options.action } : {}) },
    ...toastsState,
  ].slice(0, MAX_TOASTS);
  emit();
  return id;
}

function ToastCard({ item }: { item: ToastEntry }) {
  useEffect(() => {
    const timer = window.setTimeout(() => dismissToast(item.id), item.durationMs);
    return () => window.clearTimeout(timer);
  }, [item.durationMs, item.id]);

  const isError = item.type === "error";

  return (
    <div
      role="alert"
      aria-live={isError ? "assertive" : "polite"}
      className={cn(
        "pointer-events-auto flex w-full max-w-sm items-start gap-2.5 rounded-xl border bg-popover px-3.5 py-2.5 text-sm font-medium text-popover-foreground shadow-lg transition-all duration-150 animate-in fade-in slide-in-from-top-2",
        isError ? "border-destructive/40" : "border-border"
      )}
    >
      {isError ? (
        <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
      ) : (
        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[var(--status-known)]" aria-hidden="true" />
      )}
      <span className="min-w-0 flex-1 leading-snug">{item.message}</span>
      {item.action && (
        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={() => {
            item.action?.onClick();
            dismissToast(item.id);
          }}
          className="h-6 shrink-0 rounded-full px-2.5 text-xs font-semibold cursor-pointer"
        >
          {item.action.label}
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        onClick={() => dismissToast(item.id)}
        aria-label="Close notification"
        className="size-5 shrink-0 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
      >
        <X className="size-3.5" aria-hidden="true" />
      </Button>
    </div>
  );
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const toasts = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  return (
    <>
      {children}
      {toasts.length > 0 && (
        <div
          aria-label="Notifications"
          className="pointer-events-none fixed top-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0"
        >
          {toasts.map((item) => (
            <ToastCard key={item.id} item={item} />
          ))}
        </div>
      )}
    </>
  );
}

export function useToast() {
  const toast = useCallback(
    (message: string, type: ToastType = "success", options?: ToastOptions) => {
      pushToast(message, type, options);
    },
    []
  );

  return { toast };
}
