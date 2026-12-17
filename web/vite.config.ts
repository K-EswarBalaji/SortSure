import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// base "./" lets the built site work from any folder, such as GitHub Pages /sortsure/
export default defineConfig({ plugins: [react()], base: "./" });
