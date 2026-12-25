import { defineMiddleware } from "astro:middleware";
import { trailingSlashRedirect } from "./middleware.trailing-slash";

export const onRequest = defineMiddleware((context, next) => {
  const redirect = trailingSlashRedirect(context.url, context.request.method);
  if (redirect) return redirect;
  return next();
});
