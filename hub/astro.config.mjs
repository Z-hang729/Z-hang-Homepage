import "./scripts/env.mjs";
import { defineConfig } from "astro/config";
import mdx from "@astrojs/mdx";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import remarkMermaid from "./scripts/remark-mermaid.mjs";
import remarkBase from "./scripts/remark-base.mjs";
import remarkAcademic from "./scripts/remark-academic.mjs";
import createMarkdownKnowledge from "./scripts/remark-knowledge.mjs";
import remarkCitations from "./scripts/remark-citations.mjs";
import { localAdminPlugin } from "./scripts/admin-plugin.mjs";
import { unified } from "@astrojs/markdown-remark";
import idl from "./scripts/idl-language.mjs";
import { pagefindDevPlugin } from "./scripts/pagefind-dev.mjs";
import { ownerLocalPlugin } from "./scripts/owner-local-plugin.mjs";
import { fileURLToPath } from "node:url";
const picomatchShim = fileURLToPath(new URL("./scripts/picomatch-shim.mjs", import.meta.url));
const knowledge = createMarkdownKnowledge();
export default defineConfig({
  site: process.env.SITE_URL || "https://example.com",
  base: process.env.SITE_BASE_PATH || "/",
  output: "static",
  trailingSlash: "always",
  integrations: [knowledge.integration, mdx()],
  markdown: {
    processor: unified({
      remarkPlugins: [remarkMath, remarkAcademic, knowledge.plugin, remarkCitations, remarkMermaid, remarkBase],
      rehypePlugins: [rehypeKatex],
    }),
    shikiConfig: {
      themes: { light: "github-light", dark: "github-dark" },
      langs: [
        "python",
        "c",
        "cpp",
        "java",
        "javascript",
        "typescript",
        "matlab",
        "fortran-free-form",
        "r",
        "julia",
        "go",
        "rust",
        "latex",
        idl,
        "json",
        "bash",
        "yaml",
      ],
    },
  },
  // Astro's content loader imports the CommonJS picomatch package. Keep that
  // dependency external so Vite's SSR module runner lets Node load it as CJS.
  vite: { plugins: [localAdminPlugin(), pagefindDevPlugin(), ownerLocalPlugin()], resolve: { alias: { picomatch: picomatchShim } }, ssr: { external: ['picomatch'] } },
  devToolbar: { enabled: false },
});
