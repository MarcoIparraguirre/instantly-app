<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Sistema y Reglas de Diseño — Sendípides

El proyecto se llama **Sendípides** (`sendípides`). Antes de crear o modificar UI, lee [DESIGN.md](./DESIGN.md) y [.agents/rules/sendipides-design.md](./.agents/rules/sendipides-design.md):

- **Tipografía:** `Outfit` (`font-sans`) para toda la interfaz, `Plus Jakarta Sans` (`font-brand`) exclusivamente para el wordmark `sendípides`, y `JetBrains Mono` (`font-mono`) para métricas y datos técnicos.
- **Paleta oficial:** Prussian Blue `#14213D` para el panel izquierdo (`Sidebar`) y ancla estructural; Evergreen `#143326` y Shamrock `#0D9E59` del logo para marca, CTAs primarios, foco y estados activos.
- **Componentes de marca:** Usa `BrandMark`, `BrandWordmark` y `BrandLogoLockup` desde `src/components/ui/BrandMark.tsx` (sobre `#14213D` usar siempre `variant="on-dark"`).
