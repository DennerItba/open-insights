import { AlertTriangle, CheckCircle2, Info, KeyRound, ShieldAlert } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";

export type WdtechDialogTone = "default" | "warning" | "destructive" | "success";

export type WdtechConfirmOptions = {
  title: string;
  message: string;
  details?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: WdtechDialogTone;
};

export type WdtechPromptOptions = {
  title: string;
  message: string;
  placeholder?: string;
  defaultValue?: string;
  inputType?: "text" | "password";
  minLength?: number;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: WdtechDialogTone;
};

export type WdtechAlertOptions = {
  title: string;
  message: string;
  details?: string;
  okLabel?: string;
  tone?: WdtechDialogTone;
};

type ActiveDialogRequest =
  | { kind: "confirm"; options: WdtechConfirmOptions; resolve: (value: boolean) => void }
  | { kind: "prompt"; options: WdtechPromptOptions; resolve: (value: string | null) => void }
  | { kind: "alert"; options: WdtechAlertOptions; resolve: () => void };

type DialogListener = (req: ActiveDialogRequest) => void;

const queue: ActiveDialogRequest[] = [];
let activeListener: DialogListener | null = null;

function enqueueDialog(req: ActiveDialogRequest) {
  if (activeListener) {
    activeListener(req);
  } else {
    queue.push(req);
  }
}

export function wdtechConfirm(options: WdtechConfirmOptions): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    enqueueDialog({ kind: "confirm", options, resolve });
  });
}

export function wdtechPrompt(options: WdtechPromptOptions): Promise<string | null> {
  return new Promise<string | null>((resolve) => {
    enqueueDialog({ kind: "prompt", options, resolve });
  });
}

export function wdtechAlert(options: WdtechAlertOptions): Promise<void> {
  return new Promise<void>((resolve) => {
    enqueueDialog({ kind: "alert", options, resolve });
  });
}

export function WdtechDialogProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<ActiveDialogRequest[]>([]);
  const [inputValue, setInputValue] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const current = pending[0] ?? null;

  useEffect(() => {
    const listener: DialogListener = (req) => {
      setPending((prev) => [...prev, req]);
    };
    activeListener = listener;
    if (queue.length > 0) {
      const drained = queue.splice(0, queue.length);
      setPending((prev) => [...prev, ...drained]);
    }
    return () => {
      if (activeListener === listener) activeListener = null;
    };
  }, []);

  useEffect(() => {
    if (!current) return;
    if (current.kind === "prompt") {
      setInputValue(current.options.defaultValue ?? "");
      setInputError(null);
      window.setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [current]);

  useEffect(() => {
    if (!current) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeWithCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  function shiftCurrent() {
    setPending((prev) => prev.slice(1));
  }

  function closeWithCancel() {
    if (!current) return;
    if (current.kind === "confirm") current.resolve(false);
    else if (current.kind === "prompt") current.resolve(null);
    else current.resolve();
    shiftCurrent();
  }

  function closeWithConfirm() {
    if (!current) return;
    if (current.kind === "prompt") {
      const minLen = current.options.minLength ?? 0;
      if (minLen > 0 && inputValue.trim().length < minLen) {
        setInputError(`Informe ao menos ${minLen} caracteres.`);
        return;
      }
      current.resolve(inputValue);
      shiftCurrent();
      return;
    }
    if (current.kind === "confirm") {
      current.resolve(true);
      shiftCurrent();
      return;
    }
    current.resolve();
    shiftCurrent();
  }

  const tone: WdtechDialogTone = current?.options.tone ?? "default";
  const ToneIcon =
    current?.kind === "prompt" && current.options.inputType === "password"
      ? KeyRound
      : tone === "destructive"
        ? ShieldAlert
        : tone === "warning"
          ? AlertTriangle
          : tone === "success"
            ? CheckCircle2
            : Info;

  const toneBadgeClass =
    tone === "destructive"
      ? "bg-destructive/20 text-red-200 border-red-400/30"
      : tone === "warning"
        ? "bg-amber-500/20 text-amber-200 border-amber-400/30"
        : tone === "success"
          ? "bg-emerald-500/20 text-emerald-200 border-emerald-400/30"
          : "bg-primary/25 text-blue-100 border-blue-400/30";

  return (
    <>
      {children}
      {current && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="wdtech-modal-title"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={closeWithCancel}
        >
          <div
            className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-border/80 bg-card text-card-foreground shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Cabeçalho no padrão WDTECH */}
            <div className="flex items-center justify-between gap-3 border-b border-sidebar-border bg-sidebar px-5 py-4 text-white">
              <div className="flex min-w-0 items-center gap-3">
                <img
                  src="/branding/wdtech-logo-v2.png"
                  alt="Logo WDTECH"
                  className="size-10 shrink-0 rounded-full object-contain"
                />
                <div className="min-w-0">
                  <h2 id="wdtech-modal-title" className="truncate font-display text-sm font-bold tracking-tight">
                    {current.options.title}
                  </h2>
                  <p className="truncate text-[11px] text-white/75">WDTECH Fiscal Manager · Inteligência Tributária</p>
                </div>
              </div>
              <span className={`inline-flex size-8 shrink-0 items-center justify-center rounded-full border ${toneBadgeClass}`}>
                <ToneIcon className="size-4" />
              </span>
            </div>

            {/* Corpo da mensagem */}
            <div className="space-y-3 overflow-y-auto p-5">
              <p className="whitespace-pre-line text-xs leading-relaxed text-foreground">
                {current.options.message}
              </p>

              {"details" in current.options && current.options.details && (
                <div className="max-h-44 overflow-y-auto rounded-lg border bg-muted/40 p-3 font-mono text-[11px] leading-relaxed whitespace-pre-line text-muted-foreground">
                  {current.options.details}
                </div>
              )}

              {current.kind === "prompt" && (
                <form
                  className="space-y-1.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    closeWithConfirm();
                  }}
                >
                  <input
                    ref={inputRef}
                    type={current.options.inputType ?? "text"}
                    value={inputValue}
                    onChange={(e) => {
                      setInputValue(e.target.value);
                      if (inputError) setInputError(null);
                    }}
                    placeholder={current.options.placeholder}
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                  {inputError && <p className="text-[11px] font-medium text-destructive">{inputError}</p>}
                </form>
              )}

              <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                {current.kind !== "alert" && (
                  <Button type="button" size="sm" variant="outline" onClick={closeWithCancel}>
                    {current.options.cancelLabel || "Cancelar"}
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant={tone === "destructive" ? "destructive" : "default"}
                  onClick={closeWithConfirm}
                >
                  {current.kind === "alert"
                    ? current.options.okLabel || "Entendi"
                    : current.options.confirmLabel || "Confirmar"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
