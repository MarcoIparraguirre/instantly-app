# Sistema de Diseño — Sendípides (`sendípides`)

Documento canónico de identidad visual, tipografía, color, uso de marca y patrones de interfaz para **Sendípides**. Todo módulo, vista, modal o correo generado para la plataforma debe cumplir estas especificaciones.

---

## 1. Identidad y Naming

| Contexto | Formato oficial | Tipografía | Ejemplo |
| :--- | :--- | :--- | :--- |
| **Wordmark / Logotipo** | `sendípides` (minúscula con tilde en la `í`) | `Plus Jakarta Sans` (`font-brand`) | `<BrandWordmark />` en Sidebar, Headers, Footers |
| **Prosa / Títulos / Botones / Copy** | `Sendípides` (capitalizado) | `Outfit` (`font-sans`) | `Abrir Sendípides`, `Copilot de Sendípides` |
| **Nombre técnico / Paquete** | `sendipides` (ASCII sin tilde) | — | `"name": "sendipides"` en `package.json`, archivos de assets |

> **Nota de compatibilidad técnica:** No renombrar variables de entorno existentes (`MISENDER_API_KEY`), schema de Supabase (`misender`), cookies de sesión (`misender_session`), headers HMAC de webhooks (`X-MiSender-*`), ni keys internos en `globalThis` o `localStorage` ya establecidos.

---

## 2. Assets de Marca y Reglas de Uso del Logo

### Archivos oficiales
- **Isotipo (`S` bífida):** `public/brand/sendipides-mark.png` (`127×150`)
- **Lockup vertical completo (Isotipo + `sendípides`):** `public/brand/sendipides-logo.png` (`320×207`)
- **Favicon & App Icon:** `src/app/icon.png` y `src/app/apple-icon.png` (basados en `sendipides-mark.png`)

### Componentes oficiales (`src/components/ui/BrandMark.tsx`)
Usar siempre `<BrandMark />`, `<BrandWordmark />` y `<BrandLogoLockup />` (implementados con `next/image`):

1. **`BrandMark`** (`size: 'sm' | 'md' | 'lg'`, `variant: 'plain' | 'badge' | 'on-dark'`):
   - **`variant="plain"`** (por defecto): sobre fondos blancos (`#FFFFFF`) o canvas claro (`#F5F8F6`). No encapsular en cajas oscuras.
   - **`variant="badge"`**: contenedor blanco `#FFFFFF` con borde `#D6E2DC` para tarjetas/encabezados claros.
   - **`variant="on-dark"`** (**obligatorio sobre `#14213D`**): contenedor blanco redondeado (`bg-white rounded-lg/xl p-1 ring-1 ring-white/25`). **Nunca** colocar el isotipo directamente sobre `#14213D` sin superficie blanca, porque la mitad `#143326` (Evergreen) perdería contraste contra Prussian Blue.
2. **`BrandWordmark`** (`tone: 'dark' | 'light'`):
   - Renderiza `sendípides` exclusivamente en `Plus Jakarta Sans` (`font-brand font-bold tracking-tight lowercase`).
   - `tone="dark"`: `text-[#143326]` (Evergreen) sobre superficies claras.
   - `tone="light"`: `text-white` sobre Prussian Blue `#14213D` o Evergreen `#143326`.
3. **`BrandLogoLockup`**:
   - Lockup completo para landing page, pantallas de bienvenida o materiales institucionales sobre fondo blanco/claro.

---

## 3. Sistema Tipográfico

Configurado en `src/app/layout.tsx` con `next/font/google` y expuesto en `src/app/globals.css` mediante `@theme inline`:

| Rol | Fuente | Variable CSS | Clase Tailwind | Uso |
| :--- | :--- | :--- | :--- | :--- |
| **Interfaz y Prosa** | **Outfit** | `--font-outfit` | `font-sans` (default global) | Títulos, labels, navegación, formularios, tablas, botones, copy |
| **Wordmark de Marca** | **Plus Jakarta Sans** | `--font-jakarta` | `font-brand` | **Exclusivamente** para el nombre `sendípides` en lockups y cabeceras de marca |
| **Datos / Código / DNS** | **JetBrains Mono** | `--font-jetbrains` | `font-mono` | Métricas con `tabular-nums`, registros DNS/SPF/DKIM, atajos (`⌘K`), badges técnicos |

