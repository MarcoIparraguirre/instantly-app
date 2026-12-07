# Sendípides (`sendípides`)

Plataforma SaaS B2B de prospección outbound, automatización de secuencias, calentamiento P2P, auditoría DNS/entregabilidad, Unibox con clasificación IA y CRM Kanban.

## Stack principal

- **Framework:** Next.js 16 (App Router) + React 19 + TypeScript
- **Estilos:** Tailwind CSS v4 (`@tailwindcss/turbopack`)
- **Tipografía:** `Outfit` (interfaz), `Plus Jakarta Sans` (wordmark `sendípides`), `JetBrains Mono` (métricas tabulares, DNS y código)
- **Paleta oficial:** Prussian Blue `#14213D` (panel izquierdo y ancla estructural), Evergreen `#143326` (identidad oscura), Shamrock `#0D9E59` (acción principal y estados activos)
- **Persistencia & Auth:** Supabase / modo local JSON
- **Tests:** Vitest (`npm test`)

## Sistema y reglas de diseño

Consulta [DESIGN.md](./DESIGN.md) y [.agents/rules/sendipides-design.md](./.agents/rules/sendipides-design.md) antes de crear o modificar componentes visuales.

## Comandos de desarrollo

```bash
npm run dev      # Servidor local en http://localhost:3000
npm test         # Suite de pruebas con Vitest
npm run lint     # Verificación ESLint
npm run build    # Build de producción Next.js
```
