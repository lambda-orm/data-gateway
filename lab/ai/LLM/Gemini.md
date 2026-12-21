# Guía rápida: Gemini CLI en consola

Todo lo necesario para instalar y usar `gemini` desde la terminal en menos de 2 minutos.

## 1. Requisito previo

Necesitas tener instalado **Node.js 20 o superior**.

## 2. Instalación

Elige una de estas opciones:

```bash
# Opción 1: Instalación global con npm (recomendada)
npm install -g @google/gemini-cli

# Opción 2: En macOS o Linux con Homebrew
brew install gemini-cli

# Opción 3: Probar sin instalar
npx @google/gemini-cli
```

## 3. Cómo obtener la API key

1. Entra en **Google AI Studio**: `https://aistudio.google.com/apikey`
2. Inicia sesión con tu cuenta de Google.
3. Haz clic en **Create API key**.
4. Si ya tienes un proyecto de Google Cloud, puedes seleccionarlo o importarlo en **Dashboard → Projects → Import projects**; si no, AI Studio crea uno por defecto.
5. Copia la clave generada. *(No la compartas ni la subas a Git).*

## 4. Autenticación

Configura tu forma de acceso antes de empezar:

* **Con API Key de Gemini (macOS / Linux):**
  ```bash
  export GEMINI_API_KEY="TU_API_KEY"
  ```

* **Con API Key de Gemini (Windows PowerShell):**
  ```powershell
  $env:GEMINI_API_KEY="TU_API_KEY"
  ```

* **Con Google Cloud (Code Assist Standard/Enterprise):**
  ```bash
  export GOOGLE_CLOUD_PROJECT="TU_PROJECT_ID"
  ```

## 5. Uso básico

Entra en la carpeta de tu proyecto y arranca la sesión:

```bash
cd tu-proyecto
gemini
```

*(La primera vez te pedirá elegir método de acceso; si usas clave, selecciona **Use Gemini API key**).*

### Comandos útiles en terminal

* `gemini -p "Explica este proyecto"` — Ejecuta una consulta rápida sin abrir sesión interactiva.
* `gemini -m <modelo>` — Elige un modelo concreto.
* `gemini --sandbox` — Ejecuta comandos de forma aislada por seguridad.

### Comandos dentro de la sesión

* `/help` — Muestra la ayuda y comandos disponibles.
* `/chat` — Gestiona el historial de la conversación.
* `/mcp auth` — Configura permisos de servidores MCP.

## 6. Archivo de contexto (`GEMINI.md`)

Crea un archivo llamado `GEMINI.md` en la raíz de tu proyecto con instrucciones breves (comandos de test, convenciones de código, etc.) para que Gemini siempre conozca las reglas de tu repositorio.