### Reglas tipográficas
- Usar siempre `tabular-nums` (`font-mono tabular-nums` o `.tabular-metric`) en contadores, porcentajes, límites diarios y montos.
- Nunca usar `Plus Jakarta Sans` (`font-brand`) para párrafos de cuerpo, labels de formularios o botones comunes; ese espacio pertenece a **Outfit**.
- Pesos permitidos en Outfit: `400`, `500`, `600`, `700`, `800`.

---

## 4. Paleta Oficial de Colores

### Colores Nucleares (de marca)
| Nombre | Hex | Variable CSS | Rol principal |
| :--- | :--- | :--- | :--- |
| **Prussian Blue** | `#14213D` | `--prussian-blue` | **Panel izquierdo (`Sidebar`)**, bandas oscuras de cabecera, texto principal de la app, controles estructurales oscuros (píldora `⌘K`, toggle activo, avatar) |
| **Prussian Hover** | `#1D2F54` | — | Estado `:hover` sobre superficies `#14213D` |
| **Prussian Border** | `#0D162B` | — | Borde derecho del panel izquierdo `#14213D` |
| **Evergreen** | `#143326` | `--evergreen` | Mitad oscura del isotipo, color del wordmark `sendípides` sobre claro, tinta de alto contraste sobre `#E6F6EE` y botón Copilot en Topbar |
| **Evergreen Hover** | `#1C4735` | — | Estado `:hover` sobre botones `#143326` |
| **Shamrock** | `#0D9E59` | `--shamrock` | Mitad vibrante del isotipo, **CTAs primarios de acción/creación** (`Abrir Sendípides`, `Nueva Campaña`, `Ingresar a Sendípides`, `Activar y Enviar`), indicador activo del sidebar, barras de progreso, foco de inputs (`focus:border-[#0D9E59]`) |
| **Shamrock Hover** | `#0A844A` | `--shamrock-hover` | Estado `:hover` de CTAs Shamrock |

### Escala Derivada, Superficies y Neutros
| Token | Hex | Variable CSS | Uso |
| :--- | :--- | :--- | :--- |
| **Shamrock Tint** | `#E6F6EE` | `--shamrock-tint` | Superficies tintadas positivas, banners informativos/solo lectura, badges de estado activo, selección en Command Palette |
| **Shamrock Border** | `#B3E2CA` | `--shamrock-border` | Borde para chips, banners y tarjetas sobre `#E6F6EE` |
| **Shamrock Glow (Dark UI)** | `#2DD484` / `#5EE8A5` | — | Íconos activos y texto secundario positivo sobre fondos oscuros `#14213D` o `#143326` |
| **Canvas** | `#F5F8F6` | `--bg-canvas` | Fondo principal del workspace, landing y login |
| **Card Surface** | `#FFFFFF` | `--bg-card` | Tarjetas, tablas, modales, header superior (`Topbar`) y footer |
| **Subtle Surface** | `#ECF2EF` | `--bg-subtle` | Encabezados de tablas (`<thead>`), fondos secundarios, pistas de progreso, track de scrollbars |
| **Subtle Border** | `#D6E2DC` | `--border-subtle` | Divisores, bordes de inputs, tarjetas y barras |
| **Evergreen Slate** | `#475D54` | `--slate-evergreen` | Texto secundario, subtítulos, labels de tabla, placeholders |
| **Muted Border/Icon** | `#6E8279` | — | Íconos apagados, divisores puntuales y thumb de scrollbar |
| **Sidebar Muted** | `#94A6B8` | `--sidebar-muted` | Texto e íconos inactivos sobre `#14213D` (Prussian Blue) |

### Semánticos de Alerta y Error
- **Advertencia / Pausa:** `bg-amber-50 text-amber-800 border-amber-200` (y `bg-amber-500` para indicadores).
- **Error / Rebote / Bloqueo / Baja:** `bg-rose-50 text-rose-700 border-rose-200` (y `bg-rose-600` / `text-rose-300` sobre fondo oscuro).

---

## 5. Accesibilidad y Contraste (WCAG)

- **Texto `#14213D` sobre `#FFFFFF` / `#F5F8F6`:** > 14:1 (AAA).
- **Texto `#143326` sobre `#E6F6EE`:** > 11:1 (AAA).
- **Texto `#FFFFFF` sobre `#14213D` o `#143326`:** > 13:1 (AAA).
- **Texto `#FFFFFF` en botones `#0D9E59`:** usar siempre `font-semibold` o `font-bold` (AA para texto grande / UI; para texto pequeño sobre tintes claros, usar `#143326` en lugar de `#0D9E59`).
- **Foco visible:** `focus:border-[#0D9E59]` o `focus:outline-none focus:ring-2 focus:ring-[#0D9E59]/30`.
- **Objetivos táctiles:** botones de cabecera móvil, auth y navegación móvil con mínimo `min-h-[44px]`.

