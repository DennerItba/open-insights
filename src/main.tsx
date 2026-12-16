import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/sonner";
import { FiscalManagerApp } from "@/components/fiscal/app-shell";
import { WdtechDialogProvider } from "@/components/fiscal/wdtech-dialog";
import "./styles.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
});

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <WdtechDialogProvider>
          <FiscalManagerApp />
        </WdtechDialogProvider>
        <Toaster richColors position="bottom-right" />
      </QueryClientProvider>
    </StrictMode>,
  );
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Service Worker opcional em contextos sem suporte
    });
  });
}
