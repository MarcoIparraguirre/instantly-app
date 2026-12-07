---
description: Reglas obligatorias de marca, tipografía, paleta de colores y diseño UI para Sendípides.
---

# Reglas de Diseño de Sendípides

Consulta [DESIGN.md](../../DESIGN.md) para la especificación completa. Al crear o modificar cualquier pantalla, componente, modal o correo de producto, cumple estas reglas sin excepción:

1. **Identidad y Nombre:**
   - El producto se llama **Sendípides**.
   - El wordmark de marca se escribe en minúscula con tilde: **`sendípides`**, usando siempre el componente `<BrandWordmark />` o la clase `font-brand font-bold tracking-tight lowercase` (`Plus Jakarta Sans`).
   - En prosa, títulos, botones, metadata y mensajes de Copilot/sistema se escribe **`Sendípides`**.
   - Prohibido mostrar `MiSender` o `Instantly` en copy visible al usuario (no alterar identificadores internos heredados como `MISENDER_API_KEY`, `misender_session`, `X-MiSender-*` o schema `misender`).

2. **Tipografía (`next/font/google` + `@theme inline`):**
   - **Toda la interfaz (`font-sans`):** `Outfit` (`--font-outfit`).
   - **Exclusivamente el wordmark `sendípides` (`font-brand`):** `Plus Jakarta Sans` (`--font-jakarta`). No uses `font-brand` en párrafos, tablas ni botones comunes.
   - **Métricas, DNS y código (`font-mono`):** `JetBrains Mono` (`--font-jetbrains`) con `tabular-nums`.

3. **Paleta Oficial:**
   - **Panel izquierdo (`Sidebar`) y ancla estructural:** Prussian Blue `#14213D` (hover `#1D2F54`, borde `#0D162B`, ítems inactivos `#94A6B8`).
   - **Verde oscuro del logo / wordmark / énfasis:** Evergreen `#143326` (hover `#1C4735`). Úsalo como color de texto sobre superficies `#E6F6EE` para garantizar contraste AAA.
   - **Verde principal del logo / CTAs / estados activos / foco:** Shamrock `#0D9E59` (hover `#0A844A`, acento claro sobre oscuro `#2DD484` / `#5EE8A5`).
   - **Superficies y neutros:** Canvas `#F5F8F6`, Cards `#FFFFFF`, Sutil `#ECF2EF`, Bordes `#D6E2DC`, Tinte positivo `#E6F6EE`, Borde tinte `#B3E2CA`, Texto secundario `#475D54`, Bordes/iconos apagados `#6E8279`.
   - **Prohibido usar tokens legacy:** `#D5ECD4`, `#C3DAC3`, `#A1B0AB`, `#5C6F68`, `#F4F7F5`, `#EEF3F0`, `#DCE3DF` o clases `emerald-*`.

4. **Uso del Logo (`src/components/ui/BrandMark.tsx`):**
   - Usa `<BrandMark />`, `<BrandWordmark />` y `<BrandLogoLockup />` (respaldados por `/brand/sendipides-mark.png` y `/brand/sendipides-logo.png`).
   - Sobre fondo `#14213D` (Prussian Blue), usa **siempre** `variant="on-dark"` (superficie blanca redondeada) para que la mitad `#143326` del isotipo no pierda contraste.
   - Sobre fondos claros (`#FFFFFF`, `#F5F8F6`), usa `variant="plain"` o `variant="badge"`.

5. **Superficies y Componentes (Fase 1):**
   - **Métricas (`MetricStrip`):** Usa una franja plana `bg-white border border-[#D6E2DC] rounded-xl` con `divide-x` y valores `font-mono tabular-nums` (nunca una fila de 4 KPI cards oscuras ni gradientes).
   - **Topbar compacta:** Altura `h-14 md:h-12` en `bg-white border-b border-[#D6E2DC]`, sin `backdrop-blur` ni `animate-pulse`, con `LanguageToggle` compactado (`min-h-[44px] md:min-h-0 md:h-7`).
   - **Modales y Drawers:** Backdrop plano `bg-black/75` y contenedor con `shadow-md border border-[#D6E2DC]`, sin `backdrop-blur-sm`, `backdrop-blur-xs`, `animate-in` ni `animate-bounce`.
