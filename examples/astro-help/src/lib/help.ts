import { createHelp } from "@medalsocial/help/core";

// One for the whole server: it keeps the last good answers.
export const help = createHelp({
  key: process.env.MEDAL_HELP_KEY ?? "pk_help_demo",
  api: process.env.MEDAL_HELP_API ?? "http://127.0.0.1:3102/api/help/v1",
  origin: "http://127.0.0.1:4481",
  onError: (error, path) => console.warn(`Help ${path}: ${error.message}`),
});
