// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { execFile } from "node:child_process";
import { isIPv4 } from "node:net";
import { fileURLToPath } from "node:url";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import type { Plugin } from "vite";

const empErrors = new Set([
  "connection_config", "local_config", "emp_config", "emp_endpoint", "emp_columns", "emp_rows",
  "emp_limit", "source_unavailable", "source_query", "invalid_data",
]);

function localAnsgCompanies(): Plugin {
  return {
    name: "wdtech-local-ansg-companies",
    apply: "serve",
    configureServer(server) {
      // Exclusivo do executor de teste na própria máquina, sem endpoint no build publicado.
      if (server.config.server.host !== "127.0.0.1") return;
      const cli = fileURLToPath(new URL("./src/services/ansg-adapter-cli.js", import.meta.url));
      let running = false;

      server.middlewares.use((request, response, next) => {
        if (request.url !== "/api/local/ansg/companies") return next();

        const send = (status: number, data: unknown) => {
          if (response.destroyed) return;
          response.writeHead(status, {
            "content-type": "application/json; charset=utf-8",
            "cache-control": "no-store",
            "x-content-type-options": "nosniff",
          });
          response.end(JSON.stringify(data));
        };

        const host = request.headers.host ?? "";
        const remote = request.socket.remoteAddress;
        const fetchSite = request.headers["sec-fetch-site"];
        if ((remote !== "127.0.0.1" && remote !== "::ffff:127.0.0.1") ||
            !/^127\.0\.0\.1:[0-9]{1,5}$/.test(host) || request.method !== "POST" ||
            request.headers.origin !== `http://${host}` || (fetchSite && fetchSite !== "same-origin")) {
          return send(403, { error: "local_only" });
        }
        const ip = request.headers["x-wdtech-ansg-ip"];
        const port = request.headers["x-wdtech-ansg-port"];
        if (typeof ip !== "string" || !isIPv4(ip) || typeof port !== "string" ||
            !/^[0-9]{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
          return send(400, { error: "invalid_endpoint" });
        }
        if (running) return send(429, { error: "busy" });

        running = true;
        // Sem shell e sem credenciais nos argumentos. A CLI herda apenas a configuração do processo local.
        execFile(process.execPath, [cli, "companies", ip, port], {
          timeout: 18_000,
          maxBuffer: 2 * 1024 * 1024,
          windowsHide: true,
          encoding: "utf8",
        }, (error, stdout) => {
          running = false;
          let result: { companies?: unknown; error?: string } | null = null;
          try {
            result = JSON.parse(stdout);
          } catch {
            // Não encaminhe saídas brutas do executor para o navegador.
          }
          if (!error && Array.isArray(result?.companies)) return send(200, { companies: result.companies });
          const code = result?.error;
          return send(502, { error: code && empErrors.has(code) ? code : "operational_error" });
        });
      });
    },
  };
}

export default defineConfig({
  vite: { plugins: [localAnsgCompanies()] },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});