---

## 6. Patrones de Componentes

1. **Panel izquierdo (`Sidebar`):**
   - Fondo `bg-[#14213D] text-white border-r border-[#0D162B]`.
   - Cabecera con `<BrandMark size="sm" variant="on-dark" />` + `<BrandWordmark tone="light" />`.
   - Ítem activo expandido: `bg-[#0D9E59]/18 text-white border border-[#0D9E59]/45` + ícono `text-[#2DD484]`.
   - Ítem activo colapsado: `bg-[#0D9E59] text-white`.
   - Ítem inactivo: `text-[#94A6B8] hover:text-white hover:bg-white/8`.
   - Indicador "Motor Activo": dot `bg-[#0D9E59]` (sin `animate-pulse`).
2. **Topbar compacta (`Topbar`):**
   - Altura compacta `h-14 md:h-12`, superficie `bg-white border-b border-[#D6E2DC]` (sin `backdrop-blur` ni `animate-pulse`).
   - `LanguageToggle` compactado: `min-h-[44px] md:min-h-0 md:h-7` para preservar touch target en móvil y entrar limpio dentro de `h-12` en desktop.
3. **Jerarquía de botones:**
   - **CTA Primario (Crear / Lanzar / Ingresar):** `bg-[#0D9E59] hover:bg-[#0A844A] text-white font-semibold rounded-lg/xl shadow-sm`.
   - **Botón Estructural / Secundario Oscuro:** `bg-[#14213D] hover:bg-[#1D2F54] text-white` (o `#143326` / `#1C4735` para Copilot).
   - **Botón Secundario Claro:** `bg-[#ECF2EF] hover:bg-[#D6E2DC] text-[#14213D] border border-[#D6E2DC]`.
   - **Botón Positivo Tintado:** `bg-[#E6F6EE] hover:bg-[#B3E2CA]/55 text-[#143326] border border-[#B3E2CA]`.
4. **Franja plana de métricas (`MetricStrip`):**
   - Contenedor plano: `bg-white border border-[#D6E2DC] rounded-xl` con divisores `divide-y md:divide-y-0 md:divide-x divide-[#D6E2DC]` (sin tarjetas oscuras ni gradientes).
   - Valores en `font-mono tabular-nums`; soporta `onClick` opcional por celda para filtrar listas con indicador activo plano (`bg-[#E6F6EE]/70` y borde inferior `#0D9E59`).
5. **Tablas densas:**
   - Encabezado `bg-[#ECF2EF] text-[#475D54] border-b border-[#D6E2DC]`.
   - Mantener columnas primarias congeladas (`sticky left-0`, `sticky left-12`, `sticky left-[192px]`) donde la operativa lo requiera.
6. **Modales, Drawers y Toasts:**
   - Backdrop plano `bg-black/75` (sin `backdrop-blur-sm`) con cierre mediante clic fuera y tecla `Escape`.
   - Contenedor modal/drawer: `bg-white border border-[#D6E2DC] rounded-2xl shadow-md` (sin `shadow-xl`/`shadow-2xl`, `animate-in` ni `animate-bounce`).
   - Toast de éxito: `border-l-4 border-l-[#0D9E59]`, badge `bg-[#E6F6EE] border-[#B3E2CA] text-[#143326]`.

---

## 7. Anti-patrones Prohibidos

- **Prohibido** usar el nombre heredado `MiSender` en textos visibles de interfaz, metadata, títulos, emails o mensajes de producto.
- **Prohibido** usar los hexadecimales pastel heredados (`#D5ECD4`, `#C3DAC3`, `#A1B0AB`, `#5C6F68`, `#F4F7F5`, `#EEF3F0`, `#DCE3DF`) o clases genéricas `emerald-*` en reemplazo de los tokens oficiales.
- **Prohibido** cambiar el fondo del panel izquierdo (`Sidebar`) a otro color distinto de `#14213D` (Prussian Blue).
- **Prohibido** renderizar `sendípides` en `Outfit` cuando actúa como wordmark de marca (debe usar `font-brand` / `Plus Jakarta Sans`), o usar `Plus Jakarta Sans` para párrafos y controles generales (deben usar `Outfit`).
- **Prohibido** colocar `sendipides-mark.png` directamente sobre `#14213D` sin el contenedor blanco `variant="on-dark"`.
