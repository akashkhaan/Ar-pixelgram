import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import svgr from "vite-plugin-svgr";
import path from "path";

export default defineConfig({
  server: {
    proxy: {
      '/api/saavn': {
        target: 'https://www.jiosaavn.com',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api\/saavn/, ''),
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        },
      },
    },
  },
  plugins: [
    react(),
    // Launch animation ke dauraan hi app ka bada code (boot) peeche download + compile ho jaye,
    // taaki animation khatam hote hi app bina atke khule.
    {
      name: "pg-preload-boot",
      apply: "build",
      transformIndexHtml: {
        order: "post",
        handler(html, ctx) {
          const bundle = ctx.bundle;
          if (!bundle) return html;
          const boot = Object.values(bundle).find((c: any) => c.type === "chunk" && c.name === "boot") as any;
          if (!boot) return html;
          const files = new Set<string>([boot.fileName]);
          for (const f of boot.imports || []) { const c: any = (bundle as any)[f]; if (!c || !c.isEntry) files.add(f); }
          const tags = [...files]
            .map((f) => `<link rel="modulepreload" crossorigin href="/${f}">`)
            .join("");
          return html.replace("</head>", `${tags}</head>`);
        },
      },
    },
    svgr({
      svgrOptions: {
        icon: true,
        exportType: "named",
        namedExport: "ReactComponent",
      },
    }),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
