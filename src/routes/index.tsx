import { createFileRoute } from "@tanstack/react-router";

import { FiscalDashboard } from "@/components/fiscal/dashboard";

const title = "WDTECH Fiscal Manager";
const description = "A tecnologia em suas mãos. Painel de acompanhamento fiscal.";

export const Route = createFileRoute("/")({
  component: FiscalDashboard,
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
    ],
  }),
});
